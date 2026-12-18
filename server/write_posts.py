#!/usr/bin/env python3
"""Writes many posts with the AI and adds them to the post bank, for example overnight.

The posts are added WITHOUT being checked first: read them on the Posts screen and delete bad ones,
before real participants see them.

Usage:  python3 write_posts.py --topic pets --about "kittens" --count 200
        python3 write_posts.py --topic news --about "daily life in Pakistan" --language ur --count 50
Set MIRROR_DATA if the data folder is not ./data.
"""
import argparse
import os
import sqlite3
import sys
import threading
from pathlib import Path

import postbank
import studies
import writer

DATA = Path(os.environ.get('MIRROR_DATA', Path(__file__).resolve().parent / 'data'))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--topic', required=True, choices=postbank.TOPICS)
    parser.add_argument('--about', default='')
    parser.add_argument('--count', type=int, default=20)
    parser.add_argument('--language', default='en', choices=list(writer.LANGUAGES))
    parser.add_argument('--model', default=writer.DEFAULT_MODEL)
    args = parser.parse_args()
    if not (DATA / 'mirror.db').exists():
        sys.exit('No study database in %s. Start the server once first.' % DATA)
    db = sqlite3.connect(str(DATA / 'mirror.db'), isolation_level=None, timeout=30)
    lock = threading.Lock()
    bank = postbank.PostBank(db, lock, DATA)
    study = studies.Studies(db, lock, bank)
    added, empty_rounds = 0, 0
    while added < args.count and empty_rounds < 3:
        if study.post_locked('', ['everyday']):
            sys.exit('A study is published, so the posts are locked. Unpublish it first. (%d posts added.)' % added)
        try:
            drafts = writer.write(args.topic, args.about, args.language, min(writer.AT_ONCE, args.count - added), args.model,
                                  taken=[p['caption'] for p in bank.list()])
        except postbank.Invalid as problem:
            empty_rounds += 1
            print(problem, flush=True)
            continue
        empty_rounds = 0
        for draft in drafts:
            bank.save(draft)
            added += 1
        print('%d of %d posts added' % (added, args.count), flush=True)


if __name__ == '__main__':
    main()
