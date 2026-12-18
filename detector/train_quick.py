"""Quick test: does training on short-video frames beat the ready-made detectors?

Each frame becomes a list of numbers (features) from CLIP, a strong general image model. A small logistic
regression is then trained to tell AI-labelled from normal frames, and a video is judged by the average of
its frame scores.

To keep the result honest:
  * all frames of one video stay on the same side of every split (no peeking at the same video),
  * the regularisation strength is chosen inside the training part only (nested),
  * the whole test is repeated with several random splits.

Run:  .venv/bin/python train_quick.py
Result: a table on screen and results/train_quick.json
"""
import json
import os

import numpy as np
import torch
from PIL import Image
from sklearn.linear_model import LogisticRegressionCV
from sklearn.model_selection import StratifiedGroupKFold
from transformers import CLIPModel, CLIPProcessor

from detect import pick_device
from evaluate import auc

HERE = os.path.dirname(os.path.abspath(__file__))
CLIP_ID = 'openai/clip-vit-base-patch32'
FEATURES = os.path.join(HERE, 'results', 'clip_features.npz')


def extract(items):
    if os.path.exists(FEATURES):
        data = np.load(FEATURES, allow_pickle=True)
        return data['x'], data['y'], data['group']
    device = pick_device()
    processor = CLIPProcessor.from_pretrained(CLIP_ID)
    model = CLIPModel.from_pretrained(CLIP_ID).to(device).eval()
    x, y, group = [], [], []
    for gi, item in enumerate(items):
        images = [Image.open(os.path.join(HERE, f)).convert('RGB') for f in item['frames']]
        with torch.no_grad():
            inputs = processor(images=images, return_tensors='pt').to(device)
            feats = model.get_image_features(**inputs)
            feats = torch.nn.functional.normalize(feats, dim=-1).float().cpu().numpy()
        x.extend(feats)
        y.extend([1 if item['label'] == 'ai' else 0] * len(images))
        group.extend([gi] * len(images))
    x, y, group = np.array(x), np.array(y), np.array(group)
    np.savez(FEATURES, x=x, y=y, group=group)
    return x, y, group


def inner_splits(groups, y, seed):
    return list(StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=seed).split(np.zeros(len(y)), y, groups))


def run_once(x, y, group, seed):
    """One full 5-fold round. Returns one probability per video (made from frames the model never trained on)."""
    video_prob, video_label = {}, {}
    outer = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    for train, test in outer.split(x, y, group):
        model = LogisticRegressionCV(Cs=[0.1, 1, 10, 100], cv=inner_splits(group[train], y[train], seed), max_iter=2000, scoring='roc_auc')
        model.fit(x[train], y[train])
        p = model.predict_proba(x[test])[:, 1]
        for g in np.unique(group[test]):
            m = group[test] == g
            video_prob[g] = float(p[m].mean())
            video_label[g] = int(y[test][m][0])
    ids = sorted(video_prob)
    return np.array([video_prob[i] for i in ids]), np.array([video_label[i] for i in ids])


def balanced(prob, label, t=0.5):
    ai, real = prob[label == 1], prob[label == 0]
    return ((ai >= t).mean() + (real < t).mean()) / 2, (ai >= t).mean(), (real < t).mean()


def main():
    items = json.load(open(os.path.join(HERE, 'data', 'videos', 'manifest.json')))['items']
    x, y, group = extract(items)
    print('%d frames from %d videos, %d features each\n' % (len(y), len(items), x.shape[1]))
    rows = []
    for seed in range(5):
        prob, label = run_once(x, y, group, seed)
        acc, caught, passed = balanced(prob, label)
        rows.append({'seed': seed, 'accuracy': acc, 'ai_caught': caught, 'real_passed': passed, 'auc': auc(list(prob[label == 1]), list(prob[label == 0]))})
        print('split %d: right on %.0f%% (AI caught %.0f%%, real passed %.0f%%), AUC %.2f' % (seed, 100 * acc, 100 * caught, 100 * passed, rows[-1]['auc']), flush=True)
        if seed == 0:
            first = (prob, label)
    mean = lambda k: float(np.mean([r[k] for r in rows]))
    spread = float(np.std([r['accuracy'] for r in rows]))
    print('\nAverage over 5 splits: right on %.0f%% (+-%.0f), AUC %.2f   [ready-made best: 66%%, AUC 0.77]' % (100 * mean('accuracy'), 100 * spread, mean('auc')))

    print('\n"Unsure" zone (split 0):')
    zones = []
    for margin in (0.0, 0.1, 0.2, 0.3):
        prob, label = first
        keep = np.abs(prob - 0.5) >= margin
        if keep.sum() and len(set(label[keep])) == 2:
            acc = balanced(prob[keep], label[keep])[0]
            zones.append({'margin': margin, 'share_answered': float(keep.mean()), 'accuracy_on_answered': float(acc)})
            print('  unsure within %.1f of 0.5: answers %.0f%% of videos, right on %.0f%% of them' % (margin, 100 * keep.mean(), 100 * acc))
    json.dump({'model': CLIP_ID, 'rounds': rows, 'mean_accuracy': mean('accuracy'), 'mean_auc': mean('auc'), 'std_accuracy': spread, 'unsure_zone': zones},
              open(os.path.join(HERE, 'results', 'train_quick.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
