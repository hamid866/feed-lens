#!/usr/bin/env python3
"""Writes the offline demo of the Android app: the invented posts and the example study from the post bank.

Only invented content goes in (posts, pictures, comments). No results, no keys, nothing about people.
Usage: python3 make_demo.py <assets/mirror folder>
"""
import json
import shutil
import sqlite3
import sys
from pathlib import Path

SERVER_DATA = Path(__file__).resolve().parent.parent / 'server' / 'data'
LABELS = {'': 'No label', 'ai': 'Made with AI', 'disputed': 'Disputed: check the source', 'sponsored': 'Sponsored'}


def main():
    out = Path(sys.argv[1])
    db = sqlite3.connect(str(SERVER_DATA / 'mirror.db'))
    posts = {pid: dict(json.loads(raw), id=pid) for pid, raw in db.execute('SELECT id, json FROM posts ORDER BY created')}
    studies = [json.loads(raw) for (raw,) in db.execute('SELECT json FROM studies ORDER BY created')]
    study = next(s for s in studies if s['name'].startswith('Valdria'))      # the study of the ethics application
    control = next(g for g in study['groups'] if not g['items'])
    campaign = next(g for g in study['groups'] if g['items'])
    wanted = {i['post'] for i in campaign['items']}
    keep = [p for p in posts.values() if p['collection'] == 'everyday' or p['id'] in wanted]
    for p in keep:
        if p.get('image'):
            (out / 'media').mkdir(exist_ok=True)
            shutil.copy(SERVER_DATA / 'media' / (p['image'] + '.jpg'), out / 'media')
    design = lambda items: {'study': {'feed_length': study['feed_length'], 'mode': study['mode'], 'timer': False, 'items': items}, 'posts': keep, 'labels': LABELS}
    demo = {'control': design(control['items']), 'influence': design(campaign['items'])}
    (out / 'demo.js').write_text('window.MIRROR_DEMO = %s;\n' % json.dumps(demo, separators=(',', ':')))
    print('offline demo: %d posts, %d injected' % (len(keep), len(campaign['items'])))


if __name__ == '__main__':
    main()
