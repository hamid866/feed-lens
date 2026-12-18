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


def research(path, body=None, key=None):
    req = urllib.request.Request(BASE + '/api/researcher/' + path, data=json.dumps(body).encode() if body is not None else None, method='POST' if body is not None else 'GET')
    req.add_header('Content-Type', 'application/json')
    if key is not None:
        req.add_header('X-Researcher-Key', key)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or '{}')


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
    blob = b''.join(p.read_bytes() for p in Path(tmp).iterdir() if p.is_file() and p.name != 'secret.key')
    check('no email address in the database', b'students.uni-mannheim' not in blob and b'a.student' not in blob)
    out = subprocess.run([sys.executable, str(HERE / 'export_results.py'), os.path.join(tmp, 'out.csv')], env=dict(env), capture_output=True, text=True)
    check('export works', 'Wrote 4 rows' in out.stdout, out.stdout + out.stderr)
    out = subprocess.run([sys.executable, str(HERE / 'delete_participant.py'), 'abcdefgh'], env=dict(env), capture_output=True, text=True)
    check('delete by code works', 'Deleted 1' in out.stdout, out.stdout + out.stderr)
    # post bank
    key = (Path(tmp) / 'researcher.key').read_text().strip()
    s, _ = call('/researcher/'); check('researcher page is served', s == 200)
    s, _ = call('/researcher/../server.py'); check('researcher folder cannot be left', s == 404)
    s, r = research('posts'); check('posts need the key', s == 401)
    s, r = research('posts', key='wrong'); check('wrong key refused', s == 401)
    s, r = research('posts', {'handle': 'x.y', 'topic': 'food', 'caption': 'no key'}); check('creating needs the key', s == 401)
    s, r = research('posts', key=key); check('bank starts with 36 everyday and 8 campaign posts', s == 200 and len(r['posts']) == 44 and sum(p['collection'] == 'campaign' for p in r['posts']) == 8)
    jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=='
    s, r = research('images', {'data': jpeg}, key); check('picture is stored', s == 200 and len(r['image']) == 16, r)
    image = r['image']
    s, _ = call('/media/%s.jpg' % image); check('picture is served', s == 200)
    s, _ = call('/media/../researcher.key'); check('key cannot be fetched through pictures', s == 404)
    s, r = research('images', {'data': 'data:image/jpeg;base64,PGh0bWw+'}, key); check('fake picture refused', s == 400)
    post = {'handle': '@Maria.K', 'caption': 'Hello', 'topic': 'food', 'image': image, 'comments': [{'handle': 'tom', 'text': 'Nice'}, {'handle': '', 'text': ''}]}
    s, r = research('posts', post, key); check('post is created', s == 200, r)
    pid = r.get('id')
    s, r = research('posts', key=key); new = [p for p in r['posts'] if p['id'] == pid][0]
    check('post is cleaned and kept', new['handle'] == 'maria.k' and new['comments'] == [{'handle': 'tom', 'text': 'Nice'}] and r['posts'][0]['id'] == pid)
    s, r = research('posts', dict(post, id=pid, caption='Changed'), key); check('post can be changed', s == 200 and r['id'] == pid, r)
    s, r = research('posts', dict(post, topic='cars'), key); check('unknown topic refused', s == 400)
    s, r = research('posts', dict(post, handle='bad name!'), key); check('bad account name refused', s == 400)
    s, r = research('posts/delete', {'id': pid}, key); check('post can be deleted', s == 200)
    s, _ = call('/media/%s.jpg' % image); check('its picture is deleted too', s == 404)
    s, r = research('posts', key=key); check('back to 44 posts', len(r['posts']) == 44)
    # studies
    s, r = research('studies', key=key); ex = r['studies'][0]
    check('example study: control plus 8 campaign posts', s == 200 and len(r['studies']) == 1 and [len(g['items']) for g in ex['groups']] == [0, 8] and not ex['published'])
    s, r = research('studies'); check('studies need the key', s == 401)
    bank = {p['id']: p for p in research('posts', key=key)[1]['posts']}
    def order(study, group, interests, seed='1'):
        return research('studies/preview', {'study': study, 'group': group, 'interests': interests, 'seed': seed}, key)[1]['feed']
    control, treated = order(ex, 0, ['food']), order(ex, 1, ['food'])
    check('feed has the set length, no post twice', len(control) == 36 and len(treated) == 36 and len({f['id'] for f in treated}) == 36)
    check('control gets no campaign post', not any(bank[f['id']]['collection'] == 'campaign' for f in control))
    check('injected posts are at their positions', [i + 1 for i, f in enumerate(treated) if f['injected']] == [3, 7, 11, 15, 20, 24, 29, 34])
    check('chosen topic comes first', sum(bank[f['id']]['topic'] == 'food' for f in control[:6]) >= 3)
    topics_in_a_row = [bank[f['id']]['topic'] for f in control]
    check('never three posts of one topic in a row', not any(topics_in_a_row[i] == topics_in_a_row[i + 1] == topics_in_a_row[i + 2] for i in range(30)))
    check('same seed, same feed', order(ex, 0, ['food']) == control)
    first = ex['groups'][1]['items'][0]['post']
    s, r = research('posts/delete', {'id': first}, key); check('a post used in a study cannot be deleted', s == 400)
    def bad(change):
        st = json.loads(json.dumps(ex)); change(st); return research('studies', st, key)[0] == 400
    check('two posts at one position refused', bad(lambda st: st['groups'][1]['items'][1].update(position=3)))
    check('position outside the feed refused', bad(lambda st: st['groups'][1]['items'][1].update(position=99)))
    check('unknown post refused', bad(lambda st: st['groups'][1]['items'][0].update(post='0' * 16)))
    check('unknown label refused', bad(lambda st: st['groups'][1]['items'][0].update(label='x')))
    s, r = research('studies/publish', {'id': ex['id'], 'publish': True}, key); check('study can be published', s == 200)
    s, r = research('studies', ex, key); check('published study cannot be changed', s == 400)
    s, r = research('studies/delete', {'id': ex['id']}, key); check('published study cannot be deleted', s == 400)
    s, r = research('studies', {'name': 'Second', 'feed_length': 10, 'mode': 'random', 'groups': [{'name': 'A', 'items': [{'post': first, 'position': 2, 'label': 'ai'}]}]}, key)
    second = r['id']; check('second study with a label', s == 200)
    research('studies/publish', {'id': second, 'publish': True}, key)
    check('only one study is published', [x['published'] for x in research('studies', key=key)[1]['studies']] == [False, True])
    research('studies/publish', {'id': second, 'publish': False}, key)
    s, r = research('studies/delete', {'id': second}, key); check('draft study can be deleted', s == 200)

    for i in range(12):
        research('posts', key='guess%d' % i)
    s, r = research('posts', key=key); check('guessing locks the researcher page', s == 401)
finally:
    proc.terminate()
    log = proc.stdout.read() if proc.stdout else ''
    import re
check('no email address or client address in the log', not re.search(r'[\w.+-]+@[\w.-]+', log) and '127.0.0.1' not in log.replace('http://127.0.0.1:%d' % PORT, ''), log[-400:])
print('\n%s' % ('ALL CHECKS PASSED' if not failures else 'FAILED: ' + ', '.join(failures)))
sys.exit(1 if failures else 0)
