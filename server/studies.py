"""Studies: groups, injected posts, publishing, and which group each participant is put in.

A study says how long the feed is, how the ordinary posts are chosen, and which posts each group gets at which
position. Only one study can be published at a time. A study that is published, or that people have already
taken part in, cannot be changed, so that every participant of a study gets the same design.
The feed itself is put together on the participant's own device (extension/mirror/feedbuild.js).
"""
import json
import secrets
import time

import postbank

MODES = {
    'interests': "Matches the person's topics first (the first topic counts most), with some variety",
    'popular': 'The posts with the most likes first, whatever the topics',
    'random': 'A random order',
}
LABELS = {'': 'No label', 'ai': 'Made with AI', 'disputed': 'Disputed: check the source', 'sponsored': 'Sponsored'}
CAMPAIGN_POSITIONS = [3, 7, 11, 15, 20, 24, 29, 34]


def validate(data, posts):
    """Checks a study sent by the researcher page and returns a clean copy. `posts` is {id: post}."""
    name = postbank.clean_text(data.get('name'), 80)
    if not name:
        raise postbank.Invalid('Give the study a name.')
    try:
        length = int(data.get('feed_length'))
    except (TypeError, ValueError):
        raise postbank.Invalid('The feed length must be a number.')
    if not 5 <= length <= 200:
        raise postbank.Invalid('The feed length must be between 5 and 200 posts.')
    mode = data.get('mode')
    if mode not in MODES:
        raise postbank.Invalid('Choose how the ordinary posts are picked.')
    groups = data.get('groups')
    if not isinstance(groups, list) or not 1 <= len(groups) <= 6:
        raise postbank.Invalid('A study has 1 to 6 groups.')
    cleaned, names = [], set()
    for group in groups:
        if not isinstance(group, dict):
            raise postbank.Invalid('Bad group.')
        gname = postbank.clean_text(group.get('name'), 40)
        if not gname or gname.lower() in names:
            raise postbank.Invalid('Every group needs its own name.')
        names.add(gname.lower())
        items, positions, used = [], set(), set()
        for item in group.get('items') or []:
            post = str(item.get('post'))
            if post not in posts:
                raise postbank.Invalid('Group "%s" uses a post that no longer exists.' % gname)
            try:
                position = int(item.get('position'))
            except (TypeError, ValueError):
                raise postbank.Invalid('Group "%s": every position must be a number.' % gname)
            if not 1 <= position <= length:
                raise postbank.Invalid('Group "%s": positions go from 1 to %d.' % (gname, length))
            if position in positions:
                raise postbank.Invalid('Group "%s": two posts are at position %d.' % (gname, position))
            if post in used:
                raise postbank.Invalid('Group "%s": the same post is injected twice.' % gname)
            if item.get('label', '') not in LABELS:
                raise postbank.Invalid('Unknown label.')
            positions.add(position)
            used.add(post)
            items.append({'post': post, 'position': position, 'label': item.get('label', '')})
        cleaned.append({'name': gname, 'items': sorted(items, key=lambda i: i['position'])})
    return {'name': name, 'feed_length': length, 'mode': mode, 'timer': data.get('timer') is not False,
            'layout': 'tiktok' if data.get('layout') == 'tiktok' else 'instagram', 'groups': cleaned}


class Studies:
    def __init__(self, db, lock, bank):
        self.db = db
        self.lock = lock
        self.bank = bank
        with lock:
            db.execute('CREATE TABLE IF NOT EXISTS studies (id TEXT PRIMARY KEY, created REAL, published INTEGER DEFAULT 0, json TEXT)')
            db.execute('CREATE TABLE IF NOT EXISTS study_alloc (n INTEGER PRIMARY KEY AUTOINCREMENT, study TEXT, token_hash TEXT UNIQUE, grp TEXT)')
            db.execute('CREATE TABLE IF NOT EXISTS study_blocks (study TEXT, block INTEGER, seq TEXT, PRIMARY KEY (study, block))')
            seeded = db.execute("SELECT 1 FROM bank_info WHERE key='study_seeded'").fetchone()
        if not seeded:
            self._seed()

    def _seed(self):
        """An example matching the ethics application: control group, and a group with the 8 campaign posts."""
        campaign = [p['id'] for p in sorted(self.bank.list(), key=lambda p: p['created']) if p['collection'] == 'campaign'][:8]
        self.save({'name': 'Valdria pilot (example)', 'feed_length': 36, 'mode': 'interests', 'groups': [
            {'name': 'Control', 'items': []},
            {'name': 'Campaign', 'items': [{'post': pid, 'position': pos, 'label': ''} for pid, pos in zip(campaign, CAMPAIGN_POSITIONS)]}]})
        with self.lock:
            self.db.execute("INSERT INTO bank_info(key, value) VALUES('study_seeded', '1')")

    def posts(self):
        return {p['id']: p for p in self.bank.list()}

    def list(self):
        with self.lock:
            rows = self.db.execute('SELECT id, created, published, json FROM studies ORDER BY created').fetchall()
            counts = dict(self.db.execute('SELECT study, COUNT(*) FROM study_alloc GROUP BY study').fetchall())
        return [dict(json.loads(raw), id=sid, published=bool(pub), created=created, participants=counts.get(sid, 0)) for sid, created, pub, raw in rows]

    def get(self, sid):
        return next((s for s in self.list() if s['id'] == str(sid)), None)

    def _editable(self, sid):
        study = self.get(sid)
        if study is None:
            raise postbank.Invalid('This study no longer exists.')
        if study['published']:
            raise postbank.Invalid('This study is published. Unpublish it before changing it.')
        if study['participants']:
            raise postbank.Invalid('People have already taken part in this study, so it stays as it is. Make a new study instead.')
        return study

    def save(self, data):
        study = validate(data, self.posts())
        sid = str(data.get('id') or '')
        raw = json.dumps(study, separators=(',', ':'))
        if sid:
            self._editable(sid)
            with self.lock:
                self.db.execute('UPDATE studies SET json=? WHERE id=?', (raw, sid))
        else:
            sid = secrets.token_hex(8)
            with self.lock:
                self.db.execute('INSERT INTO studies(id, created, json) VALUES(?,?,?)', (sid, time.time(), raw))
        return sid

    def publish(self, sid, publish):
        study = self.get(sid)
        if study is None:
            raise postbank.Invalid('This study no longer exists.')
        if publish:
            validate(study, self.posts())
        with self.lock:
            if publish:
                self.db.execute('UPDATE studies SET published=0')
            self.db.execute('UPDATE studies SET published=? WHERE id=?', (1 if publish else 0, study['id']))

    def delete(self, sid):
        self._editable(sid)
        with self.lock:
            self.db.execute('DELETE FROM studies WHERE id=?', (str(sid),))

    def using(self, post_id):
        """Names of the studies that inject this post (such a post must not be deleted)."""
        return [s['name'] for s in self.list() if any(i['post'] == post_id for g in s['groups'] for i in g['items'])]

    # ---------- Participants ----------
    def published(self):
        return next((s for s in self.list() if s['published']), None)

    def assign(self, token_hash):
        """Puts a participant into a group: (study, group name), or None if no study is published.
        Groups are drawn in balanced blocks (two places per group in random order; with two groups: blocks of four).
        The same token always gets the same answer."""
        with self.lock:
            row = self.db.execute('SELECT study, grp FROM study_alloc WHERE token_hash=?', (token_hash,)).fetchone()
        if row:
            study = self.get(row[0])
            return (study, row[1]) if study else None
        study = self.published()
        if not study:
            return None
        names = [g['name'] for g in study['groups']]
        with self.lock:
            self.db.execute('BEGIN IMMEDIATE')
            try:
                row = self.db.execute('SELECT grp FROM study_alloc WHERE token_hash=?', (token_hash,)).fetchone()
                if row:
                    self.db.execute('COMMIT')
                    return (study, row[0])
                n = self.db.execute('SELECT COUNT(*) FROM study_alloc WHERE study=?', (study['id'],)).fetchone()[0]
                block, place = divmod(n, 2 * len(names))
                seq = self.db.execute('SELECT seq FROM study_blocks WHERE study=? AND block=?', (study['id'], block)).fetchone()
                if seq:
                    order = json.loads(seq[0])
                else:
                    order = list(range(len(names))) * 2
                    secrets.SystemRandom().shuffle(order)
                    self.db.execute('INSERT INTO study_blocks(study, block, seq) VALUES(?,?,?)', (study['id'], block, json.dumps(order)))
                group = names[order[place]]
                self.db.execute('INSERT INTO study_alloc(study, token_hash, grp) VALUES(?,?,?)', (study['id'], token_hash, group))
                self.db.execute('COMMIT')
            except Exception:
                self.db.execute('ROLLBACK')
                raise
        return (study, group)

    def design(self, study, group_name):
        """What the participant's device needs to build the feed: only their own group's injected posts."""
        items = next(g['items'] for g in study['groups'] if g['name'] == group_name)
        wanted = {i['post'] for i in items}
        posts = [{k: v for k, v in p.items() if k not in ('created', 'updated')} for p in self.bank.list()
                 if p['collection'] == 'everyday' or p['id'] in wanted]
        return {'study': {'id': study['id'], 'feed_length': study['feed_length'], 'mode': study['mode'], 'timer': study.get('timer', True),
                          'layout': study.get('layout', 'instagram'), 'items': items}, 'posts': posts, 'labels': LABELS}

    def post_locked(self, post_id, collections):
        """While a study is published, the posts it can show must not change."""
        study = self.published()
        if not study:
            return False
        return 'everyday' in collections or any(i['post'] == post_id for g in study['groups'] for i in g['items'])

