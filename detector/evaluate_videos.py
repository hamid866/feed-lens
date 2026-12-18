"""Tests the detectors on short-form videos (frames cut by prepare_video_data.py).

For every model it scores every frame, then judges each video from its frames and reports how often it is right.
It also tests three ideas that could make the judge better: using more frames, a combination of models,
and an "unsure" answer for videos near the middle.

Run:  .venv/bin/python evaluate_videos.py
Result: a table on screen, results/video_scores.json (scores) and results/video_eval.json (numbers).
"""
import json
import os
import random

from detect import Detector
from evaluate import MODELS, auc

HERE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(HERE, 'results')


def load():
    items = json.load(open(os.path.join(HERE, 'data', 'videos', 'manifest.json')))['items']
    return items


def score_all(items):
    cache_path = os.path.join(RESULTS, 'video_scores.json')
    cache = json.load(open(cache_path)) if os.path.exists(cache_path) else {}
    for model_id in MODELS:
        if model_id in cache:
            continue
        print('scoring with', model_id, flush=True)
        detector = Detector(model_id)
        scores = {}
        for item in items:
            scores[item['video_id']] = detector.score_paths([os.path.join(HERE, f) for f in item['frames']])
        cache[model_id] = scores
        os.makedirs(RESULTS, exist_ok=True)
        json.dump(cache, open(cache_path, 'w'))
        del detector
    return cache


def mean(values):
    return sum(values) / len(values)


def video_scores(frame_scores, how, n_frames):
    """One number per video from its frame scores."""
    picked = frame_scores[:n_frames] if n_frames == 1 else frame_scores
    if n_frames == 1:
        picked = [frame_scores[len(frame_scores) // 2]]      # the middle frame
    return {'mean': mean(picked), 'max': max(picked), 'median': sorted(picked)[len(picked) // 2]}[how]


def balanced(ai, real, t):
    caught = sum(s >= t for s in ai) / len(ai)
    passed = sum(s < t for s in real) / len(real)
    return (caught + passed) / 2, caught, passed


def best_threshold(ai, real):
    return max(sorted(set(ai + real)), key=lambda t: balanced(ai, real, t)[0])


def split_test(ai, real, rounds=20):
    """Pick the threshold on one random half, measure on the other half, repeat. Returns the average."""
    rng = random.Random(5)
    accs = []
    for _ in range(rounds):
        a, r = ai[:], real[:]
        rng.shuffle(a); rng.shuffle(r)
        ha, hr = len(a) // 2, len(r) // 2
        t = best_threshold(a[:ha], r[:hr])
        accs.append(balanced(a[ha:], r[hr:], t)[0])
    return mean(accs)


def unsure_zone(ai, real, margin):
    """Say 'unsure' when the score is within `margin` of the threshold. Returns (share answered, accuracy on those)."""
    t = 0.5
    ai_ok = [s for s in ai if abs(s - t) >= margin]
    real_ok = [s for s in real if abs(s - t) >= margin]
    if not ai_ok or not real_ok:
        return 0, None
    return (len(ai_ok) + len(real_ok)) / (len(ai) + len(real)), balanced(ai_ok, real_ok, t)[0]


def main():
    items = load()
    cache = score_all(items)
    labels = {i['video_id']: i['label'] for i in items}
    rows = []

    def evaluate(name, per_video):
        ai = [s for v, s in per_video.items() if labels[v] == 'ai']
        real = [s for v, s in per_video.items() if labels[v] == 'real']
        acc, caught, passed = balanced(ai, real, 0.5)
        row = {'judge': name, 'accuracy_at_0.5': acc, 'ai_caught': caught, 'real_passed': passed,
               'auc': auc(ai, real), 'accuracy_tuned_threshold': split_test(ai, real)}
        rows.append(row)
        print('%-62s acc %.0f%% | AI caught %.0f%% | real passed %.0f%% | AUC %.2f | tuned %.0f%%' % (
            name, 100 * acc, 100 * caught, 100 * passed, row['auc'], 100 * row['accuracy_tuned_threshold']), flush=True)
        return ai, real

    print('Videos: %d AI-labelled, %d not AI-labelled\n' % (sum(l == 'ai' for l in labels.values()), sum(l == 'real' for l in labels.values())))
    best = None
    for model_id in MODELS:
        frames = cache[model_id]
        for how, n in (('mean', 1), ('mean', 8), ('max', 8)):
            name = '%s | %s of %s frame%s' % (model_id.split('/')[-1], how, n, '' if n == 1 else 's')
            ai, real = evaluate(name, {v: video_scores(s, how, n) for v, s in frames.items()})
            if how == 'mean' and n == 8 and (best is None or auc(ai, real) > best[0]):
                best = (auc(ai, real), model_id, ai, real)

    ids = list(items[0]['video_id'] for _ in [0])[:0] + [i['video_id'] for i in items]
    combo = {v: mean([video_scores(cache[m][v], 'mean', 8) for m in MODELS]) for v in ids}
    evaluate('average of all three models | mean of 8 frames', combo)

    print('\nBest single judge: %s (AUC %.2f). "Unsure" zone around 0.5:' % (best[1], best[0]))
    zones = []
    for margin in (0.0, 0.1, 0.2, 0.3):
        share, acc = unsure_zone(best[2], best[3], margin)
        zones.append({'margin': margin, 'share_answered': share, 'accuracy_on_answered': acc})
        print('  unsure if within %.1f of 0.5: answers %.0f%% of videos, right on %s of them' % (
            margin, 100 * share, 'n/a' if acc is None else '%.0f%%' % (100 * acc)))

    json.dump({'rows': rows, 'unsure_zone': {'model': best[1], 'zones': zones}}, open(os.path.join(RESULTS, 'video_eval.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
