"""Shared setup for the unit tests: finds the server code and makes a throwaway post bank."""
import sqlite3
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'server'))

import postbank  # noqa: E402  (needs the path above)

JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='      # only the start of a JPEG: enough for the check
MP4 = b'\x00\x00\x00\x18ftypmp42' + b'test video '


def memory_db():
    """The same kind of connection as the server's, but kept in memory."""
    return sqlite3.connect(':memory:', check_same_thread=False, isolation_level=None)


class BankTestCase(unittest.TestCase):
    """Every test gets its own empty database and media folder."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.db = memory_db()
        self.lock = threading.Lock()
        self.bank = postbank.PostBank(self.db, self.lock, Path(self.folder.name))

    def tearDown(self):
        self.db.close()
        self.folder.cleanup()

    def add_post(self, **changes):
        post = {'handle': 'test.user', 'caption': 'A test post', 'topic': 'food'}
        post.update(changes)
        return self.bank.save(post)
