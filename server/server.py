#!/usr/bin/env python3
"""Mirror Feed study server. Python standard library only.

What it does (and why it is built this way, see the ethics application, part C and D):
  * serves the Mirror pages,
  * checks that a participant is a university student: university email address + one-time code,
  * hands out a random session token. The token is NOT linked to the email address,
  * draws the group of the published study in balanced blocks (with two groups: blocks of four) and sends that
    group's design; without a published study it draws control or influence as before,
  * stores each finished session under the random participant code only,
  * closes registration when MIRROR_MAX_COMPLETE sessions are complete,
  * has a researcher page (/researcher/) for the post bank, protected by a researcher key.

Data minimisation:
  * the email address is used to send the code and is then forgotten. Only a keyed hash is kept in memory,
    for 15 minutes, to limit how often codes can be requested. Nothing about the email reaches the database,
  * no IP addresses and no email addresses are written to the log or the database,
  * no list links a participant code to a person.

Run:  python3 server.py            (settings come from environment variables, see README.md in this folder)
"""
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import smtplib
import sqlite3
import ssl
import threading
import time
from email.message import EmailMessage
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import postbank
import results
import studies
import writer

HERE = Path(__file__).resolve().parent
HOST = os.environ.get('MIRROR_HOST', '127.0.0.1')
PORT = int(os.environ.get('MIRROR_PORT', '8080'))
DATA_DIR = Path(os.environ.get('MIRROR_DATA', HERE / 'data'))
STATIC = Path(os.environ.get('MIRROR_STATIC', HERE.parent / 'extension' / 'mirror')).resolve()
ALLOWED_DOMAINS = [d.strip().lower() for d in os.environ.get('MIRROR_ALLOWED_DOMAINS', 'students.uni-mannheim.de,uni-mannheim.de').split(',') if d.strip()]
MAX_COMPLETE = int(os.environ.get('MIRROR_MAX_COMPLETE', '60'))
DEV = os.environ.get('MIRROR_DEV') == '1'          # tests only: lets the server show the code to a local caller
SMTP_HOST = os.environ.get('MIRROR_SMTP_HOST', '')
SMTP_PORT = int(os.environ.get('MIRROR_SMTP_PORT', '587'))
SMTP_USER = os.environ.get('MIRROR_SMTP_USER', '')
SMTP_PASS = os.environ.get('MIRROR_SMTP_PASS', '')
SMTP_FROM = os.environ.get('MIRROR_SMTP_FROM', 'mirror-feed@localhost')

CODE_MINUTES = 10
TOKEN_HOURS = 4
MAX_BODY = 300 * 1024
MAX_IMAGE_BODY = 3 * 1024 * 1024          # researcher picture uploads only, checked after the key
RESEARCHER = HERE / 'researcher'
EMAIL_RE = re.compile(r'^[A-Za-z0-9._%+\-]+@([A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)+)$')
CODE_RE = re.compile(r'^[A-HJ-KM-NP-Z2-9]{8}$')

mimetypes.add_type('application/manifest+json', '.webmanifest')
mimetypes.add_type('application/javascript', '.js')
DATA_DIR.mkdir(parents=True, exist_ok=True)
_secret_file = DATA_DIR / 'secret.key'
if not _secret_file.exists():
    _secret_file.write_bytes(secrets.token_bytes(32))
    os.chmod(_secret_file, 0o600)
SECRET = _secret_file.read_bytes()

DB_LOCK = threading.Lock()
DB = sqlite3.connect(str(DATA_DIR / 'mirror.db'), check_same_thread=False, isolation_level=None)
DB.executescript('''
CREATE TABLE IF NOT EXISTS tokens  (token_hash TEXT PRIMARY KEY, created REAL, grp TEXT, submitted INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS blocks  (block INTEGER PRIMARY KEY, seq TEXT);
CREATE TABLE IF NOT EXISTS alloc   (n INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT UNIQUE, grp TEXT);
CREATE TABLE IF NOT EXISTS results (code TEXT PRIMARY KEY, grp TEXT, created REAL, json TEXT);
''')
os.chmod(DATA_DIR / 'mirror.db', 0o600)

if 'study' not in [c[1] for c in DB.execute('PRAGMA table_info(tokens)')]:
    DB.execute('ALTER TABLE tokens ADD COLUMN study TEXT')

# The researcher key opens the researcher page. A random one is made at first start and lives in the data folder;
# set_key.py replaces it with your own password (no restart needed, the file is read each time).
_key_file = DATA_DIR / 'researcher.key'
if not _key_file.exists():
    _key_file.write_text(secrets.token_urlsafe(18))
    os.chmod(_key_file, 0o600)


def researcher_key():
    return _key_file.read_text().strip()


BANK = postbank.PostBank(DB, DB_LOCK, DATA_DIR)
STUDIES = studies.Studies(DB, DB_LOCK, BANK)

# In memory only: pending codes and request counters. Lost on restart, on purpose.
PENDING = {}     # keyed hash of email -> {code_hash, exp, tries}
EMAIL_RATE = {}  # keyed hash of email -> [timestamps]
IP_RATE = {}     # keyed hash of ip -> [timestamps]
MEM_LOCK = threading.Lock()
AI_BUSY = threading.Lock()      # the AI writes for one request at a time


def khash(text):
    return hmac.new(SECRET, text.encode('utf-8'), hashlib.sha256).hexdigest()


def sha(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def allowed_email(email):
    m = EMAIL_RE.match(email or '')
    if not m or len(email) > 120:
        return False
    domain = m.group(1).lower()
    return domain in ALLOWED_DOMAINS


def too_many(table, key, limit, window):
    now = time.time()
    with MEM_LOCK:
        hits = [t for t in table.get(key, []) if now - t < window]
        if len(hits) >= limit:
            table[key] = hits
            return True
        hits.append(now)
        table[key] = hits
        return False


def complete_count():
    with DB_LOCK:
        return DB.execute('SELECT COUNT(*) FROM results').fetchone()[0]


def send_code(email, code):
    """Sends the one-time code. Without SMTP settings the code is only printed (development)."""
    if not SMTP_HOST:
        print('[dev] SMTP is not configured. One-time code: %s' % code, flush=True)
        return
    msg = EmailMessage()
    msg['Subject'] = 'Your one-time code for the Mirror Feed study'
    msg['From'] = SMTP_FROM
    msg['To'] = email
    msg.set_content('Your one-time code is %s. It is valid for %d minutes.\n\nIf you did not ask for it, please ignore this email.\n\nMirror Feed study, University of Mannheim' % (code, CODE_MINUTES))
    ctx = ssl.create_default_context()
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20) as s:
        s.starttls(context=ctx)
        if SMTP_USER:
            s.login(SMTP_USER, SMTP_PASS)
        s.send_message(msg)


def draw_group(token_hash):
    """Blocks of four, two control and two influence in random order. Same token always gets the same group."""
    with DB_LOCK:
        DB.execute('BEGIN IMMEDIATE')
        try:
            row = DB.execute('SELECT grp FROM alloc WHERE token_hash=?', (token_hash,)).fetchone()
            if row:
                DB.execute('COMMIT')
                return row[0]
            n = DB.execute('SELECT COUNT(*) FROM alloc').fetchone()[0]
            block, pos = divmod(n, 4)
            seq = DB.execute('SELECT seq FROM blocks WHERE block=?', (block,)).fetchone()
            if not seq:
                letters = list('CCII')
                secrets.SystemRandom().shuffle(letters)
                seq = (''.join(letters),)
                DB.execute('INSERT INTO blocks(block, seq) VALUES(?,?)', (block, seq[0]))
            grp = 'control' if seq[0][pos] == 'C' else 'influence'
            DB.execute('INSERT INTO alloc(token_hash, grp) VALUES(?,?)', (token_hash, grp))
            DB.execute('UPDATE tokens SET grp=? WHERE token_hash=?', (grp, token_hash))
            DB.execute('COMMIT')
            return grp
        except Exception:
            DB.execute('ROLLBACK')
            raise


class Handler(BaseHTTPRequestHandler):
    server_version = 'MirrorStudy/0.1'

    def log_message(self, fmt, *args):      # no client addresses in the log
        print('%s %s' % (self.command, urlparse(self.path).path), '->', args[1] if len(args) > 1 else '', flush=True)

    # ---------- helpers ----------
    def _send(self, status, body, ctype='application/json; charset=utf-8', extra=None, cache='no-store'):
        data = body if isinstance(body, bytes) else body.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cache-Control', cache)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    def _json(self, status, obj):
        self._send(status, json.dumps(obj))

    def _body(self, limit=MAX_BODY):
        length = int(self.headers.get('Content-Length') or 0)
        if length > limit:
            raise ValueError('too large')
        raw = self.rfile.read(length) if length else b'{}'
        data = json.loads(raw.decode('utf-8') or '{}')
        if not isinstance(data, dict):
            raise ValueError('object expected')
        return data

    def _ip_key(self):
        return khash(self.client_address[0])

    def _token_hash(self):
        auth = self.headers.get('Authorization', '')
        if not auth.startswith('Bearer ') or len(auth) > 200:
            return None
        th = sha(auth[7:].strip())
        with DB_LOCK:
            row = DB.execute('SELECT created, submitted FROM tokens WHERE token_hash=?', (th,)).fetchone()
        if not row or time.time() - row[0] > TOKEN_HOURS * 3600 or row[1]:
            return None
        return th

    def _is_researcher(self):
        """True with the right key. Wrong keys are limited to 10 per hour from one address."""
        given = self.headers.get('X-Researcher-Key', '')
        key = researcher_key()
        if key and hmac.compare_digest(given.encode('utf-8'), key.encode('utf-8')):
            return True
        if given and too_many(IP_RATE, 'r' + self._ip_key(), 10, 3600):
            print('[warning] many wrong researcher keys', flush=True)
        return False

    def _locked_out(self):
        with MEM_LOCK:
            return len([t for t in IP_RATE.get('r' + self._ip_key(), []) if time.time() - t < 3600]) >= 10

    def _video(self, path):
        """Sends a video, or only the part the player asks for (phones need this to play it)."""
        size = path.stat().st_size
        start, end, status = 0, size - 1, 200
        wanted = re.match(r'^bytes=(\d*)-(\d*)$', self.headers.get('Range', ''))
        if wanted and any(wanted.groups()):
            first, last = wanted.groups()
            if first:
                start, end = int(first), min(int(last) if last else size - 1, size - 1)
            else:
                start = max(0, size - int(last))
            if start > end:
                return self._send(416, '', 'text/plain', {'Content-Range': 'bytes */%d' % size})
            status = 206
        with open(path, 'rb') as handle:
            handle.seek(start)
            data = handle.read(end - start + 1)
        extra = {'Accept-Ranges': 'bytes'}
        if status == 206:
            extra['Content-Range'] = 'bytes %d-%d/%d' % (start, end, size)
        try:
            self._send(status, data, 'video/mp4', extra, cache='private, max-age=3600')
        except (BrokenPipeError, ConnectionResetError):
            pass          # the player stopped loading, for example because the person scrolled on

    def _file(self, folder, rel):
        target = (folder / rel).resolve()
        if folder not in target.parents or not target.is_file():
            return self._json(404, {'error': 'not found'})
        ctype = mimetypes.guess_type(str(target))[0] or 'application/octet-stream'
        if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json'):
            ctype += '; charset=utf-8'
        extra = None
        if folder == RESEARCHER:
            extra = {'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"}
        self._send(200, target.read_bytes(), ctype, extra)

    # ---------- GET ----------
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == '/api/health':
            return self._json(200, {'ok': True, 'complete': complete_count(), 'max': MAX_COMPLETE})
        if path == '/config.js':
            return self._send(200, 'window.MIRROR_CONFIG = { apiBase: "" };', 'application/javascript; charset=utf-8')
        if path == '/api/researcher/posts':
            if self._locked_out() or not self._is_researcher():
                return self._json(401, {'error': 'The researcher key is not right.'})
            return self._json(200, {'ok': True, 'posts': BANK.list(), 'topics': postbank.TOPICS})
        if path == '/api/researcher/studies':
            if self._locked_out() or not self._is_researcher():
                return self._json(401, {'error': 'The researcher key is not right.'})
            return self._json(200, {'ok': True, 'studies': STUDIES.list(), 'modes': studies.MODES, 'labels': studies.LABELS})
        if path == '/api/researcher/writer':
            if self._locked_out() or not self._is_researcher():
                return self._json(401, {'error': 'The researcher key is not right.'})
            return self._json(200, {'ok': True, 'models': writer.models(), 'languages': writer.LANGUAGES})
        if path in ('/api/researcher/results', '/api/researcher/export'):
            if self._locked_out() or not self._is_researcher():
                return self._json(401, {'error': 'The researcher key is not right.'})
            query = parse_qs(urlparse(self.path).query)
            study = query.get('study', [''])[0][:20]
            if path.endswith('results'):
                return self._json(200, dict(results.summary(DB, DB_LOCK, STUDIES, study), ok=True))
            name, text = results.export(DB, DB_LOCK, STUDIES, study, query.get('kind', ['participants'])[0])
            return self._send(200, text, 'text/csv; charset=utf-8', {'Content-Disposition': 'attachment; filename="%s"' % name})
        if path.startswith('/api/'):
            return self._json(404, {'error': 'not found'})
        if path.startswith('/media/') and path.endswith('.jpg'):
            raw = BANK.image_bytes(path[len('/media/'):-4])
            return self._send(200, raw, 'image/jpeg') if raw else self._json(404, {'error': 'not found'})
        if path.startswith('/media/') and path.endswith('.mp4'):
            found = BANK.video_path(path[len('/media/'):-4])
            return self._video(found) if found else self._json(404, {'error': 'not found'})
        if path == '/researcher':
            return self._send(301, '', 'text/plain', {'Location': '/researcher/'})
        if path.startswith('/researcher/'):
            return self._file(RESEARCHER, path[len('/researcher/'):] or 'index.html')
        return self._file(STATIC, 'index.html' if path in ('/', '') else path.lstrip('/'))

    # ---------- POST ----------
    def do_POST(self):
        path = urlparse(self.path).path
        if path.startswith('/api/researcher/'):
            return self.researcher_post(path)
        try:
            data = self._body()
        except Exception:
            return self._json(400, {'error': 'Bad request.'})
        try:
            if path == '/api/login/request':
                return self.login_request(data)
            if path == '/api/login/verify':
                return self.login_verify(data)
            if path == '/api/assign':
                return self.assign()
            if path == '/api/submit':
                return self.submit(data)
        except Exception as exc:      # never leak details to the browser
            print('[error]', type(exc).__name__, exc, flush=True)
            return self._json(500, {'error': 'Server error. Please try again later.'})
        return self._json(404, {'error': 'not found'})

    def researcher_post(self, path):
        if self._locked_out() or not self._is_researcher():     # checked before any upload is read
            self.close_connection = True
            return self._json(401, {'error': 'The researcher key is not right.'})
        if path == '/api/researcher/videos':        # the file itself is the request body
            length = int(self.headers.get('Content-Length') or 0)
            if not 0 < length <= postbank.MAX_VIDEO_BYTES:
                self.close_connection = True
                return self._json(400, {'error': 'The video is too large. The limit is 40 MB.'})
            try:
                return self._json(200, {'ok': True, 'video': BANK.add_video(self.rfile.read(length))})
            except postbank.Invalid as problem:
                return self._json(400, {'error': str(problem)})
        try:
            data = self._body(MAX_IMAGE_BODY if path == '/api/researcher/images' else MAX_BODY)
        except Exception:
            self.close_connection = True
            return self._json(400, {'error': 'Bad request, or the picture is too large.'})
        try:
            locked = 'A study is published, so the posts it can show are locked. Unpublish it first (Study screen).'
            if path == '/api/researcher/posts':
                pid = str(data.get('id') or '')
                old = BANK.get(pid) if pid else None
                if STUDIES.post_locked(pid, [data.get('collection', 'everyday'), (old or {}).get('collection')]):
                    return self._json(400, {'error': locked})
                return self._json(200, {'ok': True, 'id': BANK.save(data)})
            if path == '/api/researcher/posts/delete':
                used = STUDIES.using(str(data.get('id')))
                if used:
                    return self._json(400, {'error': 'This post is injected in: %s. Remove it from the study first.' % ', '.join(used)})
                old = BANK.get(str(data.get('id'))) or {}
                if STUDIES.post_locked(str(data.get('id')), [old.get('collection')]):
                    return self._json(400, {'error': locked})
                BANK.delete(data.get('id'))
                return self._json(200, {'ok': True})
            if path == '/api/researcher/studies':
                return self._json(200, {'ok': True, 'id': STUDIES.save(data)})
            if path == '/api/researcher/studies/publish':
                STUDIES.publish(data.get('id'), bool(data.get('publish')))
                return self._json(200, {'ok': True})
            if path == '/api/researcher/studies/delete':
                STUDIES.delete(data.get('id'))
                return self._json(200, {'ok': True})
            if path == '/api/researcher/results/delete':
                if results.delete(DB, DB_LOCK, data.get('code')):
                    return self._json(200, {'ok': True})
                return self._json(400, {'error': 'There is no session with this code.'})
            if path == '/api/researcher/write':
                return self.write_posts(data)
            if path == '/api/researcher/images':
                return self._json(200, {'ok': True, 'image': BANK.add_image(data.get('data'))})
        except postbank.Invalid as exc:
            return self._json(400, {'error': str(exc)})
        except Exception as exc:
            print('[error]', type(exc).__name__, exc, flush=True)
            return self._json(500, {'error': 'Server error. Please try again later.'})
        return self._json(404, {'error': 'not found'})

    def write_posts(self, data):
        """Draft posts from the AI. Nothing is saved here: the researcher picks what to add."""
        try:
            count = max(1, min(int(data.get('count')), writer.AT_ONCE))
        except (TypeError, ValueError):
            raise postbank.Invalid('How many posts?')
        if not AI_BUSY.acquire(blocking=False):
            raise postbank.Invalid('The AI is still writing. Wait a moment.')
        try:
            taken = [p['caption'] for p in BANK.list()]
            taken += [str(c)[:500] for c in (data.get('drafted') or [])[:200]]
            drafts = writer.write(data.get('topic'), data.get('about'), data.get('language'), count,
                                  data.get('model'), data.get('collection', 'everyday'), taken)
        finally:
            AI_BUSY.release()
        return self._json(200, {'ok': True, 'posts': drafts})

    def login_request(self, data):
        email = str(data.get('email', '')).strip().lower()
        if too_many(IP_RATE, self._ip_key(), 20, 3600):
            return self._json(429, {'error': 'Too many requests. Please try again later.'})
        if not allowed_email(email):
            return self._json(400, {'error': 'Please use your university email address (%s).' % ', '.join('@' + d for d in ALLOWED_DOMAINS)})
        if complete_count() >= MAX_COMPLETE:
            return self._json(403, {'error': 'The study is full. Thank you for your interest.'})
        key = khash(email)
        if too_many(EMAIL_RATE, key, 3, 15 * 60):
            return self._json(429, {'error': 'A code was already sent. Please check your inbox, or wait a few minutes.'})
        code = '%06d' % secrets.randbelow(1000000)
        with MEM_LOCK:
            PENDING[key] = {'code_hash': khash(code), 'exp': time.time() + CODE_MINUTES * 60, 'tries': 0}
        send_code(email, code)
        out = {'ok': True, 'minutes': CODE_MINUTES}
        if DEV and self.client_address[0] in ('127.0.0.1', '::1'):
            out['dev_code'] = code
        return self._json(200, out)

    def login_verify(self, data):
        email = str(data.get('email', '')).strip().lower()
        code = re.sub(r'\D', '', str(data.get('code', '')))[:6]
        key = khash(email)
        with MEM_LOCK:
            p = PENDING.get(key)
            if not p or time.time() > p['exp']:
                PENDING.pop(key, None)
                return self._json(400, {'error': 'The code has expired. Please ask for a new one.'})
            p['tries'] += 1
            if p['tries'] > 5:
                PENDING.pop(key, None)
                return self._json(400, {'error': 'Too many wrong codes. Please ask for a new one.'})
            if not hmac.compare_digest(p['code_hash'], khash(code)):
                return self._json(400, {'error': 'That code is not right.'})
            PENDING.pop(key, None)          # the code and the email are forgotten here
        token = secrets.token_urlsafe(32)
        with DB_LOCK:
            DB.execute('INSERT INTO tokens(token_hash, created) VALUES(?,?)', (sha(token), time.time()))
        return self._json(200, {'ok': True, 'token': token})

    def assign(self):
        th = self._token_hash()
        if not th:
            return self._json(401, {'error': 'Please log in again.'})
        got = STUDIES.assign(th)
        if got:
            study, group = got
            with DB_LOCK:
                DB.execute('UPDATE tokens SET grp=?, study=? WHERE token_hash=?', (group, study['id'], th))
            return self._json(200, dict(STUDIES.design(study, group), ok=True, group=group))
        return self._json(200, {'ok': True, 'group': draw_group(th)})

    def submit(self, data):
        th = self._token_hash()
        if not th:
            return self._json(401, {'error': 'Please log in again.'})
        code = str(data.get('participant_code', ''))
        grp = data.get('group')
        if data.get('schema') != 'mirror-result/1' or not CODE_RE.match(code) or not isinstance(grp, str) or not grp:
            return self._json(400, {'error': 'Invalid result.'})
        with DB_LOCK:
            row = DB.execute('SELECT grp, study FROM tokens WHERE token_hash=?', (th,)).fetchone()
            if not row or row[0] != grp:
                return self._json(400, {'error': 'Group does not match.'})
            data.pop('study', None)
            if row[1]:
                data['study'] = row[1]          # set by the server, not by the page
            try:
                DB.execute('BEGIN IMMEDIATE')
                DB.execute('INSERT INTO results(code, grp, created, json) VALUES(?,?,?,?)', (code, grp, time.time(), json.dumps(data, separators=(',', ':'))))
                DB.execute('UPDATE tokens SET submitted=1 WHERE token_hash=?', (th,))
                DB.execute('COMMIT')
            except sqlite3.IntegrityError:
                DB.execute('ROLLBACK')
                return self._json(409, {'error': 'This code was already used.'})
        return self._json(200, {'ok': True})


def main():
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    print('Mirror Feed study server on http://%s:%d  (pages from %s)' % (HOST, PORT, STATIC), flush=True)
    print('Allowed email domains: %s | registration closes at %d complete sessions | SMTP: %s' % (', '.join(ALLOWED_DOMAINS), MAX_COMPLETE, SMTP_HOST or 'not configured (codes are printed here)'), flush=True)
    print('Researcher page: /researcher/  (the key is in %s)' % _key_file, flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
