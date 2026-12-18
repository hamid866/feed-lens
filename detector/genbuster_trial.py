"""Trains a TRIAL classifier with the GenBuster-Bench videos and compares it with the one in the extension.
The extension is NOT changed: the trial is written to results/head_trial.json.

Data (data/genbuster/videos, MIT-labelled public research set): id/ = real + AI (2024 tools), ood/ = AI only
(2025 tools), wild/ = AI only, posted on social platforms (2026 tools).
Kept out of training (the test): all 150 wild AI videos and 150 real videos picked with a fixed seed.
Second test: the Shofo (TikTok) videos the first detector had never seen, scored by video-grouped 5-fold.

Run:  .venv/bin/python genbuster_trial.py
"""
import json
import os
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from transformers import CLIPModel, CLIPProcessor

from detect import pick_device
from improve import HEAD, like_extension, measure

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, 'data', 'genbuster', 'videos', 'GenBuster-Bench')
CACHE = os.path.join(HERE, 'results', 'features_genbuster.npz')
CLIP_ID = 'openai/clip-vit-base-patch32'
FRAMES = 8


def frames_of(path):
    video = cv2.VideoCapture(path)
    total = int(video.get(cv2.CAP_PROP_FRAME_COUNT))
    out = []
    for k in range(FRAMES):
        video.set(cv2.CAP_PROP_POS_FRAMES, int((k + 0.5) * total / FRAMES))
        ok, frame = video.read()
        if ok:
            out.append(like_extension(Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))))
    video.release()
    return out


def genbuster():
    """-> small, mirror (features per frame), group (video number per frame), names ('split/label/...' per video)."""
    names = sorted(os.path.relpath(os.path.join(d, f), ROOT) for d, _, files in os.walk(ROOT) for f in files if f.endswith('.mp4'))
    if os.path.exists(CACHE):
        d = np.load(CACHE)
        return d['small'], d['mirror'], d['group'], names
    device = pick_device()
    processor = CLIPProcessor.from_pretrained(CLIP_ID)
    model = CLIPModel.from_pretrained(CLIP_ID).to(device).eval()

    def encode(images):
        with torch.no_grad():
            f = model.get_image_features(**processor(images=images, return_tensors='pt').to(device))
            return torch.nn.functional.normalize(f, dim=-1).float().cpu().numpy()

    small, mirror, group = [], [], []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for start in range(0, len(names), 40):
            batch = list(pool.map(lambda n: frames_of(os.path.join(ROOT, n)), names[start:start + 40]))
            images = [im for frames in batch for im in frames]
            group += [start + i for i, frames in enumerate(batch) for _ in frames]
            for i in range(0, len(images), 80):
                small.append(encode(images[i:i + 80]))
                mirror.append(encode([ImageOps.mirror(im) for im in images[i:i + 80]]))
            if start % 400 == 0:
                print('  videos done: %d / %d' % (start, len(names)), flush=True)
    small, mirror, group = np.concatenate(small), np.concatenate(mirror), np.array(group)
    np.savez(CACHE, small=small, mirror=mirror, group=group)
    return small, mirror, group, names


def main():
    gs, gm, gg, names = genbuster()
    split = np.array([n.split(os.sep)[0] for n in names])
    ai = np.array([1 if n.split(os.sep)[1] == 'fake' else 0 for n in names])
    rng = np.random.RandomState(0)
    test_real = rng.choice(np.where((split == 'id') & (ai == 0))[0], 150, replace=False)
    test = np.concatenate([np.where(split == 'wild')[0], test_real])
    train_videos = np.setdiff1d(np.arange(len(names)), test)
    print('GenBuster: %d videos | train %d (%d AI) | test %d (%d AI)' % (len(names), len(train_videos), ai[train_videos].sum(), len(test), ai[test].sum()))

    # Shofo (the data of the current detector)
    items = json.load(open(os.path.join(HERE, 'data', 'shofo_full', 'manifest.json')))['items']
    old_ids = {i['video_id'] for i in json.load(open(os.path.join(HERE, 'data', 'videos', 'manifest.json')))['items']}
    base = np.load(os.path.join(HERE, 'results', 'features_shofo.npz'))
    sx = [base['x'], np.load(os.path.join(HERE, 'results', 'features_shofo_small.npz'))['x'], np.load(os.path.join(HERE, 'results', 'features_shofo_mirror.npz'))['x']]
    sy, sg = base['y'], base['group']

    def train(shofo_rows):
        """Each source counts the same in total, and inside a source AI and real count the same."""
        parts, labels, weights = [], [], []
        gen_rows = np.where(np.isin(gg, train_videos))[0]
        for versions, y, rows in ((sx, sy, shofo_rows), ([gs, gm], ai[gg], gen_rows)):
            yy = np.concatenate([y[rows]] * len(versions))
            parts += [v[rows] for v in versions]
            labels.append(yy)
            weights.append(np.where(yy == 1, 0.5 / (yy == 1).sum(), 0.5 / (yy == 0).sum()))
        w = np.concatenate(weights)
        return LogisticRegression(C=1.0, max_iter=5000).fit(np.concatenate(parts), np.concatenate(labels), sample_weight=w * len(w) / w.sum())

    def videos(prob, group, which):
        return np.array([prob[group == v].mean() for v in which])

    head = json.load(open(HEAD))
    current = 1 / (1 + np.exp(-(gs @ np.array(head['weights']) + head['bias'])))
    trial = train(np.arange(len(sy)))
    prob = trial.predict_proba(gs)[:, 1]
    out = {'test_social': {'current': measure(videos(current, gg, test), ai[test]), 'trial': measure(videos(prob, gg, test), ai[test])}}

    new_videos = np.array([v for v in range(len(items)) if items[v]['video_id'] not in old_ids])
    label = np.array([sy[sg == v][0] for v in new_videos])
    runs = []
    for seed in range(5):
        p = np.zeros(len(sy))
        for tr, te in StratifiedGroupKFold(5, shuffle=True, random_state=seed).split(sx[0], sy, sg):
            p[te] = train(tr).predict_proba(sx[1][te])[:, 1]
        runs.append(measure(videos(p, sg, new_videos), label))
    previous = json.load(open(os.path.join(HERE, 'results', 'improve.json')))['new, C=1']
    out['test_tiktok'] = {'current': previous, 'trial': {k: float(np.mean([r[k] for r in runs])) for k in runs[0]}}

    keys = ['right_overall', 'real_called_AI', 'AI_called_AI', 'real_called_normal', 'not_sure']
    for test_name, result in out.items():
        print('\n' + test_name + '\n%-9s' % '' + ''.join('%20s' % k for k in keys))
        for name, m in result.items():
            print('%-9s' % name + ''.join('%19.0f%%' % (100 * m[k]) for k in keys))
    json.dump({t: {n: {k: float(v) for k, v in m.items()} for n, m in r.items()} for t, r in out.items()},
              open(os.path.join(HERE, 'results', 'genbuster_trial.json'), 'w'), indent=1)
    head.update({'weights': [float(v) for v in trial.coef_[0]], 'bias': float(trial.intercept_[0]),
                 'trained_on': '220 public short videos plus %d GenBuster-Bench videos' % len(train_videos)})
    json.dump(head, open(os.path.join(HERE, 'results', 'head_trial.json'), 'w'))
    print('\nTrial written to results/head_trial.json. The extension was not changed.')


if __name__ == '__main__':
    main()
