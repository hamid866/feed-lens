"""Does more training data help? Trains the small classifier on CLIP features of two video sets and checks it
the fair way: on videos from a different source than it was trained on.

Sets:   genvideo   = GenVideo-50k subset (research-made AI videos, MIT)      data/genvideo/manifest.json
        shofo      = Shofo TikTok videos flagged AI vs normal (short-video app, like Instagram Reels)   data/shofo_full/manifest.json
Checks: A) inside genvideo         B) inside shofo (all frames of a video stay on one side)
        C) train genvideo, test shofo      D) train shofo, test genvideo
        E) train on genvideo + shofo, test on held-out shofo videos (the case that matters for Instagram-like videos)
Run:    .venv/bin/python train_big.py        Result: table on screen and results/train_big.json, results/head_big.json
"""
import json
import os
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import torch
from PIL import Image
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from transformers import CLIPModel, CLIPProcessor

from detect import pick_device
from evaluate import auc

HERE = os.path.dirname(os.path.abspath(__file__))
CLIP_ID = 'openai/clip-vit-base-patch32'
SETS = {'genvideo': 'data/genvideo/manifest.json', 'shofo': 'data/shofo_full/manifest.json'}


def features(name):
    cache = os.path.join(HERE, 'results', 'features_%s.npz' % name)
    items = json.load(open(os.path.join(HERE, SETS[name])))['items']
    if os.path.exists(cache):
        d = np.load(cache, allow_pickle=True)
        return d['x'], d['y'], d['group'], items
    device = pick_device()
    processor = CLIPProcessor.from_pretrained(CLIP_ID)
    model = CLIPModel.from_pretrained(CLIP_ID).to(device).eval()
    paths, y, group = [], [], []
    for gi, it in enumerate(items):
        for f in it['frames']:
            paths.append(os.path.join(HERE, f)); y.append(1 if it['label'] == 'ai' else 0); group.append(gi)
    xs = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for i in range(0, len(paths), 64):
            images = list(pool.map(lambda p: Image.open(p).convert('RGB'), paths[i:i + 64]))
            with torch.no_grad():
                inputs = processor(images=images, return_tensors='pt').to(device)
                f = torch.nn.functional.normalize(model.get_image_features(**inputs), dim=-1).float().cpu().numpy()
            xs.append(f)
            if (i // 64) % 20 == 0:
                print('  %s: %d / %d frames' % (name, i, len(paths)), flush=True)
    x, y, group = np.concatenate(xs), np.array(y), np.array(group)
    np.savez(cache, x=x, y=y, group=group)
    return x, y, group, items


def fit(x, y, w=None, C=1.0):
    return LogisticRegression(C=C, max_iter=3000).fit(x, y, sample_weight=w)


def video_probs(model, x, group):
    p = model.predict_proba(x)[:, 1]
    ids = np.unique(group)
    return ids, np.array([p[group == g].mean() for g in ids])


def video_labels(y, group, ids):
    return np.array([y[group == g][0] for g in ids])


def report(name, prob, label):
    ai, real = prob[label == 1], prob[label == 0]
    acc = ((ai >= .5).mean() + (real < .5).mean()) / 2
    a = auc(list(ai), list(real))
    keep = np.abs(prob - .5) >= .2
    if keep.sum() and len(set(label[keep])) == 2:
        ai2, real2 = prob[keep & (label == 1)], prob[keep & (label == 0)]
        acc2 = ((ai2 >= .5).mean() + (real2 < .5).mean()) / 2
        zone = 'answers %.0f%% of videos, %.0f%% right' % (100 * keep.mean(), 100 * acc2)
    else:
        zone = ''
    print('%-52s right on %.0f%%, AUC %.2f   | unsure zone: %s' % (name, 100 * acc, a, zone), flush=True)
    return {'accuracy': float(acc), 'auc': float(a), 'unsure_zone': zone}


def cv_within(x, y, group, weights_extra=None, extra=None, seeds=3, C=1.0, w_main=1.0):
    """5-fold by video. `extra` = (x2, y2) always added to training."""
    res = []
    for seed in range(seeds):
        vp, vl = {}, {}
        for tr, te in StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed).split(x, y, group):
            xt, yt = x[tr], y[tr]
            w = np.full(len(yt), w_main)
            if extra is not None:
                xt = np.concatenate([xt, extra[0]]); yt = np.concatenate([yt, extra[1]]); w = np.concatenate([w, np.ones(len(extra[1]))])
            m = fit(xt, yt, w, C)
            ids, p = video_probs(m, x[te], group[te])
            for i, pi in zip(ids, p):
                vp[i] = pi; vl[i] = y[group == i][0]
        ids = sorted(vp)
        res.append((np.array([vp[i] for i in ids]), np.array([vl[i] for i in ids])))
    return res


def main():
    xg, yg, gg, ig = features('genvideo')
    xs, ys, gs, is_ = features('shofo')
    print('genvideo: %d videos (%d AI), shofo: %d videos (%d AI)\n' % (len(ig), sum(i['label'] == 'ai' for i in ig), len(is_), sum(i['label'] == 'ai' for i in is_)))
    out = {}
    pr, lb = cv_within(xg, yg, gg, seeds=1)[0]; out['A genvideo inside'] = report('A) train and test inside GenVideo', pr, lb)
    runs = cv_within(xs, ys, gs, seeds=5)
    out['B shofo inside'] = {'accuracy': float(np.mean([report('B) inside Shofo (repeat %d)' % (i + 1), p, l)['accuracy'] for i, (p, l) in enumerate(runs[:1])]))}
    print('   average over 5 splits: %.0f%%' % (100 * np.mean([((p[l == 1] >= .5).mean() + (p[l == 0] < .5).mean()) / 2 for p, l in runs])))
    m = fit(xg, yg); ids, p = video_probs(m, xs, gs); out['C genvideo -> shofo'] = report('C) train GenVideo, test Shofo', p, video_labels(ys, gs, ids))
    m = fit(xs, ys); ids, p = video_probs(m, xg, gg); out['D shofo -> genvideo'] = report('D) train Shofo, test GenVideo', p, video_labels(yg, gg, ids))
    for wmain in (1.0, 5.0, 20.0):
        runs = cv_within(xs, ys, gs, extra=(xg, yg), seeds=5, w_main=wmain)
        accs = [((p[l == 1] >= .5).mean() + (p[l == 0] < .5).mean()) / 2 for p, l in runs]
        aucs = [auc(list(p[l == 1]), list(p[l == 0])) for p, l in runs]
        print('E) GenVideo + Shofo, Shofo weight %-4s test on held-out Shofo: right on %.0f%% (+-%.0f), AUC %.2f' % (wmain, 100 * np.mean(accs), 100 * np.std(accs), np.mean(aucs)), flush=True)
        out['E weight %g' % wmain] = {'accuracy': float(np.mean(accs)), 'auc': float(np.mean(aucs)), 'std': float(np.std(accs))}
        if wmain == 5.0:
            report('   (one split, for the unsure zone)', *runs[0])
    json.dump(out, open(os.path.join(HERE, 'results', 'train_big.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
