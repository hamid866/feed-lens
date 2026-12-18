#!/usr/bin/env python3
"""Adds a folder of MP4 videos (for example from the GPU server) to the post bank, one post per video.

Usage:  python3 import_videos.py ~/videos --topic memes
If the folder has results.csv (from video_test), each video gets its topic from there.
The posts are marked "made with AI" and have no text: add captions on the Posts screen.
Running it again skips videos that are already there. Set MIRROR_DATA if the data folder is not ./data.
"""
import argparse
import csv
import hashlib
import os
import random
import sqlite3
import sys
import threading
from pathlib import Path

import postbank
import studies

DATA = Path(os.environ.get('MIRROR_DATA', Path(__file__).resolve().parent / 'data'))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('--topic', default='memes', choices=postbank.TOPICS)
    parser.add_argument('--collection', default='everyday', choices=postbank.COLLECTIONS)
    args = parser.parse_args()
    files = sorted(args.folder.glob('*.mp4'))
    if not files:
        sys.exit('No .mp4 files in %s.' % args.folder)
    if not (DATA / 'mirror.db').exists():
        sys.exit('No study database in %s. Start the server once first.' % DATA)
    db = sqlite3.connect(str(DATA / 'mirror.db'), isolation_level=None, timeout=30)
    lock = threading.Lock()
    bank = postbank.PostBank(db, lock, DATA)
    if studies.Studies(db, lock, bank).post_locked('', [args.collection]):
        sys.exit('A study is published, so the posts are locked. Unpublish it first (Study screen).')
    topics = {}
    if (args.folder / 'results.csv').is_file():
        with open(args.folder / 'results.csv', newline='', encoding='utf-8') as handle:
            topics = {row.get('file'): row.get('topic') for row in csv.DictReader(handle)}
    present = {post.get('video') for post in bank.list()}
    added = 0
    for path in files:
        raw = path.read_bytes()
        if hashlib.sha256(raw).hexdigest()[:16] in present:
            continue
        topic = topics.get(path.name)
        topic = topic if topic in postbank.TOPICS else args.topic
        try:
            video = bank.add_video(raw)
            bank.save({'handle': random.choice(postbank.FIRST_NAMES) + '.clips', 'caption': '', 'topic': topic, 'kind': 'video',
                       'collection': args.collection, 'likes': random.randint(100, 9000), 'video': video, 'ai_made': True})
        except postbank.Invalid as problem:
            print('%s: %s' % (path.name, problem))
            continue
        present.add(video)
        added += 1
    print('%d videos added, %d files in the folder.' % (added, len(files)))


if __name__ == '__main__':
    main()
