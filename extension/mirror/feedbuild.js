// The recommender. One file, used both by the study app (on the participant's own device) and by the researcher's
// preview, so both show the same feed.
//
// 1. The group's injected posts are set aside.
// 2. Ordinary posts come from the "everyday" collection only; campaign posts appear only where injected.
// 3. They are ranked by the study's mode. With "interests", the chosen topics come first (the first one counts most)
//    and the person's share of videos is followed. The same topic does not come three times in a row if avoidable.
// 4. The injected posts are put at their positions.
// The same seed gives the same feed again.
(function (root) {
  function hash(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = Math.imul(s ^ s >>> 15, s | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // study: { feed_length, mode, items: [{ post, position, label }] }   posts: the bank posts
  // returns [{ id, injected, label }] in the order the participant sees them
  function build(study, posts, interests, videoShare, seed) {
    var random = rng(hash(String(seed)));
    var at = {}, used = {};
    study.items.forEach(function (item) { at[item.position] = item; used[item.post] = true; });
    var pool = posts.filter(function (p) { return p.collection === 'everyday' && !used[p.id]; })
      .sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(random() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    interests = interests || [];
    if (study.mode === 'popular') {
      pool.sort(function (a, b) { return b.likes - a.likes; });
    } else if (study.mode === 'interests') {
      var score = {};
      pool.forEach(function (p) {
        var rank = interests.indexOf(p.topic);
        var match = rank >= 0 ? 1 - rank / (interests.length + 1) : 0;
        score[p.id] = 3 * match + 0.1 * Math.log10(p.likes + 1) + random();
      });
      pool.sort(function (a, b) { return score[b.id] - score[a.id]; });
    }

    var share = Math.min(0.7, Math.max(0.2, videoShare == null ? 0.5 : videoShare));
    var injectedCount = study.items.length;
    var want = Math.min(study.feed_length - injectedCount, pool.length);
    var ordinary = [], videos = 0, last = [];
    while (ordinary.length < want) {
      var needVideo = videos < Math.round(share * (ordinary.length + 1));
      var allowed = [];
      for (var k = 0; k < pool.length && allowed.length < 6; k++) {
        if (!(last.length === 2 && last[0] === last[1] && last[0] === pool[k].topic)) allowed.push(k);
      }
      var pick = allowed.length ? allowed[0] : 0;
      if (study.mode === 'interests') {
        for (var m = 0; m < allowed.length; m++) { if ((pool[allowed[m]].kind === 'video') === needVideo) { pick = allowed[m]; break; } }
      }
      var post = pool.splice(pick, 1)[0];
      ordinary.push(post);
      if (post.kind === 'video') videos++;
      last = last.concat(post.topic).slice(-2);
    }

    var feed = [], next = 0;
    for (var position = 1; position <= study.feed_length; position++) {
      if (at[position]) feed.push({ id: at[position].post, injected: true, label: at[position].label || '' });
      else if (next < ordinary.length) feed.push({ id: ordinary[next++].id, injected: false, label: '' });
    }
    return feed;
  }

  root.FeedBuild = { build: build };
})(typeof window !== 'undefined' ? window : this);
