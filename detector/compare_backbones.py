"""Do other image models tell AI-flagged from normal Shofo videos better than the small CLIP we use now?

Same frames (data/shofo_full), same fair method as train_quick.py: all frames of one video stay on one side of every split,
the regularisation is chosen inside the training part only, and everything is repeated with 5 random splits.

Run:  .venv/bin/python compare_backbones.py        Result: table on screen and results/compare_backbones.json
"""
import json
import os
import time

import numpy as np
import torch
from PIL import Image
from sklearn.linear_model import LogisticRegressionCV
from sklearn.model_selection import StratifiedGroupKFold
from transformers import AutoImageProcessor, AutoModel, CLIPModel, CLIPProcessor

from detect import pick_device
from evaluate import auc

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = [
    ('CLIP ViT-B/32 (current)', 'clip', 'openai/clip-vit-base-patch32'),
    ('CLIP ViT-B/16', 'clip', 'openai/clip-vit-base-patch16'),
    ('CLIP ViT-L/14', 'clip', 'openai/clip-vit-large-patch14'),
    ('DINOv2 base', 'dino', 'facebook/dinov2-base'),
    ('DINOv2 small', 'dino', 'facebook/dinov2-small'),
]


def extract(kind, repo, paths, device):
    cache = os.path.join(HERE, 'results', 'bb_%s.npy' % repo.replace('/', '_'))
    if os.path.exists(cache):
        return np.load(cache)
    if kind == 'clip':
        proc, model = CLIPProcessor.from_pretrained(repo), CLIPModel.from_pretrained(repo).to(device).eval()
    else:
        proc, model = AutoImageProcessor.from_pretrained(repo), AutoModel.from_pretrained(repo).to(device).eval()
    out = []
    for i in range(0, len(paths), 32):
        images = [Image.open(p).convert('RGB') for p in paths[i:i + 32]]
        with torch.no_grad():
            inputs = proc(images=images, return_tensors='pt').to(device)
            f = model.get_image_features(**inputs) if kind == 'clip' else model(**inputs).pooler_output
            out.append(torch.nn.functional.normalize(f, dim=-1).float().cpu().numpy())
    x = np.concatenate(out)
    np.save(cache, x)
    return x


def evaluate(x, y, group, seeds=5):
    accs, aucs = [], []
    for seed in range(seeds):
        vp, vl = {}, {}
        for tr, te in StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed).split(x, y, group):
            inner = list(StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=seed).split(x[tr], y[tr], group[tr]))
            m = LogisticRegressionCV(Cs=[0.1, 1, 10, 100], cv=inner, max_iter=3000, scoring='roc_auc').fit(x[tr], y[tr])
            p = m.predict_proba(x[te])[:, 1]
            for g in np.unique(group[te]):
                vp[g] = p[group[te] == g].mean(); vl[g] = y[te][group[te] == g][0]
        ids = sorted(vp); p = np.array([vp[i] for i in ids]); l = np.array([vl[i] for i in ids])
        accs.append(((p[l == 1] >= .5).mean() + (p[l == 0] < .5).mean()) / 2)
        aucs.append(auc(list(p[l == 1]), list(p[l == 0])))
    return float(np.mean(accs)), float(np.std(accs)), float(np.mean(aucs))


def main():
    items = json.load(open(os.path.join(HERE, 'data', 'shofo_full', 'manifest.json')))['items']
    paths, y, group = [], [], []
    for gi, it in enumerate(items):
        for f in it['frames']:
            paths.append(os.path.join(HERE, f)); y.append(1 if it['label'] == 'ai' else 0); group.append(gi)
    y, group = np.array(y), np.array(group)
    device = pick_device()
    print('%d videos, %d frames, device %s\n' % (len(items), len(y), device), flush=True)
    rows = []
    for name, kind, repo in MODELS:
        t = time.time()
        try:
            x = extract(kind, repo, paths, device)
        except Exception as e:
            print('%-26s skipped: %s' % (name, str(e)[:80]), flush=True); continue
        acc, sd, a = evaluate(x, y, group)
        rows.append({'model': name, 'repo': repo, 'dims': int(x.shape[1]), 'accuracy': acc, 'std': sd, 'auc': a})
        print('%-26s %4d numbers per frame   right on %.0f%% (+-%.0f), AUC %.2f   [%.0f s]' % (name, x.shape[1], 100 * acc, 100 * sd, a, time.time() - t), flush=True)
    json.dump(rows, open(os.path.join(HERE, 'results', 'compare_backbones.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
