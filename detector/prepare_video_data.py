"""Builds a small test set of short-form videos: AI-labelled versus not AI-labelled.

Source: Shofo/shofo-tiktok-general-small on Hugging Face (short vertical videos with an `is_ai_generated` flag).
Why this set: both classes come from the same kind of place (a short-video app), so the detector is tested on
the same kind of material as Instagram Reels, not on lab images.

Caveat that goes into the report: the flag comes from the platform or the uploader. Some "not AI" videos may
really be AI that nobody labelled, so measured accuracy can look a little worse than the truth.

Run:  .venv/bin/python prepare_video_data.py
Result: data/videos/frames/{ai,real}/<id>_<n>.jpg and data/videos/manifest.json
The videos belong to other people: they are used here only to measure accuracy on this computer and are deleted
after the frames are cut.
"""
import json
import os
import random
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import cv2
import pyarrow.parquet as pq

PER_CLASS = int(os.environ.get('PER_CLASS', '50'))
FRAMES = 8
MAX_MB = 25
SEED = 11
HERE = os.path.dirname(os.path.abspath(__file__))
FOLDER = os.path.join(HERE, 'data', os.environ.get('OUT_NAME', 'videos'))
BASE = 'https://huggingface.co/datasets/Shofo/shofo-tiktok-general-small/resolve/main/'


def choose():
    rows = pq.read_table(os.environ.get('METADATA', os.path.join(FOLDER, 'metadata.parquet')),
                         columns=['file_name', 'video_id', 'is_ai_generated', 'is_ad', 'resolution', 'duration_ms']).to_pylist()
    rows = [r for r in rows if r['resolution'] and not r['is_ad'] and 5000 <= (r['duration_ms'] or 0) <= 60000]
    ai = [r for r in rows if r['is_ai_generated']]
    real = [r for r in rows if not r['is_ai_generated']]
    rng = random.Random(SEED)
    rng.shuffle(ai)
    picked_ai = ai[:PER_CLASS]
    # For every AI video pick a normal one with the same resolution, so size and quality are not a giveaway.
    pool = {}
    for r in real:
        pool.setdefault(r['resolution'], []).append(r)
    for items in pool.values():
        rng.shuffle(items)
    picked_real = []
    for r in picked_ai:
        items = pool.get(r['resolution'])
        if items:
            picked_real.append(items.pop())
    return [dict(r, label='ai') for r in picked_ai], [dict(r, label='real') for r in picked_real]


def fetch(row):
    path = os.path.join(FOLDER, 'raw', str(row['video_id']) + '.mp4')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        return path
    try:
        request = urllib.request.Request(BASE + row['file_name'], headers={'User-Agent': 'feed-lens'})
        with urllib.request.urlopen(request, timeout=120) as response:
            if int(response.headers.get('Content-Length', 0)) > MAX_MB * 1e6:
                return None
            data = response.read()
        with open(path, 'wb') as out:
            out.write(data)
        return path
    except Exception as error:
        print('  failed', row['video_id'], repr(error)[:80], flush=True)
        return None


def cut_frames(path, row):
    video = cv2.VideoCapture(path)
    total = int(video.get(cv2.CAP_PROP_FRAME_COUNT))
    if total < FRAMES:
        return []
    out_dir = os.path.join(FOLDER, 'frames', row['label'])
    os.makedirs(out_dir, exist_ok=True)
    files = []
    for k in range(FRAMES):
        index = int((k + 0.5) * total / FRAMES)          # evenly spread through the video
        video.set(cv2.CAP_PROP_POS_FRAMES, index)
        ok, frame = video.read()
        if not ok:
            continue
        name = os.path.join(out_dir, '%s_%d.jpg' % (row['video_id'], k))
        cv2.imwrite(name, frame, [cv2.IMWRITE_JPEG_QUALITY, 92])
        files.append(os.path.relpath(name, HERE))
    video.release()
    return files


def main():
    ai, real = choose()
    rows = ai + real
    print('chosen: %d AI-labelled, %d normal (same resolutions)' % (len(ai), len(real)), flush=True)
    with ThreadPoolExecutor(max_workers=6) as pool:
        paths = list(pool.map(fetch, rows))
    manifest = []
    for row, path in zip(rows, paths):
        if not path:
            continue
        files = cut_frames(path, row)
        if len(files) >= FRAMES // 2:
            manifest.append({'video_id': str(row['video_id']), 'label': row['label'], 'resolution': row['resolution'],
                             'duration_ms': row['duration_ms'], 'frames': files})
        os.remove(path)                                   # the video itself is not kept
    json.dump({'dataset': 'Shofo/shofo-tiktok-general-small', 'note': 'label = platform is_ai_generated flag', 'items': manifest},
              open(os.path.join(FOLDER, 'manifest.json'), 'w'), indent=1)
    counts = {c: sum(1 for m in manifest if m['label'] == c) for c in ('ai', 'real')}
    print('saved', counts, flush=True)


if __name__ == '__main__':
    main()
