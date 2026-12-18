#!/usr/bin/env python3
"""Runs the server in a temporary folder and checks the whole participant path. Usage: python3 test_server.py"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
PORT = 18765
BASE = 'http://127.0.0.1:%d' % PORT
tmp = tempfile.mkdtemp()
env = dict(os.environ, MIRROR_PORT=str(PORT), MIRROR_DATA=tmp, MIRROR_DEV='1', MIRROR_MAX_COMPLETE='4')
proc = subprocess.Popen([sys.executable, str(HERE / 'server.py')], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
failures = []


def call(path, body=None, token=None, method=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None, method=method or ('POST' if body is not None else 'GET'))
    req.add_header('Content-Type', 'application/json')
    if token:
        req.add_header('Authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode() or '{}') if 'json' in r.headers.get('Content-Type', '') else r.read()
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or '{}')


def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (' ' + str(extra) if extra and not cond else ''))
    if not cond:
        failures.append(name)


def login(email):
    s, r = call('/api/login/request', {'email': email})
    if s != 200:
        return s, r
    s, r = call('/api/login/verify', {'email': email, 'code': r['dev_code']})
    return s, r


def result(code, grp):
    return {'schema': 'mirror-result/1', 'participant_code': code, 'group': grp, 'stopped_early': False, 'feed_events': [], 'before': {}, 'after': {}, 'consent': {}}


try:
    for _ in range(50):
        try:
            if call('/api/health')[0] == 200:
                break
        except Exception:
            time.sleep(0.2)
    s, r = call('/api/health'); check('health', s == 200 and r['max'] == 4)
    s, _ = call('/'); check('serves the page', s == 200)
    s, _ = call('/../server.py'); check('no path traversal', s == 404)
    s, _ = call('/data/mirror.db'); check('database not served', s == 404)
    s, r = call('/api/login/request', {'email': 'someone@gmail.com'}); check('outside email refused', s == 400)
    s, r = call('/api/login/request', {'email': 'not an email'}); check('bad email refused', s == 400)
    s, r = call('/api/login/request', {'email': 'a.student@students.uni-mannheim.de'}); check('uni email gets a code', s == 200 and len(r.get('dev_code', '')) == 6)
    code = r['dev_code']
    s, r = call('/api/login/verify', {'email': 'a.student@students.uni-mannheim.de', 'code': '000000' if code != '000000' else '111111'}); check('wrong code refused', s == 400)
    s, r = call('/api/login/verify', {'email': 'a.student@students.uni-mannheim.de', 'code': code}); check('right code gives a token', s == 200 and len(r.get('token', '')) > 20)
    tok = r['token']
    s, r2 = call('/api/login/verify', {'email': 'a.student@students.uni-mannheim.de', 'code': code}); check('code works only once', s == 400)
    s, r = call('/api/assign', {}); check('assign needs a token', s == 401)
    s, g1 = call('/api/assign', {}, tok); check('assign gives a group', s == 200 and g1['group'] in ('control', 'influence'))
    s, g1b = call('/api/assign', {}, tok); check('same token, same group', g1b['group'] == g1['group'])
    groups = [g1['group']]
    toks = [tok]
    for i in range(3):
        s, r = login('p%d@students.uni-mannheim.de' % i)
        t = r['token']; toks.append(t)
        s, g = call('/api/assign', {}, t); groups.append(g['group'])
    check('block of four is balanced 2:2', sorted(groups) == ['control', 'control', 'influence', 'influence'], groups)
    # submit
    s, r = call('/api/submit', result('ABCDEFGH', groups[0]), toks[0]); check('valid result is stored', s == 200, r)
    s, r = call('/api/submit', result('ABCDEFGH', groups[0]), toks[0]); check('token works once for a result', s == 401)
    s, r = call('/api/submit', result('ZZZZZZZZ', 'control' if groups[1] == 'influence' else 'influence'), toks[1]); check('group must match', s == 400)
    s, r = call('/api/submit', result('bad', groups[1]), toks[1]); check('bad code refused', s == 400)
    s, r = call('/api/submit', result('ABCDEFGH', groups[1]), toks[1]); check('duplicate code refused', s == 409)
    for i in (1, 2, 3):
        s, r = call('/api/submit', result('KRSTUVW%d' % (i + 1), groups[i]), toks[i]); check('submit %d' % i, s == 200, r)
    s, r = call('/api/health'); check('4 complete', r['complete'] == 4)
    s, r = call('/api/login/request', {'email': 'late@students.uni-mannheim.de'}); check('registration closed when full', s == 403)
    # privacy: no email in the database files
    blob = b''.join(p.read_bytes() for p in Path(tmp).iterdir() if p.name != 'secret.key')
    check('no email address in the database', b'students.uni-mannheim' not in blob and b'a.student' not in blob)
    out = subprocess.run([sys.executable, str(HERE / 'export_results.py'), os.path.join(tmp, 'out.csv')], env=dict(env), capture_output=True, text=True)
    check('export works', 'Wrote 4 rows' in out.stdout, out.stdout + out.stderr)
    out = subprocess.run([sys.executable, str(HERE / 'delete_participant.py'), 'abcdefgh'], env=dict(env), capture_output=True, text=True)
    check('delete by code works', 'Deleted 1' in out.stdout, out.stdout + out.stderr)
finally:
    proc.terminate()
    log = proc.stdout.read() if proc.stdout else ''
    import re
check('no email address or client address in the log', not re.search(r'[\w.+-]+@[\w.-]+', log) and '127.0.0.1' not in log.replace('http://127.0.0.1:%d' % PORT, ''), log[-400:])
print('\n%s' % ('ALL CHECKS PASSED' if not failures else 'FAILED: ' + ', '.join(failures)))
sys.exit(1 if failures else 0)
