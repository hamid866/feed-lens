"""Downloads a small, balanced sample of real and AI-generated images for testing the detector.

Two public datasets from Hugging Face are used, each with a different strength:
  photos : Midjourney v6 images vs real photographs (general content)
  faces  : fake vs real faces (face-swap and synthetic-face style content)

Run:  .venv/bin/python prepare_test_data.py
Result: data/<set>/ai/*.jpg, data/<set>/real/*.jpg and data/<set>/manifest.json
"""
import json
import os
import random
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

PER_CLASS = 100
SEED = 7
HERE = os.path.dirname(os.path.abspath(__file__))

SETS = {
    'photos': {
        'dataset': 'zelus82/midjourney-vs-real-full-analysis',
        'size': 1000,
        'is_ai': lambda row: bool(row['is_ai_generated']),
        'note': 'Midjourney v6 images and real photographs',
    },
    'faces': {
        'dataset': 'Hemg/deepfake-and-real-images',
        'size': 190335,
        'is_ai': lambda row: row['label'] == 0,   # label names: ["Fake", "Real"]
        'note': 'Fake and real faces, 256x256',
    },
}


def get_json(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'feed-lens'})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def fetch_rows(dataset, offset, length=100):
    url = ('https://datasets-server.huggingface.co/rows?dataset=' + urllib.parse.quote(dataset, safe='/') +
           '&config=default&split=train&offset=%d&length=%d' % (offset, length))
    return get_json(url)['rows']


def download(url, path):
    request = urllib.request.Request(url, headers={'User-Agent': 'feed-lens'})
    with urllib.request.urlopen(request, timeout=60) as response, open(path, 'wb') as out:
        out.write(response.read())


def prepare(name, spec):
    rng = random.Random(SEED)
    folder = os.path.join(HERE, 'data', name)
    for cls in ('ai', 'real'):
        os.makedirs(os.path.join(folder, cls), exist_ok=True)

    # Read several chunks from different places in the dataset, so the sample is mixed.
    chunks = 10 if spec['size'] <= 1000 else 14
    max_offset = max(0, spec['size'] - 100)
    offsets = sorted({rng.randrange(0, max_offset + 1) for _ in range(chunks)}) if spec['size'] > 1000 else list(range(0, spec['size'], 100))
    rows = []
    for offset in offsets:
        try:
            rows.extend(fetch_rows(spec['dataset'], offset))
        except Exception as error:
            print('  skipped chunk at', offset, '-', repr(error)[:80])

    by_class = {'ai': [], 'real': []}
    for item in rows:
        by_class['ai' if spec['is_ai'](item['row']) else 'real'].append(item)
    print('%s: %d rows read, %d AI, %d real available' % (name, len(rows), len(by_class['ai']), len(by_class['real'])))

    jobs = []
    manifest = []
    for cls, items in by_class.items():
        rng.shuffle(items)
        for i, item in enumerate(items[:PER_CLASS]):
            path = os.path.join(folder, cls, '%s_%03d.jpg' % (cls, i))
            jobs.append((item['row']['image']['src'], path))
            manifest.append({'file': os.path.relpath(path, HERE), 'label': cls})

    def work(job):
        try:
            if not os.path.exists(job[1]):
                download(*job)
            return True
        except Exception:
            return False

    with ThreadPoolExecutor(max_workers=8) as pool:
        ok = sum(pool.map(work, jobs))
    manifest = [m for m in manifest if os.path.exists(os.path.join(HERE, m['file']))]
    json.dump({'dataset': spec['dataset'], 'note': spec['note'], 'items': manifest}, open(os.path.join(folder, 'manifest.json'), 'w'), indent=1)
    print('  saved %d of %d images to data/%s/' % (ok, len(jobs), name))


if __name__ == '__main__':
    for set_name, set_spec in SETS.items():
        prepare(set_name, set_spec)
