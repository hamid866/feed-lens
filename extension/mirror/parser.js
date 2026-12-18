/* Reads an Instagram "Download your information" export (JSON) in the browser.
   Nothing is uploaded. Only times, counts, topic names and (locally) account handles are read; text of
   comments or messages is never touched.

   The export has no post content, only records such as {Author, Time}. Key names differ in case between
   files and versions ("Author", "author"), so every lookup ignores case.
   NOTE: file and field names follow the documented export layout and must be checked against a real export. */
(function () {
  var CATEGORIES = [
    { id: 'posts_viewed',   label: 'Posts you viewed',                   match: /posts?_(viewed|seen)/i },
    { id: 'videos_watched', label: 'Videos you watched',                 match: /videos?_watched/i },
    { id: 'liked_posts',    label: 'Posts you liked',                    match: /liked_posts|^likes?\b/i },
    { id: 'saved_posts',    label: 'Posts you saved',                    match: /saved_posts|^saved\b/i },
    { id: 'post_comments',  label: 'Comments you wrote (times only)',    match: /post_comments|^comments\b/i },
    { id: 'topics',         label: 'Topics Instagram links to you',      match: /recommended_topics|your_topics|^topics\b/i }
  ];

  function pick(map, keys) {
    if (!map) return undefined;
    var lower = {};
    Object.keys(map).forEach(function (k) { lower[k.toLowerCase()] = map[k]; });
    for (var i = 0; i < keys.length; i++) if (lower[keys[i]] !== undefined) return lower[keys[i]];
    return undefined;
  }

  // Instagram writes UTF-8 text as if it were Latin-1; this repairs names such as "JosÃ©".
  function fixText(s) {
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }

  function collect(node, out) {
    if (Array.isArray(node)) { node.forEach(function (n) { collect(n, out); }); return; }
    if (!node || typeof node !== 'object') return;
    if (node.string_map_data) {
      var m = node.string_map_data;
      var time = pick(m, ['time', 'timestamp', 'date']);
      var author = pick(m, ['author', 'account', 'username']);
      var name = pick(m, ['name', 'topic']);
      out.push({
        ts: time && time.timestamp ? time.timestamp : 0,
        author: author && author.value ? fixText(author.value) : '',
        name: name && name.value ? fixText(name.value) : ''
      });
      return;
    }
    if (node.string_list_data) {
      var first = node.string_list_data[0] || {};
      out.push({ ts: first.timestamp || 0, author: node.title ? fixText(node.title) : '', name: '' });
      return;
    }
    Object.keys(node).forEach(function (k) { collect(node[k], out); });
  }

  function categoryOf(fileName) {
    var base = fileName.split('/').pop().replace(/\.json$/i, '');
    for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].match.test(base)) return CATEGORIES[i];
    return null;
  }

  function parse(files) {
    var found = {}, skipped = [], feedLens = null;
    files.forEach(function (f) {
      var json;
      if (/\.json$/i.test(f.name)) { try { json = JSON.parse(f.text); } catch (e) { json = null; } }
      if (json && /^feed-lens-donation\//.test(json.schema || '')) { feedLens = json; return; }    // file from the Feed Lens extension
      var cat = json ? categoryOf(f.name) : null;
      if (!cat) { skipped.push(f.name); return; }
      var items = [];
      collect(json, items);
      found[cat.id] = (found[cat.id] || []).concat(items);
    });

    var categories = [];
    CATEGORIES.forEach(function (c) {
      var items = found[c.id];
      if (!items || !items.length) return;
      var times = items.map(function (i) { return i.ts; }).filter(Boolean);
      categories.push({
        id: c.id, label: c.label, count: items.length,
        from: times.length ? Math.min.apply(null, times) : 0,
        to: times.length ? Math.max.apply(null, times) : 0
      });
    });

    if (feedLens && feedLens.videos_total) {
      categories.push({ id: 'feed_lens', label: 'Videos recorded by Feed Lens', count: feedLens.videos_total,
        from: feedLens.period.from ? Date.parse(feedLens.period.from) / 1000 : 0, to: feedLens.period.to ? Date.parse(feedLens.period.to) / 1000 : 0 });
    }
    var hours = new Array(24).fill(0), authors = {};
    ['posts_viewed', 'videos_watched'].forEach(function (id) {
      (found[id] || []).forEach(function (i) {
        if (i.ts) hours[new Date(i.ts * 1000).getHours()]++;
        if (i.author) authors[i.author] = (authors[i.author] || 0) + 1;
      });
    });
    var topAccounts = Object.keys(authors).map(function (a) { return { account: a, views: authors[a] }; })
      .sort(function (a, b) { return b.views - a.views; }).slice(0, 10);

    if (feedLens && !hours.some(Boolean) && feedLens.activity_by_hour) hours = feedLens.activity_by_hour.slice();
    var topics = (found.topics || []).map(function (i) { return i.name; }).filter(Boolean);
    var all = categories.reduce(function (s, c) { return s.concat(c.from ? [c.from] : [], c.to ? [c.to] : []); }, []);
    var viewed = (found.posts_viewed || []).length, watched = (found.videos_watched || []).length;
    return {
      categories: categories, topics: topics, hours: hours, topAccounts: topAccounts, skipped: skipped,
      from: all.length ? Math.min.apply(null, all) : 0, to: all.length ? Math.max.apply(null, all) : 0,
      videoShare: viewed + watched ? watched / (viewed + watched) : 0.5,
      feedLens: feedLens
    };
  }

  function day(ts) { return ts ? new Date(ts * 1000).toISOString().slice(0, 10) : null; }

  // Which files the donation really comes from.
  function sources(profile) {
    var out = [];
    if (profile.categories.some(function (c) { return c.id !== 'feed_lens' && c.id !== 'topics'; })) out.push('instagram_export');
    if (profile.feedLens) out.push('feed_lens');
    return out;
  }

  // The exact object that would be donated. Keys are lower-case snake_case on purpose.
  function payload(profile, choice) {
    var out = {
      schema: 'mirror-donation/1',
      sources: sources(profile),
      period: { from: day(profile.from), to: day(profile.to) },
      counts: {},
      activity_by_hour: profile.hours,
      topics: choice.topics
    };
    profile.categories.forEach(function (c) {
      if (c.id !== 'topics' && c.id !== 'feed_lens' && choice.categories[c.id]) out.counts[c.id] = c.count;
    });
    if (profile.feedLens && choice.categories.feed_lens) {
      var fl = profile.feedLens;
      out.feed_lens = { data_origin: fl.data_origin, label_source: fl.label_source, videos_total: fl.videos_total, ai_share: fl.ai_share, behaviour: fl.behaviour };
    }
    if (choice.accounts) out.top_accounts = profile.topAccounts;
    return out;
  }

  window.MirrorParser = { parse: parse, payload: payload, CATEGORIES: CATEGORIES };
})();
