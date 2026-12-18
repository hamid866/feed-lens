"""Compares candidate detectors on the test images and prints how often each one is right.

Run:  .venv/bin/python evaluate.py
Result: a table on screen and results/eval.json
"""
import json
import os
import time

from detect import Detector

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = [
    'umm-maybe/AI-image-detector',
    'Organika/sdxl-detector',
    'dima806/ai_vs_human_generated_image_detection',
]
SETS = ['photos', 'faces']
THRESHOLD = 0.5


def auc(ai_scores, real_scores):
    """Chance that a random AI image scores higher than a random real one (0.5 = guessing, 1.0 = perfect)."""
    wins = sum((a > r) + 0.5 * (a == r) for a in ai_scores for r in real_scores)
    return wins / (len(ai_scores) * len(real_scores))


def load_set(name):
    manifest = json.load(open(os.path.join(HERE, 'data', name, 'manifest.json')))
    ai = [os.path.join(HERE, i['file']) for i in manifest['items'] if i['label'] == 'ai']
    real = [os.path.join(HERE, i['file']) for i in manifest['items'] if i['label'] == 'real']
    return ai, real


def main():
    sets = {name: load_set(name) for name in SETS}
    results = []
    for model_id in MODELS:
        print('\n== %s' % model_id, flush=True)
        try:
            detector = Detector(model_id)
        except Exception as error:
            print('   could not load:', repr(error)[:160])
            continue
        print('   labels: %s | AI label index: %d | device: %s' % (detector.labels, detector.ai_index, detector.device))
        for set_name, (ai_paths, real_paths) in sets.items():
            start = time.time()
            ai_scores = detector.score_paths(ai_paths)
            real_scores = detector.score_paths(real_paths)
            seconds = time.time() - start
            caught = sum(s >= THRESHOLD for s in ai_scores) / len(ai_scores)       # AI images correctly flagged
            passed = sum(s < THRESHOLD for s in real_scores) / len(real_scores)    # real images correctly passed
            row = {
                'model': model_id, 'set': set_name,
                'accuracy': (caught + passed) / 2,
                'ai_caught': caught, 'real_passed': passed,
                'auc': auc(ai_scores, real_scores),
                'mean_score_ai': sum(ai_scores) / len(ai_scores),
                'mean_score_real': sum(real_scores) / len(real_scores),
                'images': len(ai_scores) + len(real_scores),
                'ms_per_image': 1000 * seconds / (len(ai_scores) + len(real_scores)),
            }
            results.append(row)
            print('   %-7s accuracy %.0f%% | AI caught %.0f%% | real passed %.0f%% | AUC %.2f | %.0f ms/image' % (
                set_name, 100 * row['accuracy'], 100 * caught, 100 * passed, row['auc'], row['ms_per_image']), flush=True)

    os.makedirs(os.path.join(HERE, 'results'), exist_ok=True)
    json.dump(results, open(os.path.join(HERE, 'results', 'eval.json'), 'w'), indent=1)
    print('\nSaved results/eval.json')


if __name__ == '__main__':
    main()
