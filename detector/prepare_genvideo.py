"""Adds a bigger training set: AI-generated and real videos from GenVideo-50k (Hugging Face: sshaiton/GenVideo-50k-shard, MIT).

Each shard is a ~1 GB tar file with pairs of <name>.json (label, generator) and <name>.mp4. We read the pairs, cut
8 frames per video (same way as prepare_video_data.py) and delete the shard and the videos afterwards. Only frames stay.

Run:  .venv/bin/python prepare_genvideo.py 0 42        (shard numbers; each shard gives about 650 AI + 650 real videos)
Result: data/genvideo/frames/{ai,real}/*.jpg and data/genvideo/manifest.json
"""
import json
import os
import subprocess
import sys
import tarfile
import tempfile
from concurrent.futures import ThreadPoolExecutor

import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
FOLDER = os.path.join(HERE, 'data', 'genvideo')
BASE = 'https://huggingface.co/datasets/sshaiton/GenVideo-50k-shard/resolve/main/dataset_shard_%06d.tar'
FRAMES = 8
MAX_PER_CLASS = int(os.environ.get('MAX_PER_CLASS', '1300'))


def cut(job):
    vid, label, generator, data = job
    with tempfile.NamedTemporaryFile(suffix='.mp4', delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        video = cv2.VideoCapture(path)
        total = int(video.get(cv2.CAP_PROP_FRAME_COUNT))
        if total < FRAMES:
            return None
        out_dir = os.path.join(FOLDER, 'frames', label)
        os.makedirs(out_dir, exist_ok=True)
        files = []
        for k in range(FRAMES):
            video.set(cv2.CAP_PROP_POS_FRAMES, int((k + 0.5) * total / FRAMES))
            ok, frame = video.read()
            if ok:
                name = os.path.join(out_dir, '%s_%d.jpg' % (vid, k))
                cv2.imwrite(name, frame, [cv2.IMWRITE_JPEG_QUALITY, 92])
                files.append(os.path.relpath(name, HERE))
        h, w = (frame.shape[:2] if ok else (0, 0))
        video.release()
        if len(files) < FRAMES // 2:
            return None
        return {'video_id': vid, 'label': label, 'generator': generator, 'resolution': '%dx%d' % (w, h), 'frames': files}
    finally:
        os.remove(path)


def main(shards):
    os.makedirs(os.path.join(FOLDER, 'raw'), exist_ok=True)
    manifest, counts = [], {'ai': 0, 'real': 0}
    for s in shards:
        tar_path = os.path.join(FOLDER, 'raw', 'shard_%06d.tar' % s)
        if not os.path.exists(tar_path):
            print('downloading shard', s, flush=True)
            subprocess.run(['curl', '-sSL', '--fail', '-o', tar_path, BASE % s], check=True)
        print('reading shard', s, flush=True)
        jobs, meta = [], None
        with tarfile.open(tar_path, 'r') as tar:
            for m in tar:
                if m.name.endswith('.json'):
                    meta = json.loads(tar.extractfile(m).read())
                elif m.name.endswith('.mp4') and meta is not None:
                    label = 'ai' if meta.get('is_ai_generated') else 'real'
                    if counts[label] + sum(1 for j in jobs if j[1] == label) < MAX_PER_CLASS:
                        jobs.append(('s%d_%s' % (s, os.path.splitext(os.path.basename(m.name))[0].replace('/', '_')), label, meta.get('generator', 'real'), tar.extractfile(m).read()))
                    meta = None
                if len(jobs) >= 64:
                    with ThreadPoolExecutor(max_workers=6) as pool:
                        for r in pool.map(cut, jobs):
                            if r:
                                manifest.append(r); counts[r['label']] += 1
                    jobs = []
                    print('  %d AI, %d real' % (counts['ai'], counts['real']), flush=True)
        with ThreadPoolExecutor(max_workers=6) as pool:
            for r in pool.map(cut, jobs):
                if r:
                    manifest.append(r); counts[r['label']] += 1
        os.remove(tar_path)                                      # the shard (and all videos in it) is deleted
    json.dump({'dataset': 'sshaiton/GenVideo-50k-shard (MIT)', 'note': 'label = dataset label, AI videos come from several generators', 'items': manifest},
              open(os.path.join(FOLDER, 'manifest.json'), 'w'), indent=1)
    print('done:', counts, flush=True)


if __name__ == '__main__':
    main([int(a) for a in sys.argv[1:]] or [0])
