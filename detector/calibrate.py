"""Checks whether tuning each model's decision threshold helps.

The threshold is chosen on one half of the images and measured on the other half,
so the result is not flattering. Run:  .venv/bin/python calibrate.py
"""
import json
import os
import random

from detect import Detector
from evaluate import MODELS, load_set

HERE = os.path.dirname(os.path.abspath(__file__))


def balanced_accuracy(ai_scores, real_scores, t):
    caught = sum(s >= t for s in ai_scores) / len(ai_scores)
    passed = sum(s < t for s in real_scores) / len(real_scores)
    return (caught + passed) / 2, caught, passed


def best_threshold(ai_scores, real_scores):
    candidates = sorted(set(ai_scores + real_scores))
    return max(candidates, key=lambda t: balanced_accuracy(ai_scores, real_scores, t)[0])


def main():
    rng = random.Random(3)
    out = []
    for set_name in ['photos']:
        ai_paths, real_paths = load_set(set_name)
        rng.shuffle(ai_paths)
        rng.shuffle(real_paths)
        half = len(ai_paths) // 2
        for model_id in MODELS:
            detector = Detector(model_id)
            ai = detector.score_paths(ai_paths)
            real = detector.score_paths(real_paths)
            t = best_threshold(ai[:half], real[:half])                         # tune on the first half
            default = balanced_accuracy(ai[half:], real[half:], 0.5)           # measure on the second half
            tuned = balanced_accuracy(ai[half:], real[half:], t)
            row = {'set': set_name, 'model': model_id, 'tuned_threshold': round(t, 3),
                   'accuracy_at_0.5': round(default[0], 3), 'accuracy_tuned': round(tuned[0], 3),
                   'ai_caught_tuned': round(tuned[1], 3), 'real_passed_tuned': round(tuned[2], 3)}
            out.append(row)
            print('%-48s threshold 0.5 -> %.0f%% | tuned (%.2f) -> %.0f%%  (AI caught %.0f%%, real passed %.0f%%)' % (
                model_id, 100 * default[0], t, 100 * tuned[0], 100 * tuned[1], 100 * tuned[2]), flush=True)
    json.dump(out, open(os.path.join(HERE, 'results', 'calibration.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
