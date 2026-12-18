#!/usr/bin/env python3
"""Sets your own password for the researcher page. It replaces the random key.

Usage:  python3 set_key.py        (set MIRROR_DATA if the data folder is not ./data)
What you type is not shown and is not printed. The server uses it at once.
"""
import getpass
import os
import sys
from pathlib import Path

DATA = Path(os.environ.get('MIRROR_DATA', Path(__file__).resolve().parent / 'data'))


def main():
    if not DATA.is_dir():
        sys.exit('Start the server once first, so the data folder exists.')
    first = getpass.getpass('New password (at least 10 characters, nothing shows while you type): ')
    if len(first) < 10 or first != first.strip() or not all(32 <= ord(c) < 127 for c in first):
        sys.exit('Not changed. Use at least 10 characters (English letters, numbers, signs), no space at the start or end.')
    if getpass.getpass('Type it again: ') != first:
        sys.exit('Not changed. The two were not the same.')
    target = DATA / 'researcher.key'
    target.write_text(first)
    os.chmod(target, 0o600)
    print('Done. Use your new password on the researcher page.')


if __name__ == '__main__':
    main()
