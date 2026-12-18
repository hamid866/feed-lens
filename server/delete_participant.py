#!/usr/bin/env python3
"""Removes one participant's session on request (the participant quotes the 8-character code).

Usage:  python3 delete_participant.py ABCD2345
"""
import os
import sqlite3
import sys
from pathlib import Path

DATA = Path(os.environ.get('MIRROR_DATA', Path(__file__).resolve().parent / 'data'))

if len(sys.argv) != 2:
    sys.exit('Usage: python3 delete_participant.py CODE')
db = sqlite3.connect(str(DATA / 'mirror.db'), isolation_level=None)
n = db.execute('DELETE FROM results WHERE code=?', (sys.argv[1].strip().upper(),)).rowcount
print('Deleted %d session(s).' % n if n else 'No session with that code (or it was already removed).')
