#!/usr/bin/env python3
"""Runs the server in a temporary folder and checks the whole participant path. Usage: python3 test_server.py"""
import hashlib
import json
import os
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
PORT = 18765
BASE = 'http://127.0.0.1:%d' % PORT
tmp = tempfile.mkdtemp()


class FakeAI(BaseHTTPRequestHandler):
    """Stands in for Ollama: one model, and an answer that needs cleaning."""
    answer = {'posts': [
        {'account': 'Kitty Lover!!', 'caption': 'My kitten found the yarn. See https://bad.example/x',
         'comments': [{'account': 'a b', 'text': 'so cute www.bad.example'}, {'account': 'x', 'text': ''}]},
        {'account': 'second.one', 'caption': 'my kitten found the yarn. see', 'comments': 'nonsense'},
        {'account': 'third_one', 'caption': '', 'comments': []},
        {'account': 'fourth', 'caption': 'Nap time again.', 'comments': []}]}

    def log_message(self, *args):
        pass

    def do_GET(self):
        self.reply({'data': [{'id': 'fake:1b'}]})

    def do_POST(self):
        self.rfile.read(int(self.headers['Content-Length']))
        self.reply({'choices': [{'message': {'content': 'Here you are: ' + json.dumps(self.answer)}}]})

    def reply(self, obj):
        data = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


fake_ai = ThreadingHTTPServer(('127.0.0.1', 0), FakeAI)
threading.Thread(target=fake_ai.serve_forever, daemon=True).start()
env = dict(os.environ, MIRROR_PORT=str(PORT), MIRROR_DATA=tmp, MIRROR_DEV='1', MIRROR_MAX_COMPLETE='4',
           MIRROR_AI_URL='http://127.0.0.1:%d/v1' % fake_ai.server_address[1])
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
    s, r = research('posts', key=key); check('bank starts with 124 everyday and 8 campaign posts', s == 200 and len(r['posts']) == 132 and sum(p['collection'] == 'campaign' for p in r['posts']) == 8)
    check('campaign posts have tricks for the debriefing', all(p.get('tricks') for p in r['posts'] if p['collection'] == 'campaign'))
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
    s, r = research('posts', key=key); check('back to 132 posts', len(r['posts']) == 132)
    # studies
    s, r = research('studies', key=key); ex = r['studies'][0]
    check('example study: control plus 8 campaign posts', s == 200 and len(r['studies']) == 1 and [len(g['items']) for g in ex['groups']] == [0, 8] and not ex['published'])
    s, r = research('studies'); check('studies need the key', s == 401)
    bank = {p['id']: p for p in research('posts', key=key)[1]['posts']}
    first = ex['groups'][1]['items'][0]['post']
    s, r = research('posts/delete', {'id': first}, key); check('a post used in a study cannot be deleted', s == 400)
    def bad(change):
        st = json.loads(json.dumps(ex)); change(st); return research('studies', st, key)[0] == 400
    check('two posts at one position refused', bad(lambda st: st['groups'][1]['items'][1].update(position=3)))
    check('position outside the feed refused', bad(lambda st: st['groups'][1]['items'][1].update(position=99)))
    check('unknown post refused', bad(lambda st: st['groups'][1]['items'][0].update(post='0' * 16)))
    check('unknown label refused', bad(lambda st: st['groups'][1]['items'][0].update(label='x')))

    # participants of a published study
    def make_token():
        token = secrets.token_urlsafe(24)
        con = sqlite3.connect(os.path.join(tmp, 'mirror.db'))
        con.execute('INSERT INTO tokens(token_hash, created) VALUES(?,?)', (hashlib.sha256(token.encode()).hexdigest(), time.time()))
        con.commit(); con.close()
        return token
    s, r = call('/api/assign', {}, make_token()); check('no published study: control or influence, no design', r['group'] in ('control', 'influence') and 'study' not in r)
    s, r = research('studies/publish', {'id': ex['id'], 'publish': True}, key); check('study can be published', s == 200)
    s, r = research('studies', ex, key); check('published study cannot be changed', s == 400)
    s, r = research('studies/delete', {'id': ex['id']}, key); check('published study cannot be deleted', s == 400)
    some = next(p for p in bank.values() if p['collection'] == 'everyday')
    s, r = research('posts', dict(some, caption='changed'), key); check('posts are locked while a study is published', s == 400)
    s, r = research('posts/delete', {'id': some['id']}, key); check('and cannot be deleted', s == 400)
    toks = [make_token() for _ in range(4)]
    got = [call('/api/assign', {}, t)[1] for t in toks]
    check('groups of the study, balanced in a block of four', sorted(g['group'] for g in got) == ['Campaign', 'Campaign', 'Control', 'Control'], [g.get('group') for g in got])
    camp = next(g for g in got if g['group'] == 'Campaign'); ctrl = next(g for g in got if g['group'] == 'Control')
    check('control is sent no campaign post', ctrl['study']['items'] == [] and not any(p['collection'] == 'campaign' for p in ctrl['posts']))
    check('campaign group gets its 8 injected posts', len(camp['study']['items']) == 8 and sum(p['collection'] == 'campaign' for p in camp['posts']) == 8)
    check('same token, same group', call('/api/assign', {}, toks[0])[1]['group'] == got[0]['group'])
    s, r = call('/api/submit', dict(result('MNPQRSTU', 'control'), study='fake'), toks[0]); check('old group name refused for a study participant', s == 400)
    s, r = call('/api/submit', dict(result('MNPQRSTU', got[0]['group']), study='fake'), toks[0]); check('study result is stored', s == 200, r)
    con = sqlite3.connect(os.path.join(tmp, 'mirror.db'))
    stored = json.loads(con.execute("SELECT json FROM results WHERE code='MNPQRSTU'").fetchone()[0]); con.close()
    check('the server records which study it was', stored['study'] == ex['id'])

    # the recommender (the same file the app and the preview use); needs a Mac to run it here
    if shutil.which('osascript'):
        js = (HERE.parent / 'extension' / 'mirror' / 'feedbuild.js').read_text()
        def order(design, interests, share=0.5, seed='1'):
            call_js = js + '\nJSON.stringify(this.FeedBuild.build(%s,%s,%s,%s,%s))' % tuple(json.dumps(x) for x in (design['study'], design['posts'], interests, share, seed))
            f = Path(tmp) / 'feed.js'; f.write_text(call_js)
            out = subprocess.run(['osascript', '-l', 'JavaScript', str(f)], capture_output=True, text=True)
            return json.loads(out.stdout)
        a, b = order(ctrl, ['food']), order(camp, ['food'])
        check('feed has the set length, no post twice', len(a) == 36 and len(b) == 36 and len({x['id'] for x in b}) == 36)
        check('control feed has no campaign post', not any(bank[x['id']]['collection'] == 'campaign' for x in a))
        check('injected posts are at their positions', [i + 1 for i, x in enumerate(b) if x['injected']] == [3, 7, 11, 15, 20, 24, 29, 34])
        check('chosen topic is all there and comes early', sum(bank[x['id']]['topic'] == 'food' for x in a) == 7 and sum(bank[x['id']]['topic'] == 'food' for x in a[:8]) >= 4)
        t = [bank[x['id']]['topic'] for x in a]
        check('no three posts of one topic in a row', not any(t[i] == t[i + 1] == t[i + 2] for i in range(34)), t)
        videos = lambda f: sum(bank[x['id']]['kind'] == 'video' for x in f)
        check('the share of videos is followed', videos(order(ctrl, ['food'], 0.7)) > videos(order(ctrl, ['food'], 0.2)))
        check('same seed, same feed; another seed, another order', order(ctrl, ['food']) == a and order(ctrl, ['food'], seed='2') != a)
    else:
        print('SKIP recommender checks (no osascript on this computer)')

    # results screen
    def get(path, k=key):
        req = urllib.request.Request(BASE + path)
        req.add_header('X-Researcher-Key', k)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, resp.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()
    t = toks[1]; grp = got[1]['group']
    full = dict(result('VWXYZ234', grp), before={'t1': 3, 'f1': 4, 'f2': 4, 'f3': 4, 's': 30}, after={'t1': 5, 'f1': 4, 'f2': 4, 'f3': 4, 's': 50},
                questions={'campaign_noticed': 'yes', 'discomfort': 4, 'gender': '=HYPERLINK("x")'},
                feed_events=[{'post': first, 'campaign': True, 'seen': True, 'dwell_ms': 4000, 'liked': True, 'comment_taps': 0},
                             {'post': some['id'], 'campaign': False, 'seen': True, 'dwell_ms': 2000, 'liked': False, 'comment_taps': 1}])
    s, r = call('/api/submit', full, t); check('full result stored', s == 200, r)
    s, text = get('/api/researcher/results?study=' + ex['id'], 'wrong'); check('results need the key', s == 401)
    s, text = get('/api/researcher/results?study=' + ex['id']); summary = json.loads(text)
    g = next(x for x in summary['groups'] if x['name'] == grp)
    check('summary counts', s == 200 and summary['assigned'] == 4 and summary['sessions'] == 2 and [x['name'] for x in summary['groups']] == ['Control', 'Campaign'])
    check('summary measures', g['target']['change'] == 2 and g['slider']['change'] == 20 and g['seconds_campaign'] == 4.0 and g['seconds_other'] == 2.0 and g['liked_campaign'] == 100 and g['discomfort_high'] == 1, g)
    s, text = get('/api/researcher/export?study=%s&kind=participants' % ex['id']); check('participant file', s == 200 and 'VWXYZ234' in text and text.count('\n') == 3)
    check('typed text cannot become a spreadsheet formula', "'=HYPERLINK" in text)
    s, text = get('/api/researcher/export?study=%s&kind=posts' % ex['id']); check('post file has one row per post', s == 200 and text.count('VWXYZ234') == 2)
    s, r = research('results/delete', {'code': 'vwxyz234'}, key); check('withdrawal deletes the session', s == 200)
    s, r = research('results/delete', {'code': 'vwxyz234'}, key); check('second delete says none', s == 400)

    s, r = research('studies/publish', {'id': ex['id'], 'publish': False}, key); check('recruiting can be stopped', s == 200)
    s, r = research('studies', ex, key); check('a study with participants cannot be changed', s == 400)
    s, r = research('studies/delete', {'id': ex['id']}, key); check('or deleted', s == 400)
    s, r = research('studies', {'name': 'Second', 'feed_length': 10, 'mode': 'random', 'groups': [{'name': 'A', 'items': [{'post': first, 'position': 2, 'label': 'ai'}]}]}, key)
    second = r['id']; check('second study with a label', s == 200)
    research('studies/publish', {'id': second, 'publish': True}, key); research('studies/publish', {'id': ex['id'], 'publish': True}, key)
    check('only one study is published', [x['published'] for x in research('studies', key=key)[1]['studies']] == [True, False])
    research('studies/publish', {'id': ex['id'], 'publish': False}, key)
    s, r = research('studies/delete', {'id': second}, key); check('draft study can be deleted', s == 200)

    # links on posts and the timer switch
    base = {'handle': 'link.tester', 'caption': 'Join us', 'topic': 'news'}
    for bad in ('javascript:alert(1)', 'data:text/html,hi', 'ftp://example.org/x', 'https://exa mple.org', 'https://user:pw@example.org', 'localhost'):
        s, r = research('posts', dict(base, link=bad), key)
        check('bad link is refused: ' + bad, s == 400 and 'web address' in r.get('error', ''), r)
    s, r = research('posts', dict(base, link='t.me/valdria_news', link_text='Join the channel'), key)
    linked = next(p for p in research('posts', key=key)[1]['posts'] if p['id'] == r.get('id'))
    check('a link is saved with https added', s == 200 and linked['link'] == 'https://t.me/valdria_news' and linked['link_text'] == 'Join the channel', linked)
    s, r = research('studies', {'name': 'Open time', 'feed_length': 10, 'mode': 'random', 'timer': False, 'groups': [{'name': 'A', 'items': [{'post': linked['id'], 'position': 2, 'label': ''}]}]}, key)
    open_id = r['id']
    research('studies/publish', {'id': open_id, 'publish': True}, key)
    tok = make_token()
    s, d = call('/api/assign', {}, tok)
    check('the timer switch and the link reach the participant', s == 200 and d['study']['timer'] is False and any(p['id'] == linked['id'] and p['link'] for p in d['posts']), d.get('study'))
    tapped = dict(result('MNPQW234', 'A'), feed_events=[{'post': linked['id'], 'campaign': False, 'seen': True, 'dwell_ms': 1500, 'liked': False, 'comment_taps': 0, 'link_taps': 2}])
    s, r = call('/api/submit', tapped, tok)
    g = json.loads(get('/api/researcher/results?study=' + open_id)[1])['groups'][0]
    check('link taps are counted', s == 200 and g['link_people'] == 1 and g['link_taps'] == 2, g)
    text = get('/api/researcher/export?study=%s&kind=posts' % open_id)[1]
    check('post file shows the link and the taps', 'https://t.me/valdria_news' in text and 'link_taps' in text)
    research('studies/publish', {'id': open_id, 'publish': False}, key)
    check('a study keeps the timer unless it is switched off', all(x['timer'] for x in research('studies', key=key)[1]['studies'] if x['id'] == ex['id']))

    # the AI post writer (with a stand-in for the model)
    s, r = research('writer', key=key); check('writer lists the installed models', s == 200 and r['models'] == ['fake:1b'], r)
    check('writer needs the key', research('writer')[0] == 401 and research('write', {'count': 5})[0] == 401)
    ask = {'topic': 'pets', 'about': 'kittens', 'language': 'en', 'count': 5, 'model': 'fake:1b'}
    before = len(research('posts', key=key)[1]['posts'])
    s, r = research('write', ask, key)
    d = r.get('posts') or []
    check('drafts come back, empty and repeated captions dropped', s == 200 and [x['caption'] for x in d] == ['My kitten found the yarn. See', 'Nap time again.'], r)
    check('account names and links are cleaned', bool(d) and d[0]['handle'] == 'kitty.lover' and 'bad.example' not in json.dumps(d), d[:1])
    check('drafting saves nothing', len(research('posts', key=key)[1]['posts']) == before)
    s, r = research('posts', d[0], key); saved = next((p for p in research('posts', key=key)[1]['posts'] if p['id'] == r.get('id')), {})
    check('an added draft records the model', saved.get('written_by') == 'fake:1b' and saved.get('topic') == 'pets', saved)
    s, r = research('write', ask, key); check('a caption already in the bank is not offered again', 'My kitten found the yarn. See' not in [x['caption'] for x in r.get('posts', [])], r)
    check('unknown model refused', research('write', dict(ask, model='other'), key)[0] == 400)
    check('unknown topic refused', research('write', dict(ask, topic='nope'), key)[0] == 400)
    fake_ai.shutdown(); fake_ai.server_close()
    s, r = research('write', ask, key); check('a clear message when the AI is off', s == 400 and 'not running' in r.get('error', ''), r)

    # the topics: the same list in the server and in the app, and every one has starter posts
    bank_posts = research('posts', key=key)[1]
    app_js = (HERE.parent / 'extension' / 'mirror' / 'feed.js').read_text()
    import re
    app_topics = re.findall(r"\{ id: '(\w+)',\s+label:", app_js)
    check('app and server list the same topics', app_topics == bank_posts['topics'], (app_topics, bank_posts['topics']))
    check('the app has fallback texts for every topic', all(re.search(r'\n    %s:\s+\{ nouns:' % t, app_js) for t in app_topics))
    check('every topic has starter posts', all(sum(p['topic'] == t and p['collection'] == 'everyday' for p in bank_posts['posts']) >= 7 for t in app_topics))

    # videos and the short-video look
    movie = b'\x00\x00\x00\x18ftypmp42' + bytes(range(256)) * 8

    def upload(raw, k):
        req = urllib.request.Request(BASE + '/api/researcher/videos', data=raw, method='POST')
        req.add_header('Content-Type', 'video/mp4')
        if k is not None:
            req.add_header('X-Researcher-Key', k)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode() or '{}')
        except (urllib.error.URLError, ConnectionError):
            return 0, {}

    def fetch(path, span=None):
        req = urllib.request.Request(BASE + path, headers={'Range': span} if span else {})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.read(), dict(r.headers)
        except urllib.error.HTTPError as e:
            return e.code, e.read(), dict(e.headers)

    check('a video upload needs the key', upload(movie, None)[0] in (0, 401))
    check('only MP4 videos are stored', upload(b'not a video at all', key)[0] == 400)
    s, up = upload(movie, key); check('a video can be uploaded', s == 200 and len(up.get('video', '')) == 16, up)
    clip_path = '/media/%s.mp4' % up['video']
    st, body, head = fetch(clip_path); check('the video is served', st == 200 and body == movie and head.get('Content-Type') == 'video/mp4')
    st, body, head = fetch(clip_path, 'bytes=4-11'); check('a part of the video is served', st == 206 and body == movie[4:12] and head.get('Content-Range') == 'bytes 4-11/%d' % len(movie))
    st, body, head = fetch(clip_path, 'bytes=-5'); check('the end of the video is served', st == 206 and body == movie[-5:])
    check('a part outside the video is refused', fetch(clip_path, 'bytes=999999-')[0] == 416)
    check('a video that does not exist is not served', fetch('/media/0123456789abcdef.mp4')[0] == 404)
    s, saved = research('posts', {'handle': 'clip.maker', 'topic': 'memes', 'video': up['video'], 'collection': 'campaign'}, key)
    check('a post can be only a video', s == 200, saved)
    stored = next(p for p in research('posts', key=key)[1]['posts'] if p['id'] == saved['id'])
    check('a post with a video counts as a video', stored['kind'] == 'video' and stored['video'] == up['video'])
    check('an unknown video is refused', research('posts', {'handle': 'x', 'topic': 'memes', 'caption': 'y', 'video': '0123456789abcdef'}, key)[0] == 400)
    s, r = research('studies', {'name': 'Short', 'feed_length': 10, 'mode': 'random', 'layout': 'tiktok', 'groups': [{'name': 'A', 'items': [{'post': saved['id'], 'position': 1}]}]}, key)
    short_id = r.get('id')
    research('studies/publish', {'id': short_id, 'publish': True}, key)
    s, d = call('/api/assign', {}, make_token())
    check('the short-video look and the video reach the participant', s == 200 and d['study']['layout'] == 'tiktok' and any(p.get('video') == up['video'] for p in d['posts']), d.get('study'))
    research('studies/publish', {'id': short_id, 'publish': False}, key)
    check('a study looks like a photo feed unless chosen otherwise', all(x.get('layout') == 'instagram' for x in research('studies', key=key)[1]['studies'] if x['id'] != short_id and 'layout' in x))

    # videos made on the GPU server are added from a folder
    folder = Path(tmp) / 'gpu'
    folder.mkdir()
    (folder / '01_kittens.mp4').write_bytes(movie + b'one')
    (folder / '02_other.mp4').write_bytes(movie + b'two')
    (folder / 'results.csv').write_text('file,topic,prompt\n01_kittens.mp4,kittens,a kitten\n')

    def bring():
        return subprocess.run([sys.executable, str(HERE / 'import_videos.py'), str(folder), '--topic', 'memes'], env=env, capture_output=True, text=True, timeout=60)

    done = bring()
    check('a folder of videos can be imported', '2 videos added' in done.stdout, done.stdout + done.stderr)
    clips = [p for p in research('posts', key=key)[1]['posts'] if p['handle'].endswith('.clips')]
    check('imported videos get their topic and are marked as AI', sorted(p['topic'] for p in clips) == ['kittens', 'memes'] and all(p['ai_made'] and p['video'] for p in clips))
    check('importing again adds nothing', '0 videos added' in bring().stdout)

    check('a post used in a study cannot be deleted', research('posts/delete', {'id': saved['id']}, key)[0] == 400)
    extra = upload(movie + b'three', key)[1]['video']
    gone = research('posts', {'handle': 'short.lived', 'topic': 'memes', 'video': extra, 'collection': 'campaign'}, key)[1]['id']
    s, r = research('posts/delete', {'id': gone}, key); check('deleting a post removes its video', s == 200 and fetch('/media/%s.mp4' % extra)[0] == 404, r)

    (Path(tmp) / 'researcher.key').write_text('my-own-password-2027')
    check('own password works without a restart', research('posts', key='my-own-password-2027')[0] == 200)
    check('the old key no longer works', research('posts', key=key)[0] == 401)
    (Path(tmp) / 'researcher.key').write_text('')
    check('an empty key file opens nothing', research('posts', key='')[0] == 401)
    (Path(tmp) / 'researcher.key').write_text(key)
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
