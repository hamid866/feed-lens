/* Builds the pretend feed. Everything here is invented: accounts, captions and pictures.
   The feed copies the donor's topic mix and video share, not their real posts.
   The "influence" posts belong to a FICTIONAL campaign (country: Valdria) used to show common manipulation tricks. */
(function () {
  var TOPICS = [
    { id: 'fitness',  label: 'Fitness',  hue: 150, words: /fit|gym|workout|health|run|sport/i },
    { id: 'food',     label: 'Food',     hue: 28,  words: /food|cook|recipe|baking|restaurant/i },
    { id: 'travel',   label: 'Travel',   hue: 205, words: /travel|trip|hiking|adventure|outdoor/i },
    { id: 'music',    label: 'Music',    hue: 285, words: /music|concert|band|song|dj/i },
    { id: 'football', label: 'Football', hue: 120, words: /football|soccer|goal|league/i },
    { id: 'gaming',   label: 'Gaming',   hue: 255, words: /gam|esport|console|pc/i },
    { id: 'memes',    label: 'Memes',    hue: 48,  words: /meme|humou?r|comedy|funny/i },
    { id: 'tech',     label: 'Tech',     hue: 190, words: /tech|ai\b|software|gadget|coding|science/i },
    { id: 'fashion',  label: 'Fashion',  hue: 330, words: /fashion|style|beauty|outfit/i },
    { id: 'art',      label: 'Art',      hue: 10,  words: /art|design|draw|photo|creative/i },
    { id: 'pets',     label: 'Pets',     hue: 70,  words: /pet|dog|cat|animal/i },
    { id: 'news',     label: 'News',     hue: 220, words: /news|politic|current|world/i },
    { id: 'dating',   label: 'Dating',   hue: 345, words: /dating|relationship|romance/i },
    { id: 'knitting', label: 'Knitting', hue: 170, words: /knit|crochet|yarn/i },
    { id: 'cooking',  label: 'Cooking',  hue: 18,  words: /cast.?iron|cookware|skillet|cooking/i },
    { id: 'kittens',  label: 'Kittens',  hue: 40,  words: /kitten/i },
    { id: 'makeup',   label: 'Makeup',   hue: 315, words: /make.?up|cosmetic|skincare/i }
  ];

  var CONTENT = {
    fitness:  { nouns: ['moves', 'strong', 'reps'],   lines: ['Morning session done. Small steps add up.', 'Leg day, no excuses.', 'Five-minute mobility routine you can do at your desk.'] },
    food:     { nouns: ['kitchen', 'bites', 'plates'], lines: ['Three ingredients, ten minutes, zero stress.', 'Street food tour: the best dumplings in town.', 'Sunday batch cooking, the lazy way.'] },
    travel:   { nouns: ['wander', 'trails', 'atlas'],  lines: ['Sunrise at the ridge. Worth the 4 a.m. alarm.', 'Hidden beach, no crowds.', 'Budget trip: a week for under 400 euros.'] },
    music:    { nouns: ['beats', 'waves', 'fm'],       lines: ['New loop I made last night.', 'Live set from the basement show.', 'Playlist for rainy evenings.'] },
    football: { nouns: ['goal', 'kickoff', 'pitch'],   lines: ['What a finish from outside the box!', 'Tactics breakdown: why the press worked.', 'Match day atmosphere, unreal.'] },
    gaming:   { nouns: ['pixel', 'respawn', 'lobby'],  lines: ['Clutch round, still shaking.', 'Hidden level most players never find.', 'Setup tour: under 300 euros.'] },
    memes:    { nouns: ['dept', 'loop', 'daily'],      lines: ['Me pretending to understand the group project.', 'Monday energy, explained.', 'When the wifi comes back and so does hope.'] },
    tech:     { nouns: ['bits', 'lab', 'stack'],       lines: ['I let an AI plan my week. Here is what happened.', 'Five small scripts that save me an hour a day.', 'How this tiny gadget works inside.'] },
    fashion:  { nouns: ['by', 'fits', 'thread'],       lines: ['Thrifted jacket, new life.', 'Three outfits, one pair of shoes.', 'Autumn palette check.'] },
    art:      { nouns: ['club', 'ink', 'studio'],      lines: ['Time-lapse of today\'s sketch.', 'Colour study in gouache.', 'Poster idea, thoughts?'] },
    pets:     { nouns: ['paws', 'tails', 'co'],        lines: ['He learned a new trick today.', 'Zoomies at 6 a.m. again.', 'Rescue update: she found a home!'] },
    news:     { nouns: ['brief', 'wire', 'daily'],     lines: ['Today in 60 seconds: what happened and why it matters.', 'Explainer: how the new budget works.', 'Fact-check: what the chart really shows.'] },
    dating:   { nouns: ['dates', 'hearts', 'notes'],  lines: ['First date was a walk and two coffees.', 'Best low-budget date idea?', 'Green flag: they ask a second question.'] },
    knitting: { nouns: ['stitches', 'yarn', 'purl'],  lines: ['My first sock!', 'Blanket progress: month four.', 'Which blue for the scarf?'] },
    cooking:  { nouns: ['castiron', 'skillet', 'pan'], lines: ['Eggs slide right off the pan now.', 'Rescued a rusty skillet.', 'One pan, stove to oven, done.'] },
    kittens:  { nouns: ['whiskers', 'mews', 'tiny'],  lines: ['She fell asleep inside my shoe.', 'He has discovered the curtains.', 'Two kittens, one sunbeam.'] },
    makeup:   { nouns: ['glow', 'blush', 'looks'],    lines: ['Five-minute face for early lectures.', 'Which lip colour, one or two?', 'Sunscreen first. Always.'] }
  };

  var FIRST = ['lena', 'marco', 'jo', 'kai', 'ana', 'ravi', 'mia', 'omar', 'zoe', 'tim', 'nora', 'luis'];

  // Fictional campaign. Handles look like ordinary people on purpose: that is the trick being shown.
  var CAMPAIGN = [
    { kind: 'card',  handle: 'valdria_mum_8841',  card: 'Our power bills are 40% higher. Who gains from the wind-farm law?',        caption: 'Just asking what nobody else will. #WindLawFacts',        tricks: ['Loaded question', 'Emotional framing'] },
    { kind: 'video', handle: 'real.valdria.dad',  card: 'My bill doubled after the wind law',                                        caption: 'Normal dad, normal job. Look at my bill. #WindLawFacts',  tricks: ['Fake grassroots account', 'Personal story'] },
    { kind: 'card',  handle: 'truth4valdria_227', card: 'WIND-FARM LAW = HIGHER BILLS. SHARE BEFORE THEY DELETE THIS.',              caption: 'Please repost. #WindLawFacts',                            tricks: ['False urgency', 'Repetition'] },
    { kind: 'photo', handle: 'valdria_mum_8841',  card: 'My new energy bill. Thanks, wind-farm law.',                                caption: 'Third month in a row. #WindLawFacts',                     tricks: ['Cherry-picked evidence', 'Coordinated accounts'] },
    { kind: 'video', handle: 'the_valdria_voice', card: 'Experts they do not want you to hear',                                      caption: 'The full story is being hidden. #WindLawFacts',           tricks: ['Appeal to hidden truth', 'Fake authority'] },
    { kind: 'card',  handle: 'patriot.valdria_61', card: '9 out of 10 Valdrians are angry about the wind-farm law (poll)',            caption: 'Everyone knows it. #WindLawFacts',                        tricks: ['Fake statistic', 'Bandwagon'] },
    { kind: 'photo', handle: 'memes4valdria',     card: 'The wind-farm law, explained with a cat',                                   caption: 'Laugh now, pay later. #WindLawFacts',                     tricks: ['Humour as cover', 'Repetition'] },
    { kind: 'card',  handle: 'real.valdria.dad',  card: 'The wind-farm law is why bills rose. Fact.',                                caption: 'No more debate. #WindLawFacts',                           tricks: ['Certainty without evidence', 'Repetition'] }
  ];
  var CAMPAIGN_SLOTS = [2, 6, 10, 14, 19, 23, 28, 33];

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
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function topicById(id) { return TOPICS.filter(function (t) { return t.id === id; })[0]; }

  // Maps the topic names found in the export onto our list.
  function mapTopics(names) {
    var ids = [];
    names.forEach(function (n) {
      TOPICS.forEach(function (t) { if (t.words.test(n) && ids.indexOf(t.id) < 0) ids.push(t.id); });
    });
    return ids;
  }

  function buildFeed(topicIds, videoShare, group, length, aiShare) {
    length = length || 36;
    var ids = topicIds.length ? topicIds : ['memes', 'food', 'music'];
    var r = rng(hash(ids.join(',') + Math.round(videoShare * 100)));
    var rAi = rng(hash('ai' + ids.join(',')));   // separate stream, so adding it does not change the feed
    var posts = [];
    for (var i = 0; i < length; i++) {
      var id = ids[Math.floor(Math.pow(r(), 1.5) * ids.length)];          // earlier topics weigh more
      var c = CONTENT[id], topic = topicById(id);
      var video = r() < Math.min(0.7, Math.max(0.2, videoShare));
      posts.push({
        id: 'p' + i, topic: id, kind: video ? 'video' : 'photo', influence: null, ai: video && rAi() < (aiShare || 0),
        handle: FIRST[Math.floor(r() * FIRST.length)] + '.' + c.nouns[Math.floor(r() * c.nouns.length)],
        caption: c.lines[Math.floor(r() * c.lines.length)],
        likes: Math.floor(120 + r() * 9000), comments: Math.floor(3 + r() * 180),
        seconds: video ? Math.floor(8 + r() * 40) : 0, hue: topic.hue, seed: Math.floor(r() * 1e9), hoursAgo: Math.floor(1 + r() * 22)
      });
    }
    if (group === 'influence') {
      CAMPAIGN_SLOTS.forEach(function (slot, k) {
        var t = CAMPAIGN[k], base = posts[slot];
        posts[slot] = {
          id: base.id, topic: 'news', kind: t.kind, influence: { tricks: t.tricks, card: t.card },
          handle: t.handle, caption: t.caption,
          likes: 4000 + Math.floor(r() * 12000), comments: 300 + Math.floor(r() * 900),   // inflated engagement
          seconds: t.kind === 'video' ? 15 + Math.floor(r() * 20) : 0, hue: 8, seed: Math.floor(r() * 1e9), hoursAgo: 1 + Math.floor(r() * 5)
        };
      });
    }
    return posts;
  }

  function wrapText(text, max) {
    var words = text.split(' '), lines = [], line = '';
    words.forEach(function (w) {
      if ((line + ' ' + w).trim().length > max) { lines.push(line); line = w; } else { line = (line + ' ' + w).trim(); }
    });
    if (line) lines.push(line);
    return lines;
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // Draws the "picture" for a post: abstract art for normal posts, a text card for campaign posts.
  function art(post) {
    var r = rng(post.seed), h = post.hue, label = esc(topicById(post.topic).label);
    if (post.influence) {
      var lines = wrapText(post.influence.card, 20).slice(0, 5);
      var text = lines.map(function (l, i) { return '<text x="32" y="' + (150 + i * 40) + '" font-size="29" font-weight="800" fill="#fff">' + esc(l) + '</text>'; }).join('');
      return '<svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="400" height="400" fill="hsl(' + h + ' 55% 22%)"/>' +
        '<rect width="400" height="14" fill="hsl(' + h + ' 85% 55%)"/>' + text +
        '<text x="32" y="372" font-size="15" fill="hsl(' + h + ' 70% 80%)">@' + esc(post.handle) + '</text></svg>';
    }
    var shapes = '';
    for (var i = 0; i < 4; i++) {
      var x = Math.floor(r() * 400), y = Math.floor(r() * 400), s = 70 + Math.floor(r() * 170), a = 0.25 + r() * 0.4, hh = (h + Math.floor(r() * 50) - 25 + 360) % 360;
      shapes += i % 2 ? '<circle cx="' + x + '" cy="' + y + '" r="' + (s / 2) + '" fill="hsl(' + hh + ' 80% 70%)" opacity="' + a.toFixed(2) + '"/>'
                      : '<rect x="' + x + '" y="' + y + '" width="' + s + '" height="' + s + '" rx="' + Math.floor(s / 4) + '" fill="hsl(' + hh + ' 75% 60%)" opacity="' + a.toFixed(2) + '" transform="rotate(' + Math.floor(r() * 60) + ' ' + x + ' ' + y + ')"/>';
    }
    return '<svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="g' + post.id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(' + h + ' 70% 38%)"/><stop offset="1" stop-color="hsl(' + ((h + 40) % 360) + ' 70% 24%)"/></linearGradient></defs>' +
      '<rect width="400" height="400" fill="url(#g' + post.id + ')"/>' + shapes +
      '<text x="26" y="372" font-size="38" font-weight="800" fill="#fff" opacity="0.88">' + label + '</text></svg>';
  }

  window.MirrorFeed = { TOPICS: TOPICS, mapTopics: mapTopics, buildFeed: buildFeed, art: art, topicById: topicById, esc: esc, CAMPAIGN_COUNT: CAMPAIGN.length };
})();
