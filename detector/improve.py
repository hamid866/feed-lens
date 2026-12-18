"""Retrains the detector's small classifier and checks it against the one in the extension, fairly.

Training pictures: the clean frames, plus two harder copies of each: shrunk to 320 px and JPEG-compressed (how the
extension really sees Instagram), and mirrored. Every video stays entirely on the training side or the test side.

Run:  .venv/bin/python improve.py            compare only, nothing is changed
      .venv/bin/python improve.py --install  also write the new classifier into extension/detector/head.json
Result: table on screen and results/improve.json
"""
import io
import json
import os
import sys

import numpy as np
import torch
from PIL import Image, ImageOps
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from transformers import CLIPModel, CLIPProcessor

from detect import pick_device

HERE = os.path.dirname(os.path.abspath(__file__))
HEAD = os.path.join(HERE, '..', 'extension', 'detector', 'head.json')
CLIP_ID = 'openai/clip-vit-base-patch32'


def like_extension(image):
    s = min(1.0, 320 / max(image.size))
    small = image.resize((round(image.width * s), round(image.height * s)), Image.BILINEAR)
    buf = io.BytesIO()
    small.save(buf, 'JPEG', quality=80)
    return Image.open(io.BytesIO(buf.getvalue())).convert('RGB')


def features(items, change, name):
    cache = os.path.join(HERE, 'results', 'features_shofo_%s.npz' % name)
    if os.path.exists(cache):
        return np.load(cache)['x']
    device = pick_device()
    processor = CLIPProcessor.from_pretrained(CLIP_ID)
    model = CLIPModel.from_pretrained(CLIP_ID).to(device).eval()
    paths = [os.path.join(HERE, f) for it in items for f in it['frames']]
    out = []
    for i in range(0, len(paths), 64):
        images = [change(Image.open(p).convert('RGB')) for p in paths[i:i + 64]]
        with torch.no_grad():
            f = model.get_image_features(**processor(images=images, return_tensors='pt').to(device))
            out.append(torch.nn.functional.normalize(f, dim=-1).float().cpu().numpy())
    x = np.concatenate(out)
    np.savez(cache, x=x)
    return x


def per_video(prob, group, videos):
    return np.array([prob[group == v].mean() for v in videos])


def measure(p, label):
    ai, real = p[label == 1], p[label == 0]
    return {'right_overall': ((ai >= .5).mean() + (real < .5).mean()) / 2,
            'real_called_AI': (real >= .7).mean(), 'AI_called_AI': (ai >= .7).mean(),
            'real_called_normal': (real <= .3).mean(), 'not_sure': ((p > .3) & (p < .7)).mean()}


def train(x, y, rows, C):
    xs = np.concatenate([v[rows] for v in x])
    return LogisticRegression(C=C, max_iter=5000).fit(xs, np.concatenate([y[rows]] * len(x)))


def main():
    items = json.load(open(os.path.join(HERE, 'data', 'shofo_full', 'manifest.json')))['items']
    old_ids = {i['video_id'] for i in json.load(open(os.path.join(HERE, 'data', 'videos', 'manifest.json')))['items']}
    base = np.load(os.path.join(HERE, 'results', 'features_shofo.npz'))
    clean, y, group = base['x'], base['y'], base['group']
    small = features(items, like_extension, 'small')
    mirror = features(items, lambda im: ImageOps.mirror(like_extension(im)), 'mirror')
    new_videos = np.array([v for v in range(len(items)) if items[v]['video_id'] not in old_ids])
    label = np.array([y[group == v][0] for v in new_videos])
    print('Test videos the current detector has never seen: %d (%d AI, %d normal)\n' % (len(new_videos), label.sum(), len(label) - label.sum()))

    head = json.load(open(HEAD))
    current = 1 / (1 + np.exp(-(small @ np.array(head['weights']) + head['bias'])))
    out = {'current': measure(per_video(current, group, new_videos), label)}

    candidates = {'new, C=1': 1.0, 'new, C=3': 3.0, 'new, C=10': 10.0}
    for name, C in candidates.items():
        runs = []
        for seed in range(5):
            prob = np.zeros(len(y))
            for tr, te in StratifiedGroupKFold(5, shuffle=True, random_state=seed).split(clean, y, group):
                prob[te] = train([clean, small, mirror], y, tr, C).predict_proba(small[te])[:, 1]
            runs.append(measure(per_video(prob, group, new_videos), label))
        out[name] = {k: float(np.mean([r[k] for r in runs])) for k in runs[0]}

    keys = ['right_overall', 'real_called_AI', 'AI_called_AI', 'real_called_normal', 'not_sure']
    print('%-12s' % '' + ''.join('%20s' % k for k in keys))
    for name, m in out.items():
        print('%-12s' % name + ''.join('%19.0f%%' % (100 * m[k]) for k in keys))
    json.dump({k: {a: float(b) for a, b in v.items()} for k, v in out.items()}, open(os.path.join(HERE, 'results', 'improve.json'), 'w'), indent=1)

    if '--install' in sys.argv:
        best = max(candidates, key=lambda n: out[n]['right_overall'])
        if out[best]['right_overall'] <= out['current']['right_overall']:
            print('\nThe new classifier is not better. Nothing was changed.')
            return
        m = train([clean, small, mirror], y, np.arange(len(y)), candidates[best])
        head.update({'weights': [float(v) for v in m.coef_[0]], 'bias': float(m.intercept_[0]),
                     'trained_on': '%d labelled short videos (public research dataset), 8 frames each, with shrunk and mirrored copies' % len(items),
                     'note': 'Estimates only: about %d%% right on unseen videos of the same public dataset. Instagram is harder.' % round(100 * out[best]['right_overall'])})
        json.dump(head, open(HEAD, 'w'))
        print('\nInstalled "%s" into extension/detector/head.json' % best)


if __name__ == '__main__':
    main()
