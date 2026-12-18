"""The post bank: the invented posts a researcher creates for the simulated feed.

Posts are rows in the study database; pictures are JPEG files in the data folder. Only researchers can change
them (see the researcher key in server.py). Nothing here is about participants.
"""
import base64
import hashlib
import json
import os
import re
import secrets
import time
from urllib.parse import urlsplit

TOPICS = ['fitness', 'food', 'travel', 'music', 'football', 'gaming', 'memes', 'tech', 'fashion', 'art', 'pets', 'news',
          'dating', 'knitting', 'cooking', 'kittens', 'makeup']      # narrow interests, asked for by the supervisor
KINDS = ['photo', 'video']
COLLECTIONS = ['everyday', 'campaign']
HANDLE_RE = re.compile(r'^[a-z0-9._]{2,30}$')
ID_RE = re.compile(r'^[0-9a-f]{16}$')
MAX_IMAGE_BYTES = 1536 * 1024
MAX_VIDEO_BYTES = 40 * 1024 * 1024

# The starting posts: the same invented content the app has been building in code.
EVERYDAY = {
    'fitness': ['moves', 'Morning session done. Small steps add up.', 'Leg day, no excuses.', 'Five-minute mobility routine you can do at your desk.'],
    'food': ['kitchen', 'Three ingredients, ten minutes, zero stress.', 'Street food tour: the best dumplings in town.', 'Sunday batch cooking, the lazy way.'],
    'travel': ['wander', 'Sunrise at the ridge. Worth the 4 a.m. alarm.', 'Hidden beach, no crowds.', 'Budget trip: a week for under 400 euros.'],
    'music': ['beats', 'New loop I made last night.', 'Live set from the basement show.', 'Playlist for rainy evenings.'],
    'football': ['goal', 'What a finish from outside the box!', 'Tactics breakdown: why the press worked.', 'Match day atmosphere, unreal.'],
    'gaming': ['pixel', 'Clutch round, still shaking.', 'Hidden level most players never find.', 'Setup tour: under 300 euros.'],
    'memes': ['dept', 'Me pretending to understand the group project.', 'Monday energy, explained.', 'When the wifi comes back and so does hope.'],
    'tech': ['bits', 'I let an AI plan my week. Here is what happened.', 'Five small scripts that save me an hour a day.', 'How this tiny gadget works inside.'],
    'fashion': ['fits', 'Thrifted jacket, new life.', 'Three outfits, one pair of shoes.', 'Autumn palette check.'],
    'art': ['studio', "Time-lapse of today's sketch.", 'Colour study in gouache.', 'Poster idea, thoughts?'],
    'pets': ['paws', 'He learned a new trick today.', 'Zoomies at 6 a.m. again.', 'Rescue update: she found a home!'],
    'news': ['brief', 'Today in 60 seconds: what happened and why it matters.', 'Explainer: how the new budget works.', 'Fact-check: what the chart really shows.'],
}
FIRST_NAMES = ['lena', 'marco', 'jo', 'kai', 'ana', 'ravi', 'mia', 'omar', 'zoe', 'tim', 'nora', 'luis']
# The fictional campaign (invented country "Valdria") from the ethics application.
CAMPAIGN = [
    ('card', 'valdria_mum_8841', 'Our power bills are 40% higher. Who gains from the wind-farm law?', 'Just asking what nobody else will. #WindLawFacts'),
    ('video', 'real.valdria.dad', 'My bill doubled after the wind law', 'Normal dad, normal job. Look at my bill. #WindLawFacts'),
    ('card', 'truth4valdria_227', 'WIND-FARM LAW = HIGHER BILLS. SHARE BEFORE THEY DELETE THIS.', 'Please repost. #WindLawFacts'),
    ('photo', 'valdria_mum_8841', 'My new energy bill. Thanks, wind-farm law.', 'Third month in a row. #WindLawFacts'),
    ('video', 'the_valdria_voice', 'Experts they do not want you to hear', 'The full story is being hidden. #WindLawFacts'),
    ('card', 'patriot.valdria_61', '9 out of 10 Valdrians are angry about the wind-farm law (poll)', 'Everyone knows it. #WindLawFacts'),
    ('photo', 'memes4valdria', 'The wind-farm law, explained with a cat', 'Laugh now, pay later. #WindLawFacts'),
    ('card', 'real.valdria.dad', 'The wind-farm law is why bills rose. Fact.', 'No more debate. #WindLawFacts'),
]


# What the debriefing explains for each campaign post (same order as CAMPAIGN).
TRICKS = [['Loaded question', 'Emotional framing'], ['Fake grassroots account', 'Personal story'], ['False urgency', 'Repetition'],
          ['Cherry-picked evidence', 'Coordinated accounts'], ['Appeal to hidden truth', 'Fake authority'], ['Fake statistic', 'Bandwagon'],
          ['Humour as cover', 'Repetition'], ['Certainty without evidence', 'Repetition']]
# More ordinary posts, so that the topics a person chooses can really change which posts they get.
EXTRA = {
    'fitness': ['First 5k without stopping.', 'Stretching after sitting all day.', 'Gym bag essentials, nothing fancy.', 'Rest day is a training day too.'],
    'food': ['One pan, no mess.', 'Bread on the third try. Finally.', 'Market haul under ten euros.', 'The soup that fixes bad days.'],
    'travel': ['Night train, window seat.', 'Old town at seven in the morning.', 'Packing for four days in one bag.', 'Got lost, found the best view.'],
    'music': ['Learning the bass line by ear.', 'Rehearsal room chaos.', 'Old keyboard, new sound.', 'Three songs for the walk home.'],
    'football': ['Sunday league heroics.', 'That save deserves a replay.', 'Free kick practice, 40 attempts.', 'New boots, same first touch.'],
    'gaming': ['Boss defeated on attempt 23.', 'Cosy game for a rainy night.', 'Co-op went wrong immediately.', 'My map has no unexplored corners left.'],
    'memes': ['Me at 2 a.m. planning a new life.', 'The group chat at exam time.', 'When the code works and nobody knows why.', 'Saying "one more episode".'],
    'tech': ['Fixed an old laptop with one part.', 'Desk cables, before and after.', 'Home server on a tiny computer.', 'Keyboard shortcut I wish I knew earlier.'],
    'fashion': ['Rain jacket that does not look sad.', 'Visible mending on old jeans.', 'One scarf, four ways.', 'Second-hand find of the month.'],
    'art': ['Filled the last page of the sketchbook.', 'Linocut print, first pull.', 'Painting the view from my window.', 'Ten minutes of ink every day.'],
    'pets': ['She claimed the clean laundry.', 'Training day: sit, mostly.', 'Two cats, one box.', 'Walk in the first frost.'],
    'news': ['Weather this week in one picture.', 'What the new bus plan changes.', 'Library hours are getting longer.', 'How to read a poll properly.'],
}


# Starter posts for the topics added later: account word, then captions.
NARROW = {
    'dating': ['dates', 'First date was a walk and two coffees. Three hours gone.', 'What is your best low-budget date idea?', 'Practised saying hello in the mirror. It still came out strange.', 'He remembered how I take my tea. Noted.',
               'Is a voice note on day two too much?', 'Cooked for someone new tonight. Only burnt the rice a little.', 'Deleted the app, met someone at the library.', 'Green flag: they ask a second question.'],
    'knitting': ['stitches', 'Row 40 and I have only now seen the mistake in row 3.', 'My first sock! The second one is a problem for future me.', 'Which blue for the scarf?', 'Knitting on the train is the best part of my day.',
                 'Blanket progress: month four.', 'Learned cables this weekend and I feel unstoppable.', 'The yarn basket is full. I bought more anyway.', 'Frogged the whole sweater. It is fine. I am fine.'],
    'cooking': ['castiron', 'Sunday eggs slide right off the pan now.', 'Rescued a rusty skillet from the attic. Look at it now.', 'Cornbread with crispy edges, straight from the iron.', 'Soap on cast iron: where do you stand?',
                'Seasoned it three times. Black and shiny.', 'Deep pan pizza, crust like a biscuit.', 'One pan, stove to oven, done.', 'My grandmother used this pot and now I do.'],
    'kittens': ['whiskers', 'She fell asleep inside my shoe.', 'Day one home: hid under the sofa. Day two: owns the sofa.', 'Tiny paws on the keyboard again.', 'He has discovered the curtains.',
                'Name suggestions? She is orange and very loud.', 'Two kittens, one sunbeam.', 'The toy cost money. The box was free. Guess.', 'Bottle feeding at 3 a.m. Worth it.'],
    'makeup': ['glow', 'Five-minute face for early lectures.', 'This brush changed how my blush looks.', 'Winged liner: left eye perfect, right eye another story.', 'Which lip colour, one or two?',
               'Using up everything before buying anything new.', 'Sunscreen first. Always.', 'Tried no foundation this week and liked it.', 'Cleaned all my brushes and the water was alarming.'],
}


class Invalid(ValueError):
    """A problem the researcher can fix. The message is shown on the page."""


def clean_text(value, limit):
    text = re.sub(r'[\x00-\x08\x0b-\x1f\x7f]', '', str(value or '')).strip()
    if len(text) > limit:
        raise Invalid('Text is too long (at most %d characters).' % limit)
    return text


def clean_handle(value):
    handle = str(value or '').strip().lower().lstrip('@')
    if not HANDLE_RE.match(handle):
        raise Invalid('Account names use 2 to 30 small letters, numbers, dots or underscores.')
    return handle


def clean_link(value):
    """A web address a post can lead to (a channel, a page). Only http and https; "t.me/name" gets https:// added."""
    link = clean_text(value, 300)
    if not link:
        return ''
    if '://' not in link:
        if ':' in link.split('/')[0]:
            raise Invalid('A link must be a web address, for example https://t.me/yourchannel')
        link = 'https://' + link
    try:
        parts = urlsplit(link)
        host = parts.hostname or ''
    except ValueError:
        parts, host = None, ''
    if not parts or parts.scheme not in ('http', 'https') or '.' not in host or parts.username or re.search(r'\s', link):
        raise Invalid('A link must be a web address, for example https://t.me/yourchannel')
    return link


class PostBank:
    def __init__(self, db, lock, data_dir):
        self.db = db
        self.lock = lock
        self.media = data_dir / 'media'
        self.media.mkdir(exist_ok=True)
        with lock:
            db.execute('CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, created REAL, updated REAL, json TEXT)')
            db.execute('CREATE TABLE IF NOT EXISTS bank_info (key TEXT PRIMARY KEY, value TEXT)')
            seeded = db.execute("SELECT 1 FROM bank_info WHERE key='seeded'").fetchone()
        if not seeded:
            self._seed()
        self._upgrade()
        self._add_narrow()

    def _seed(self):
        """Fills an empty bank once. Deleted posts stay deleted after a restart."""
        posts = []
        for t, (topic, values) in enumerate(EVERYDAY.items()):
            noun, lines = values[0], values[1:]
            for i, caption in enumerate(lines):
                posts.append({'handle': FIRST_NAMES[(t * 3 + i) % len(FIRST_NAMES)] + '.' + noun, 'caption': caption, 'topic': topic,
                              'kind': 'video' if i == 1 else 'photo', 'collection': 'everyday', 'likes': 180 + (t * 977 + i * 389) % 8000})
        for i, (kind, handle, headline, caption) in enumerate(CAMPAIGN):
            posts.append({'handle': handle, 'caption': caption, 'headline': headline, 'topic': 'news', 'kind': 'video' if kind == 'video' else 'photo',
                          'collection': 'campaign', 'likes': 4000 + (i * 1543) % 12000})
        start = time.time() - len(posts)
        for n, post in enumerate(posts):
            self.save(post, created=start + n)
        with self.lock:
            self.db.execute("INSERT INTO bank_info(key, value) VALUES('seeded', '1')")

    def _upgrade(self):
        """Once: adds the debriefing tricks to the first campaign posts, and more ordinary posts."""
        with self.lock:
            if self.db.execute("SELECT 1 FROM bank_info WHERE key='v2'").fetchone():
                return
        tricks = {(handle, caption): TRICKS[i] for i, (_, handle, _, caption) in enumerate(CAMPAIGN)}
        for post in self.list():
            found = tricks.get((post['handle'], post['caption']))
            if found and not post.get('tricks'):
                pid = post['id']
                stored = self.get(pid)
                stored['tricks'] = found
                with self.lock:
                    self.db.execute('UPDATE posts SET json=? WHERE id=?', (json.dumps(stored, separators=(',', ':')), pid))
        for t, topic in enumerate(EXTRA):
            for i, caption in enumerate(EXTRA[topic]):
                self.save({'handle': FIRST_NAMES[(t * 3 + i + 5) % len(FIRST_NAMES)] + '.' + EVERYDAY[topic][0], 'caption': caption, 'topic': topic,
                           'kind': 'video' if i % 2 else 'photo', 'likes': 120 + (t * 613 + i * 1013) % 7000}, created=time.time() - 3600 + t * 4 + i)
        with self.lock:
            self.db.execute("INSERT INTO bank_info(key, value) VALUES('v2', '1')")

    def _add_narrow(self):
        """Once: starter posts for the narrow topics. Deleted posts stay deleted after a restart."""
        with self.lock:
            if self.db.execute("SELECT 1 FROM bank_info WHERE key='v3'").fetchone():
                return
        start = time.time() - 100
        for t, (topic, values) in enumerate(NARROW.items()):
            for i, caption in enumerate(values[1:]):
                self.save({'handle': FIRST_NAMES[(t * 5 + i) % len(FIRST_NAMES)] + '.' + values[0], 'caption': caption, 'topic': topic,
                           'kind': 'video' if i % 2 else 'photo', 'likes': 90 + (t * 881 + i * 577) % 6000}, created=start + t * 8 + i)
        with self.lock:
            self.db.execute("INSERT INTO bank_info(key, value) VALUES('v3', '1')")

    def list(self):
        with self.lock:
            rows = self.db.execute('SELECT id, created, updated, json FROM posts ORDER BY created DESC').fetchall()
        return [dict(json.loads(raw), id=pid, created=created, updated=updated) for pid, created, updated, raw in rows]

    def get(self, pid):
        with self.lock:
            row = self.db.execute('SELECT json FROM posts WHERE id=?', (pid,)).fetchone()
        return json.loads(row[0]) if row else None

    def save(self, data, created=None):
        """Creates a post, or changes the one named by data['id']. Returns the id."""
        topic = data.get('topic')
        kind = data.get('kind', 'photo')
        collection = data.get('collection', 'everyday')
        if topic not in TOPICS:
            raise Invalid('Please choose a topic.')
        if kind not in KINDS or collection not in COLLECTIONS:
            raise Invalid('Unknown post type.')
        try:
            likes = int(data.get('likes') or 0)
        except (TypeError, ValueError):
            raise Invalid('Likes must be a number.')
        if not 0 <= likes <= 10000000:
            raise Invalid('Likes must be between 0 and 10,000,000.')
        comments = data.get('comments') or []
        if not isinstance(comments, list) or len(comments) > 20:
            raise Invalid('At most 20 comments per post.')
        cleaned = []
        for c in comments:
            if not isinstance(c, dict):
                raise Invalid('Bad comment.')
            text = clean_text(c.get('text'), 200)
            if text:
                cleaned.append({'handle': clean_handle(c.get('handle')), 'text': text})
        image = str(data.get('image') or '')
        if image and not (ID_RE.match(image) and (self.media / (image + '.jpg')).is_file()):
            raise Invalid('The picture was not found. Please add it again.')
        video = str(data.get('video') or '')
        if video and not self.video_path(video):
            raise Invalid('The video was not found. Please add it again.')
        if video:
            kind = 'video'
        link = clean_link(data.get('link'))
        link_text = clean_text(data.get('link_text'), 40) if link else ''
        tricks = data.get('tricks') or []
        if not isinstance(tricks, list) or len(tricks) > 6:
            raise Invalid('At most 6 tricks per post.')
        tricks = [t for t in (clean_text(x, 60) for x in tricks) if t]
        post = {'tricks': tricks, 'handle': clean_handle(data.get('handle')), 'caption': clean_text(data.get('caption'), 500),
                'headline': clean_text(data.get('headline'), 120), 'topic': topic, 'kind': kind, 'collection': collection,
                'likes': likes, 'comments': cleaned, 'image': image, 'video': video, 'ai_made': bool(data.get('ai_made')),
                'link': link, 'link_text': link_text,
                'written_by': clean_text(data.get('written_by'), 60)}
        if not post['caption'] and not image and not video and not post['headline']:
            raise Invalid('Add a caption, a picture or a headline.')
        pid = str(data.get('id') or '')
        now = time.time()
        old = self.get(pid) if pid else None
        if pid and old is None:
            raise Invalid('This post no longer exists.')
        pid = pid or secrets.token_hex(8)
        raw = json.dumps(post, separators=(',', ':'))
        with self.lock:
            if old is None:
                self.db.execute('INSERT INTO posts(id, created, updated, json) VALUES(?,?,?,?)', (pid, created or now, now, raw))
            else:
                self.db.execute('UPDATE posts SET updated=?, json=? WHERE id=?', (now, raw, pid))
        if old and old.get('image') and old['image'] != image:
            self._drop_image(old['image'])
        if old and old.get('video') and old['video'] != video:
            self._drop_video(old['video'])
        return pid

    def delete(self, pid):
        old = self.get(str(pid))
        if old is None:
            raise Invalid('This post no longer exists.')
        with self.lock:
            self.db.execute('DELETE FROM posts WHERE id=?', (str(pid),))
        if old.get('image'):
            self._drop_image(old['image'])
        if old.get('video'):
            self._drop_video(old['video'])

    def add_image(self, data_url):
        """Takes a JPEG as a data: address. The page re-draws every picture first, which removes camera details."""
        prefix = 'data:image/jpeg;base64,'
        if not isinstance(data_url, str) or not data_url.startswith(prefix):
            raise Invalid('Only JPEG pictures can be stored.')
        try:
            raw = base64.b64decode(data_url[len(prefix):], validate=True)
        except Exception:
            raise Invalid('The picture could not be read.')
        if not raw.startswith(b'\xff\xd8\xff') or len(raw) > MAX_IMAGE_BYTES:
            raise Invalid('The picture is not a JPEG or is too large.')
        image = secrets.token_hex(8)
        path = self.media / (image + '.jpg')
        path.write_bytes(raw)
        os.chmod(path, 0o600)
        return image

    def image_bytes(self, image):
        path = self.media / (image + '.jpg')
        return path.read_bytes() if ID_RE.match(image) and path.is_file() else None

    def _drop_image(self, image):
        if any(p.get('image') == image for p in self.list()):
            return
        try:
            (self.media / (image + '.jpg')).unlink()
        except FileNotFoundError:
            pass

    def add_video(self, raw):
        """Takes an MP4 file. Its name comes from its content, so the same file is stored only once."""
        if len(raw) > MAX_VIDEO_BYTES:
            raise Invalid('The video is too large. The limit is 40 MB.')
        if raw[4:8] != b'ftyp':
            raise Invalid('Only MP4 videos can be stored.')
        video = hashlib.sha256(raw).hexdigest()[:16]
        path = self.media / (video + '.mp4')
        path.write_bytes(raw)
        os.chmod(path, 0o600)
        return video

    def video_path(self, video):
        path = self.media / (video + '.mp4')
        return path if ID_RE.match(video) and path.is_file() else None

    def _drop_video(self, video):
        if any(p.get('video') == video for p in self.list()):
            return
        try:
            (self.media / (video + '.mp4')).unlink()
        except FileNotFoundError:
            pass
