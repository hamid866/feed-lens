/* Makes a pretend Instagram export so the demo works without anyone's real data.
   Same shape as the real files (string_map_data with Author / Time), invented accounts. */
(function () {
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  var ACCOUNTS = ['lena.moves', 'chef_marco', 'trailnotes', 'beatsbyjo', 'kickoff.daily', 'pixelpilot', 'memedept',
    'the.daily.brief', 'styleby.ana', 'techbits', 'sketch.club', 'paws.and.co', 'run.with.kai', 'streetfood.tour',
    'synthwave.fm', 'goalline', 'dev.diaries', 'wanderlist', 'quickbites', 'laugh.loop'];
  var TOPICS = ['Fitness', 'Food', 'Travel', 'Music', 'Football', 'Gaming', 'Memes'];

  function items(r, n, days, key) {
    var midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    var today = Math.floor(midnight.getTime() / 1000), out = [];
    for (var i = 0; i < n; i++) {
      var pick = r();
      var hour = pick < 0.6 ? 18 + Math.floor(r() * 6) : pick < 0.8 ? 12 + Math.floor(r() * 3) : 7 + Math.floor(r() * 3);   // evenings, lunch, commute
      var t = today - Math.floor(r() * days) * 86400 - 86400 + hour * 3600 + Math.floor(r() * 3000);
      var account = ACCOUNTS[Math.floor(Math.pow(r(), 1.8) * ACCOUNTS.length)];  // a few accounts dominate
      out.push({ string_map_data: { Author: { href: '', value: account }, Time: { href: '', timestamp: t } } });
    }
    var wrap = {}; wrap[key] = out; return wrap;
  }

  window.makeSampleExport = function () {
    var r = rng(2026);
    var topics = TOPICS.map(function (t) { return { string_map_data: { Name: { value: t } } }; });
    var likes = items(r, 90, 60, 'likes_media_likes').likes_media_likes.map(function (i) {
      return { title: i.string_map_data.Author.value, string_list_data: [{ value: 'like', timestamp: i.string_map_data.Time.timestamp }] };
    });
    var pack = [
      ['ads_information/ads_and_topics/posts_viewed.json', items(r, 420, 60, 'impressions_history_posts_seen')],
      ['ads_information/ads_and_topics/videos_watched.json', items(r, 260, 60, 'impressions_history_videos_watched')],
      ['your_instagram_activity/likes/liked_posts.json', { likes_media_likes: likes }],
      ['your_instagram_activity/saved/saved_posts.json', items(r, 20, 60, 'saved_saved_media')],
      ['your_instagram_activity/comments/post_comments.json', items(r, 14, 60, 'comments_media_comments')],
      ['ads_information/ads_and_topics/recommended_topics.json', { topics_your_topics: topics }],
      ['personal_information/profile.json', { profile: 'not needed' }]
    ];
    return pack.map(function (p) { return { name: p[0], text: JSON.stringify(p[1]) }; });
  };
})();
