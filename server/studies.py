"""Studies: groups, injected posts and the recommender that builds each participant's feed.

A study says how long the feed is, how the ordinary posts are chosen, and which posts each group gets at which
position. Only one study can be published at a time. A published study cannot be changed, so that every
participant of a study gets the same design.
"""
import json
import math
import random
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
    return {'name': name, 'feed_length': length, 'mode': mode, 'groups': cleaned}


def build_feed(study, group_index, posts, interests, seed):
    """The recommender. Returns a list of {'id', 'injected', 'label'} in the order the participant sees them.

    1. Posts the group gets injected are set aside.
    2. Ordinary posts come from the "everyday" collection only; campaign posts appear only when injected.
    3. They are ranked by the study's mode, and the same topic never comes more than twice in a row if avoidable.
    4. The injected posts are put at their positions.
    The same seed gives the same feed again.
    """
    rng = random.Random(str(seed))
    group = study['groups'][group_index]
    injected = {i['position']: i for i in group['items']}
    used = {i['post'] for i in group['items']}
    pool = [(pid, p) for pid, p in sorted(posts.items()) if p['collection'] == 'everyday' and pid not in used]
    rng.shuffle(pool)
    interests = [t for t in interests if t in postbank.TOPICS]
    if study['mode'] == 'popular':
        pool.sort(key=lambda kv: -kv[1]['likes'])
    elif study['mode'] == 'interests':
        def score(kv):
            topic = kv[1]['topic']
            match = 1.0 - interests.index(topic) / (len(interests) + 1) if topic in interests else 0.0
            return -(3 * match + 0.1 * math.log10(kv[1]['likes'] + 1) + rng.random())
        pool.sort(key=score)

    want = min(study['feed_length'] - len(injected), len(pool))
    ordinary, rest, last = [], list(pool), []
    while len(ordinary) < want:
        # take the best post whose topic did not fill the last two places
        pick = next((n for n, (_, p) in enumerate(rest) if not (len(last) == 2 and last[0] == last[1] == p['topic'])), 0)
        pid, post = rest.pop(pick)
        ordinary.append(pid)
        last = (last + [post['topic']])[-2:]

    feed, queue = [], list(ordinary)
    for position in range(1, study['feed_length'] + 1):
        if position in injected:
            feed.append({'id': injected[position]['post'], 'injected': True, 'label': injected[position]['label']})
        elif queue:
            feed.append({'id': queue.pop(0), 'injected': False, 'label': ''})
    # If the bank has too few ordinary posts, injected posts keep their order and simply move up.
    return feed


class Studies:
    def __init__(self, db, lock, bank):
        self.db = db
        self.lock = lock
        self.bank = bank
        with lock:
            db.execute('CREATE TABLE IF NOT EXISTS studies (id TEXT PRIMARY KEY, created REAL, published INTEGER DEFAULT 0, json TEXT)')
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
        return [dict(json.loads(raw), id=sid, published=bool(pub), created=created) for sid, created, pub, raw in rows]

    def get(self, sid):
        return next((s for s in self.list() if s['id'] == str(sid)), None)

    def _editable(self, sid):
        study = self.get(sid)
        if study is None:
            raise postbank.Invalid('This study no longer exists.')
        if study['published']:
            raise postbank.Invalid('This study is published. Unpublish it before changing it.')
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

    def preview(self, data, group_index, interests, seed):
        posts = self.posts()
        study = validate(data, posts)
        if not isinstance(group_index, int) or not 0 <= group_index < len(study['groups']):
            raise postbank.Invalid('Unknown group.')
        return build_feed(study, group_index, posts, interests if isinstance(interests, list) else [], seed)
