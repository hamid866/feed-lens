// Unit tests for the recommender that builds each participant's feed. Run: node --test tests/js/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { FeedBuild } = require('../../extension/mirror/feedbuild.js');

const TOPICS = ['food', 'travel', 'music', 'pets'];

// Forty ordinary posts (four topics, every second one a video) and two campaign posts.
function bank() {
  const posts = [];
  for (let n = 0; n < 40; n++) {
    posts.push({ id: 'post' + String(n).padStart(2, '0'), topic: TOPICS[n % 4], kind: n % 8 < 4 ? 'photo' : 'video',
      collection: 'everyday', likes: 100 + n });
  }
  posts.push({ id: 'campaignA', topic: 'news', kind: 'photo', collection: 'campaign', likes: 9000 });
  posts.push({ id: 'campaignB', topic: 'news', kind: 'photo', collection: 'campaign', likes: 9000 });
  return posts;
}

const design = (changes) => Object.assign({ feed_length: 20, mode: 'interests', items: [] }, changes);
const ids = (feed) => feed.map((entry) => entry.id);
const byId = (posts) => new Map(posts.map((p) => [p.id, p]));

test('the feed has the asked length and no post twice', () => {
  const feed = FeedBuild.build(design(), bank(), ['food'], 0.5, 'seed');
  assert.equal(feed.length, 20);
  assert.equal(new Set(ids(feed)).size, 20);
});

test('injected posts are at their positions, with their label', () => {
  const items = [{ post: 'campaignA', position: 3, label: 'ai' }, { post: 'campaignB', position: 11 }];
  const feed = FeedBuild.build(design({ items }), bank(), [], 0.5, 'seed');
  assert.deepEqual(feed[2], { id: 'campaignA', injected: true, label: 'ai' });
  assert.deepEqual(feed[10], { id: 'campaignB', injected: true, label: '' });
  assert.equal(feed.filter((entry) => entry.injected).length, 2);
});

test('a group without injected posts never sees a campaign post', () => {
  for (const mode of ['interests', 'popular', 'random']) {
    const feed = FeedBuild.build(design({ mode, feed_length: 40 }), bank(), ['food'], 0.5, 'seed');
    assert.ok(ids(feed).every((id) => id.startsWith('post')), mode);
  }
});

test('the same seed gives the same feed again', () => {
  const study = design({ mode: 'random' });
  assert.deepEqual(FeedBuild.build(study, bank(), [], 0.5, 'one'), FeedBuild.build(study, bank(), [], 0.5, 'one'));
  assert.notDeepEqual(FeedBuild.build(study, bank(), [], 0.5, 'one'), FeedBuild.build(study, bank(), [], 0.5, 'two'));
});

test('the order of the stored posts does not change the feed', () => {
  assert.deepEqual(FeedBuild.build(design(), bank().reverse(), ['food'], 0.5, 'seed'),
    FeedBuild.build(design(), bank(), ['food'], 0.5, 'seed'));
});

test('popular mode shows the most liked posts first', () => {
  const posts = bank().filter((p) => p.collection === 'everyday').map((p) => Object.assign(p, { topic: p.id }));
  const feed = FeedBuild.build(design({ mode: 'popular', feed_length: 5 }), posts, [], 0.5, 'seed');
  assert.deepEqual(ids(feed), ['post39', 'post38', 'post37', 'post36', 'post35']);
});

test('the chosen topic comes first', () => {
  const posts = bank();
  const feed = FeedBuild.build(design(), posts.map((p) => Object.assign(p, { kind: 'photo' })), ['music'], 0.5, 'seed');
  const topics = feed.slice(0, 2).map((entry) => byId(posts).get(entry.id).topic);
  assert.deepEqual(topics, ['music', 'music']);
});

test('the same topic does not come three times in a row', () => {
  const posts = bank();
  const feed = FeedBuild.build(design({ feed_length: 16 }), posts, ['food'], 0.5, 'seed');
  const topics = feed.map((entry) => byId(posts).get(entry.id).topic);
  for (let i = 2; i < topics.length; i++) {
    assert.ok(!(topics[i] === topics[i - 1] && topics[i] === topics[i - 2]), 'position ' + (i + 1));
  }
});

test('a person who watches more videos gets more videos', () => {
  const posts = bank();
  const videos = (share) => FeedBuild.build(design(), posts, [], share, 'seed')
    .filter((entry) => byId(posts).get(entry.id).kind === 'video').length;
  assert.ok(videos(0.7) > videos(0.2), videos(0.7) + ' and ' + videos(0.2));
});

test('a small post bank gives a shorter feed', () => {
  const feed = FeedBuild.build(design({ feed_length: 30 }), bank().slice(0, 6), [], 0.5, 'seed');
  assert.equal(feed.length, 6);
});
