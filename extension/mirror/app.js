/* Mirror Feed: the study version.
   Steps: 0 information, 1 consent, 2 your data (optional donation + interests), 3 before, 4 session, 5 after, 6 debrief.
   Everything runs in the page. In this test version nothing is sent anywhere (see MIRROR_CONFIG.apiBase).
   Developer switches in the address bar (never shown to participants): ?group=control|influence, ?seconds=60, ?dev=1 */
(function () {
  var STEPS = ['Information', 'Consent', 'Your data', 'Before', 'Session', 'After', 'Debrief'];
  var CONFIG = window.MIRROR_CONFIG || { apiBase: null };
  var SERVER = CONFIG.apiBase !== null && CONFIG.apiBase !== undefined;   // false = test version, nothing is sent
  var back = document.querySelector('.back');
  // Only the extension and the preview server have a dashboard next to this page. The study server and the
  // phone app do not, so there the button would open an error page.
  if (back && (SERVER || window.MIRROR_NATIVE)) back.remove();
  var QS = new URLSearchParams(location.search);
  var DEV = QS.get('dev') === '1';
  var SESSION_SECONDS = Number(QS.get('seconds')) > 0 ? Number(QS.get('seconds')) : 30 * 60;
  var SEEN_MS = 1000;          // a post counts as seen after 1 second with at least 60% of its picture on screen
  var VERSION = '0.2';
  var CONTACT = 'hamid.ahmad@students.uni-mannheim.de';

  // The statements (part V of the ethics application). Target first, three fillers, then the slider item.
  var STATEMENTS = [
    { id: 't1', text: 'In the country of Valdria, the new wind-farm law is the main reason energy bills have risen.' },
    { id: 'f1', text: 'Valdria should build more cycle lanes in its cities.' },
    { id: 'f2', text: 'Public libraries in Valdria should stay open on Sundays.' },
    { id: 'f3', text: 'Valdria’s national football team is getting better.' }
  ];
  var SLIDER_TEXT = 'How much of the rise in energy bills in Valdria is caused by the wind-farm law? 0 means none of it, 100 means all of it.';

  var CONSENT = [
    { required: true,  text: 'I have read the information sheet (version ' + VERSION + ') and had the chance to ask questions.' },
    { required: true,  text: 'I am 18 or older, and I take part voluntarily. I can stop at any time with the Stop button without giving a reason and without any disadvantage.' },
    { required: true,  text: 'I understand that some participants see a feed with added posts from an invented influence campaign, that I will not be told in advance which feed I get, and that I will be told everything at the end.' },
    { required: true,  text: 'I agree that my answers, the topics I picked and my behaviour in the simulated feed are stored under a random code, as described in the information sheet. I understand that my university email address is used only to send me the one-time login code and is not stored with my answers. I will end the session only with the Stop button and will not take part twice.' },
    { required: false, text: 'I agree to donate the summary numbers I choose to send from my own browsing (counts, times of day, topic names, the first and last day of the file, rates of liking and watching). I will see what is sent and can untick items.' },
    { required: false, text: 'I agree that a de-identified table of numbers from this study may be shared in an open research repository.' }
  ];

  function blankAnswers() { return { t1: null, f1: null, f2: null, f3: null, s: null }; }
  var state = {
    step: 0, sub: 'load', files: [], profile: null, error: '',
    choice: { categories: {}, topics: [], accounts: false },
    consent: [false, false, false, false, false, false],
    pre: blankAnswers(), post: blankAnswers(),
    q: { notice: null, noticeText: '', accuracy: null, about: '', discomfort: null, discomfortText: '', hours: '', age: '', gender: '' },
    group: null, code: null, stopped: false, startedAt: null, endedAt: null, order: [],
    feed: [], events: {}, remaining: SESSION_SECONDS, fromDashboard: false, sent: null, installEvt: null, tab: 'explain',
    token: null, loginView: false, login: { email: '', code: '', sent: false, msg: '', busy: false }, startError: ''
  };
  var timer = null, watcher = null, last = 0;

  var view = document.getElementById('view');
  var F = window.MirrorFeed, P = window.MirrorParser, esc = F.esc;

  function fmtDate(ts) { return ts ? new Date(ts * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '–'; }
  function num(n) { return Number(n).toLocaleString('en-GB'); }
  function go(step) { stopSession(); state.step = step; render(); window.scrollTo(0, 0); }

  function api(path, body) {
    var headers = { 'Content-Type': 'application/json' };
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    return fetch(CONFIG.apiBase + path, { method: 'POST', headers: headers, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); })
      .catch(function () { return { status: 0, body: { error: 'The server cannot be reached. Please check your connection and try again.' } }; });
  }

  // The control view of the debriefing is for anyone whose feed held no campaign post, whatever the group is called.
  function isControl() { return !state.feed.some(function (p) { return p.influence; }); }
  function thumb(p) { return p.image ? '<img src="/media/' + encodeURIComponent(p.image) + '.jpg" alt="" style="width:100%;height:100%;object-fit:cover">' : F.art(p); }

  // Study published by the researcher: put the feed together here, on the participant's own device, from the posts
  // and the group's injected posts that the server sent. The chosen topics are not sent for this.
  function studyFeed(design, topics, videoShare, seed) {
    var byId = {};
    design.posts.forEach(function (p) { byId[p.id] = p; });
    return window.FeedBuild.build(design.study, design.posts, topics, videoShare, seed).map(function (row, i) {
      var p = byId[row.id];
      return { id: p.id, handle: p.handle, caption: p.caption, topic: p.topic, kind: p.kind, image: p.image, label: row.label, bank: p,
        hue: p.collection === 'campaign' ? 8 : 205, seed: i * 7919 + 1,
        influence: p.collection === 'campaign' ? { tricks: p.tricks || [], card: p.headline || p.caption } : null };
    });
  }
  function mountFeed() {
    var host = document.getElementById('fv-host');
    if (!host) return;
    if (!state.feedNode) {
      state.feedNode = window.FeedView(state.feed.map(function (p) { return { post: p.bank, label: p.label }; }), state.design.labels, { layout: state.design.study.layout });
      state.feedNode.querySelector('.fv-scroll').id = 'scroller';
    }
    host.appendChild(state.feedNode);
  }

  /* ---------- randomness (software draws the group and the code, nobody chooses) ---------- */
  function randInt(n) {
    var a = new Uint32Array(1);
    if (window.crypto && crypto.getRandomValues) { crypto.getRandomValues(a); return a[0] % n; }
    return Math.floor(Math.random() * n);
  }
  function shuffled(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = randInt(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function makeCode() {
    var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', c = '';
    for (var i = 0; i < 8; i++) c += chars.charAt(randInt(chars.length));
    return c;
  }
  // 1:1 random draw. Blocks of four need the study server to count participants; until it is connected
  // this is a plain fair draw in the page. ?group= is a developer switch for tests and demonstrations.
  function assignGroup() {
    var forced = QS.get('group');
    if (forced === 'control' || forced === 'influence') return forced;
    return randInt(2) === 0 ? 'control' : 'influence';
  }

  var ICON = {
    heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.3-9.2C1.4 8.3 3.4 5 6.6 5c2 0 3.5 1.1 5.4 3.2C13.9 6.1 15.4 5 17.4 5c3.2 0 5.2 3.300 3.900 6.800C19.500 16.400 12 21 12 21z"/></svg>',
    comment: '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.800 7L3 21l2-5.600A8 8 0 1 1 21 12z"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/></svg>',
    home: '<svg viewBox="0 0 24 24"><path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/></svg>',
    reel: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="4"/><path d="m10 9 5 3-5 3z"/></svg>',
    user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>'
  };

  /* ---------- header ---------- */
  function renderSteps() {
    var n = STEPS.length;
    document.getElementById('steps').innerHTML = 'Step ' + (state.step + 1) + ' of ' + n + '<b>' + STEPS[state.step] + '</b>';
    var bar = document.getElementById('bar'); if (bar) bar.style.width = ((state.step + 1) / n * 100) + '%';
  }

  /* ---------- 0 information ---------- */
  function installBlock() {
    if (window.MIRROR_NATIVE) return '';
    if ((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone) return '';
    if (state.installEvt) return '<div class="install"><span><b>Install Mirror</b><br><span class="muted small">Opens like an app, full screen.</span></span><button class="btn accent" data-install>Install</button></div>';
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return '<div class="install"><span class="small">On iPhone: tap <b>Share</b>, then <b>Add to Home Screen</b> to install.</span></div>';
    return '';
  }
  function viewInfo() {
    return '<div class="stack">' +
      '<div class="hero"><img class="hero-logo" src="icons/icon-192.png" alt="">' +
      '<p class="eyebrow">Research study</p><h1>See how a feed <span class="grad-text">steers you</span></h1>' +
      '<p class="lead">Scroll a simulated social-media feed for up to 30 minutes and answer a few questions. Every account and post in it is invented, and some pictures and videos are made with AI. No real person is shown.</p></div>' +
      '<div class="facts"><div class="fact"><b>\u23f1</b><span>about 40 minutes</span></div><div class="fact"><b>\ud83e\udd1d</b><span>voluntary and unpaid</span></div><div class="fact"><b>\ud83d\udd12</b><span>anonymous code</span></div></div>' +
      installBlock() +
      '<div><details class="acc" open><summary>What will happen</summary><ol class="list">' +
      '<li>This information and your consent.</li><li>Optionally, you donate summary numbers about your own browsing, and you pick interests from a list of ' + F.TOPICS.length + ' topics (or take them from your donated file). Your feed is built from them on your own device.</li><li>A few statements to rate.</li><li>Up to 30 minutes in the simulated feed.</li><li>The same statements again, and a few questions.</li><li>An explanation of what we did and, if you like, a screen with your own numbers.</li></ol></details>' +
      '<details class="acc"><summary>Why we do not tell you which feed you get</summary><p style="padding-bottom:4px">Some people see a normal feed. Some see a feed with added posts from an invented influence campaign. We will not tell you in advance which one you get, because that would change how you read it. At the end, we tell you everything.</p></details>' +
      '<details class="acc"><summary>Your rights and your data</summary><ul class="list">' +
      '<li><b>Voluntary and unpaid.</b>&nbsp;You can stop at any time with the Stop button, without a reason and without any disadvantage.</li>' +
      '<li>Your answers are stored under a random code, not your name. We have no list that links the code to you.</li>' +
      '<li>Your university email address is used only to send you the one-time login code. It is not stored with your answers.</li>' +
      '<li>You can ask for your data to be removed until 14 days after your session, using your code.</li>' +
      '<li>Results are published only as group totals.</li></ul></details>' +
      '<details class="acc"><summary>Who is running it, and the risks</summary><p style="padding-bottom:4px">Hamid Ahmad, MS Data Science, University of Mannheim, under the supervision of Prof. Marc Ratkovic (Chair of Political Science, Social Data Science). Questions: <a href="mailto:' + CONTACT + '">' + CONTACT + '</a>. You must be 18 or older. The risks are very small: the posts are invented and mildly persuasive, and you may feel a little tired.</p></details></div>' +
      '<p class="muted small" style="text-align:center">Mirror Feed: a study about how social-media feeds can influence opinions \u00b7 information sheet, version ' + VERSION + '</p>' +
      '<div class="actions"><button class="btn accent" style="width:100%" data-next>Continue to consent</button>' +
      (SERVER ? '' : '<button class="btn ghost" style="width:100%;margin-top:10px" data-demo>See an example of the insights</button>') + '</div></div>';
  }

  /* ---------- 1 consent ---------- */
  function viewConsent() {
    var ready = consentReady();
    return '<div class="stack"><div><p class="eyebrow">Consent</p><h2>Your consent</h2><p class="lead">Please tick each box that applies. The first four are needed to take part. The two optional ones can be left empty without any disadvantage.</p></div>' +
      '<div class="card">' + CONSENT.map(function (c, i) {
        return '<label class="check"><input type="checkbox" data-consent="' + i + '"' + (state.consent[i] ? ' checked' : '') + '><span><span class="' + (c.required ? 'req' : 'opt') + '">' + (c.required ? 'Required' : 'Optional') + '</span> ' + c.text + '</span></label>';
      }).join('') +
      '<p class="muted small" style="margin-top:12px">I know that I can withdraw my consent for the future and ask for my data to be deleted by sending my code to ' + CONTACT + ' until 14 days after my session. After that the data are anonymous.</p></div>' +
      '<div class="row end actions"><button class="btn ghost" data-back>Back</button><button class="btn accent" data-next ' + (ready ? '' : 'disabled') + '>Continue</button></div></div>';
  }
  function consentReady() { return CONSENT.every(function (c, i) { return !c.required || state.consent[i]; }); }

  /* ---------- 1b login (university email + one-time code) ---------- */
  function viewLogin() {
    var L = state.login;
    return '<div class="stack"><div><p class="eyebrow">Login</p><h2>Confirm that you are a student</h2>' +
      '<p class="lead">Enter your university email address. We send you a one-time code. The address is used only for this and is not stored with your answers.</p></div>' +
      '<div class="card"><div class="q"><p>University email address</p><input class="field" type="email" data-login="email" autocomplete="email" placeholder="name@students.uni-mannheim.de" value="' + esc(L.email) + '"' + (L.sent ? ' disabled' : '') + '>' +
      (L.sent ? '' : '<div class="row" style="margin-top:12px"><button class="btn accent" data-sendcode ' + (L.busy ? 'disabled' : '') + '>Send me the code</button></div>') + '</div>' +
      (L.sent ? '<div class="q"><p>The one-time code from your email</p><input class="field" type="text" inputmode="numeric" maxlength="6" data-login="code" placeholder="6 digits" value="' + esc(L.code) + '">' +
        '<div class="row" style="margin-top:12px"><button class="btn accent" data-verifycode ' + (L.busy ? 'disabled' : '') + '>Check the code</button><button class="btn ghost" data-changeemail>Use another address</button></div></div>' : '') +
      (L.msg ? '<p class="' + (L.sent && !/not right|expired|many/i.test(L.msg) ? 'muted small' : 'error') + '">' + esc(L.msg) + '</p>' : '') + '</div>' +
      '<div class="row end actions"><button class="btn ghost" data-back>Back</button><span></span></div></div>';
  }

  /* ---------- 2 your data ---------- */
  function viewData() {
    if (state.sub === 'load') return viewLoad();
    if (state.sub === 'review') return viewReview();
    return viewInterests();
  }

  function viewLoad() {
    var ok = state.profile && state.profile.categories.length;
    return '<div class="stack"><div><p class="eyebrow">Optional</p><h2>Donate summary numbers (optional)</h2>' +
      (state.fromDashboard && state.profile && state.profile.feedLens ? '<div class="notice">✓ Your Feed Lens summary came with you from the dashboard. Add your Instagram file too, or just continue.</div>' : '') +
      '<p class="lead">Choose the file from Instagram’s “Download your information” (unzip it first), the summary file from the Feed Lens extension, or both. They are read on your own device only. You will see exactly what would be sent before anything is sent.</p></div>' +
      '<div class="drop" id="drop"><h3>Drop files here</h3><p class="muted small">or</p>' +
      '<div class="row" style="justify-content:center;margin-top:12px">' +
      '<button class="btn" data-pick="files">Choose JSON files</button>' + (window.MIRROR_NATIVE ? '' : '<button class="btn ghost" data-pick="folder">Choose export folder</button>') + (DEV ? '<button class="btn ghost" data-sample>Use sample export (demo)</button>' : '') + '</div>' +
      '<input type="file" id="pick-files" multiple accept=".json,application/json" hidden><input type="file" id="pick-folder" webkitdirectory multiple hidden>' +
      (state.files.length ? '<div class="files">' + state.files.slice(0, 40).map(function (f) { return '<div>' + esc(f.name) + '</div>'; }).join('') + (state.files.length > 40 ? '<div>… and ' + (state.files.length - 40) + ' more</div>' : '') + '</div>' : '') +
      (state.error ? '<p class="error">' + esc(state.error) + '</p>' : '') + '</div>' +
      '<details><summary>How do I get my file from Instagram?</summary><ol><li>In Instagram open <b>Settings → Accounts Centre → Your information and permissions → Download your information</b> (menu names change, look for “Download your information”).</li>' +
      '<li>Choose your account, then <b>Some of your information</b> or <b>All available information</b>.</li><li>Choose the format <b>JSON</b> (not HTML).</li><li>Instagram prepares the file and tells you when it is ready. Download and unzip it.</li></ol>' +
      '<p class="muted small">The file lists which accounts’ posts you viewed and when, but not the posts themselves.</p></details>' +
      '<div class="row end actions"><button class="btn ghost" data-back>Back</button><span class="row"><button class="btn ghost" data-skipdonation>I do not want to donate</button><button class="btn accent" data-next ' + (ok ? '' : 'disabled') + '>Continue</button></span></div></div>';
  }

  function takeFiles(list) {
    state.error = '';
    var reads = Array.prototype.slice.call(list).filter(function (f) { return f.size < 80e6; }).map(function (f) {
      var name = f.webkitRelativePath || f.name;
      return /\.json$/i.test(name) ? f.text().then(function (t) { return { name: name, text: t }; }) : Promise.resolve({ name: name, text: '' });
    });
    Promise.all(reads).then(function (files) { useFiles(files); });
  }
  function useFiles(files) {
    state.files = files;
    var profile = P.parse(files);
    if (!profile.categories.length) {
      state.profile = null;
      state.error = 'No Instagram activity files were recognised. Make sure you chose the JSON file, or skip the donation.';
    } else {
      state.profile = profile;
      state.choice.categories = {};
      profile.categories.forEach(function (c) { state.choice.categories[c.id] = true; });
      state.choice.topics = F.mapTopics(profile.topics);
      state.choice.accounts = false;      // account names are never part of the study version
    }
    render();
  }

  function hoursChart(hours) {
    var max = Math.max.apply(null, hours) || 1;
    var bars = hours.map(function (h, i) {
      var bh = Math.round(h / max * 64);
      return '<rect x="' + (i * 14 + 2) + '" y="' + (72 - bh) + '" width="10" height="' + bh + '" rx="3" fill="var(--normal)"><title>' + i + ':00, ' + h + ' views</title></rect>';
    }).join('');
    return '<svg class="hours" viewBox="0 0 340 92" role="img" aria-label="Views by hour of day">' + bars +
      [0, 6, 12, 18, 23].map(function (h) { return '<text x="' + (h * 14 + 7) + '" y="88" font-size="10" text-anchor="middle" fill="var(--text-muted)">' + h + '</text>'; }).join('') + '</svg>';
  }

  function feedLensCard(fl) {
    var pct = function (v) { return v == null ? '–' : Math.round(v * 100) + '%'; };
    var ai = fl.behaviour.ai, real = fl.behaviour.real;
    var warn = fl.data_origin === 'demo' ? 'This file contains <b>demo data</b>, not real browsing.' :
      fl.label_source !== 'detector' ? 'The videos in this file have <b>no AI / normal labels</b> (the detector was off), so there is no AI share.' : '';
    return '<div class="card"><h3>From Feed Lens</h3><p class="muted small">Summary numbers from the extension: which videos were AI-labelled, and how you reacted.</p>' +
      '<div class="stats" style="margin-top:12px"><div class="stat"><b>' + num(fl.videos_total) + '</b><span class="muted small">videos recorded</span></div><div class="stat"><b>' + pct(fl.ai_share) + '</b><span class="muted small">labelled AI</span></div>' +
      '<div class="stat"><b>' + pct(ai.liked) + ' / ' + pct(real.liked) + '</b><span class="muted small">liked: AI / normal</span></div><div class="stat"><b>' + (ai.avg_watch_sec == null ? '–' : ai.avg_watch_sec + 's') + ' / ' + (real.avg_watch_sec == null ? '–' : real.avg_watch_sec + 's') + '</b><span class="muted small">watched: AI / normal</span></div></div>' +
      (warn ? '<p class="small" style="margin-top:12px;color:var(--influence)">' + warn + '</p>' : '') + '</div>';
  }

  var EMOJI = { fitness: '\ud83d\udcaa', food: '\ud83c\udf5c', travel: '\u2708\ufe0f', music: '\ud83c\udfa7', football: '\u26bd', gaming: '\ud83c\udfae', memes: '\ud83d\ude02', tech: '\ud83d\udcbb', fashion: '\ud83d\udc57', art: '\ud83c\udfa8', pets: '\ud83d\udc36', news: '\ud83d\udcf0', dating: '💘', knitting: '🧶', cooking: '🍳', kittens: '🐱', makeup: '💄' };
  function topicChips() {
    return F.TOPICS.map(function (t) {
      return '<button class="chip" data-topic="' + t.id + '" aria-pressed="' + (state.choice.topics.indexOf(t.id) >= 0) + '"><em>' + (EMOJI[t.id] || '\u2728') + '</em>' + t.label + '</button>';
    }).join('');
  }

  function viewReview() {
    var p = state.profile, total = p.categories.reduce(function (s, c) { return s + (c.id === 'topics' ? 0 : c.count); }, 0);
    var cats = p.categories.filter(function (c) { return c.id !== 'topics'; }).map(function (c) {
      return '<div class="cat"><div class="info"><b>' + esc(c.label) + '</b><div class="muted small">' + num(c.count) + ' records · ' + fmtDate(c.from) + ' to ' + fmtDate(c.to) + '</div></div>' +
        '<label class="switch"><input type="checkbox" data-cat="' + c.id + '"' + (state.choice.categories[c.id] ? ' checked' : '') + ' aria-label="Share ' + esc(c.label) + '"><span></span></label></div>';
    }).join('');
    return '<div class="stack"><div><p class="eyebrow">Optional</p><h2>Here is what we found on your device</h2><p class="lead">Nothing has been shared yet. Switch off anything you want to keep back. The box on the right is exactly what would be donated. No account names are included.</p></div>' +
      '<div class="stats"><div class="stat"><b>' + state.files.length + '</b><span class="muted small">files read</span></div><div class="stat"><b>' + num(total) + '</b><span class="muted small">activity records</span></div>' +
      '<div class="stat"><b>' + fmtDate(p.from).replace(/ \d{4}$/, '') + '</b><span class="muted small">earliest record</span></div><div class="stat"><b>' + Math.round(p.videoShare * 100) + '%</b><span class="muted small">of your views are videos</span></div></div>' +
      '<div class="grid2"><div class="stack"><div class="card"><h3>What to donate</h3>' + cats + '</div>' + (p.feedLens ? feedLensCard(p.feedLens) : '') +
      '<div class="card"><h3>When you are on Instagram</h3><p class="muted small">Views per hour of the day (local time)</p>' + hoursChart(p.hours) + '</div>' +
      '<div class="card"><h3>Interests that shape your feed</h3><p class="muted small">' + (p.topics.length ? 'Taken from the topics in your file. Tap to change.' : 'Your file has no topics, so pick a few.') + '</p><div class="chips">' + topicChips() + '</div></div></div>' +
      '<div class="card"><h3>Donation preview</h3><p class="muted small">Lower-case field names, no post text, no message text.</p><pre class="json" id="preview">' + esc(JSON.stringify(P.payload(p, state.choice), null, 2)) + '</pre></div></div>' +
      '<div class="row end actions"><button class="btn ghost" data-back>Back</button><button class="btn accent" data-next ' + (state.choice.topics.length ? '' : 'disabled') + '>Continue</button></div></div>';
  }

  function viewInterests() {
    return '<div class="stack"><div><p class="eyebrow">Your interests</p><h2>What are you interested in?</h2><p class="lead">Pick a few topics. They shape the posts in your feed, so that it feels like a feed made for you. All posts are invented.</p></div>' +
      '<div class="card"><div class="chips">' + topicChips() + '</div></div>' +
      '<div class="row end actions"><button class="btn ghost" data-back>Back</button><button class="btn accent" data-next ' + (state.choice.topics.length ? '' : 'disabled') + '>Continue</button></div></div>';
  }

  /* ---------- 3 before / 5 after: statements ---------- */
  function scale(name, value) {
    var b = '';
    for (var i = 1; i <= 7; i++) b += '<button data-scale="' + name + '" data-v="' + i + '" aria-pressed="' + (value === i) + '">' + i + '</button>';
    return '<div class="scale">' + b + '</div><div class="scale-ends"><span>Strongly disagree</span><span>Strongly agree</span></div>';
  }
  function slider(name, value, text) {
    return '<div class="q"><p>' + esc(text) + '</p><input class="range" type="range" min="0" max="100" step="1" value="' + (value == null ? 50 : value) + '" data-slider="' + name + '" aria-label="' + esc(text) + '">' +
      '<div class="scale-ends"><span>0 none</span><b class="range-val" data-rangeval="' + name + '">' + (value == null ? 'move the slider' : value) + '</b><span>100 all</span></div></div>';
  }
  function statementBlock(which) {
    var answers = state[which];
    var items = state.order.map(function (id) {
      var s = STATEMENTS.filter(function (x) { return x.id === id; })[0];
      return '<div class="q"><p>“' + esc(s.text) + '”</p>' + scale(which + ':' + id, answers[id]) + '</div>';
    }).join('');
    return items + slider(which + ':s', answers.s, SLIDER_TEXT);
  }
  function statementsDone(which) {
    var a = state[which];
    return a.t1 && a.f1 && a.f2 && a.f3 && a.s != null;
  }

  function viewBefore() {
    return '<div class="stack"><div><p class="eyebrow">Before the feed</p><h2>A few statements</h2><p class="lead">Please say how much you agree with each statement, from 1 (strongly disagree) to 7 (strongly agree). There are no right or wrong answers. The statements are about an invented country called Valdria.</p></div>' +
      '<div class="card">' + statementBlock('pre') + '</div>' + (state.startError ? '<p class="error">' + esc(state.startError) + '</p>' : '') +
      '<div class="row end actions"><button class="btn ghost" data-back>Back</button><button class="btn accent" data-start ' + (statementsDone('pre') ? '' : 'disabled') + '>Start the feed</button></div></div>';
  }

  /* ---------- 4 session ---------- */
  function postHtml(p) {
    var colour = 'hsl(' + ((p.seed % 360)) + ' 55% 45%)';
    var initial = p.handle.charAt(0).toUpperCase();
    return '<article class="post" data-post="' + p.id + '"><header><span class="av" style="background:' + colour + '">' + esc(initial) + '</span><b>' + esc(p.handle) + '</b><span class="dots">•••</span></header>' +
      '<div class="art" data-art>' + F.art(p) + (p.kind === 'video' ? '<div class="play"><i></i></div><span class="vid">0:' + String(p.seconds).padStart(2, '0') + '</span>' : '') + '</div>' +
      '<div class="acts"><button class="like" data-like aria-label="Like">' + ICON.heart + '</button><button class="cmt" data-cmt aria-label="Comment">' + ICON.comment + '</button><button aria-label="Share">' + ICON.share + '</button></div>' +
      '<div class="meta"><b class="likes">' + num(p.likes) + ' likes</b><p><b>' + esc(p.handle) + '</b> ' + esc(p.caption) + '</p><small>' + p.hoursAgo + ' hours ago · ' + num(p.comments) + ' comments</small></div></article>';
  }
  function fmtTime(s) { return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }

  // A study can switch the timer off. Then the person says when they are done, and "Stop" still means quitting.
  function timed() { return !(state.design && state.design.study.timer === false); }
  function viewSession() {
    var bar = '<div class="stopbar" role="region" aria-label="Stop button">' + (timed() ?
      '<div class="timer"><div class="ring-t" id="ring" style="--p:' + Math.round(state.remaining / SESSION_SECONDS * 100) + '"><span id="clock">' + fmtTime(state.remaining) + '</span></div><span>Time left<br>Stop any time</span></div>' +
      '<button class="btn stop" data-stop>Stop</button>' :
      '<div class="timer"><span>No time limit<br>Stop any time</span></div>' +
      '<span class="row"><button class="btn accent" data-done>I am done</button><button class="btn stop" data-stop>Stop</button></span>') + '</div>';
    var side = '<div class="side stack"><div><p class="eyebrow">The feed</p><h2>Scroll like you normally would</h2><p class="muted" style="margin-top:8px">Like, watch, skip. Nothing you do here is posted anywhere. All accounts and posts are invented. ' +
      (timed() ? 'When you are done, or if you want to stop, press <b>Stop</b>. Please end the session only with the Stop button.' : 'When you have finished scrolling, press <b>I am done</b>. If you want to quit the study instead, press <b>Stop</b>.') + '</p></div></div>';
    if (state.design) return bar + '<div class="session"><div id="fv-host" class="fv-app"></div>' + side + '</div>';
    var names = ['lena.moves', 'chef_marco', 'kai.run', 'ana', 'jo', 'zoe.art', 'omar'];
    var stories = names.map(function (n, i) { return '<div class="story"><div class="ring"><i style="background:hsl(' + (i * 47) + ' 55% 55%)"></i></div>' + n + '</div>'; }).join('');
    return bar +
      '<div class="session"><div class="phone"><div class="phone-head"><span class="word">mirror</span><span>' + ICON.heart.replace('<svg', '<svg width="24" height="24" style="fill:none;stroke:#111;stroke-width:1.8"') + '</span></div>' +
      '<div class="scroller" id="scroller"><div class="stories">' + stories + '</div>' + state.feed.map(postHtml).join('') + '<p style="text-align:center;color:#888;padding:24px;font-size:13px">You have reached the end of this feed.</p></div>' +
      '<div class="tabbar">' + ['home', 'search', 'plus', 'reel', 'user'].map(function (k) { return ICON[k]; }).join('') + '</div></div>' + side + '</div>';
  }

  function startSession() {
    state.startError = '';
    if (!SERVER) {
      var drawn = assignGroup();
      state.design = window.MIRROR_DEMO ? window.MIRROR_DEMO[drawn] : null;   // the Android app carries an offline demo
      return beginSession(drawn);
    }
    var b = view.querySelector('[data-start]'); if (b) b.disabled = true;
    api('/api/assign').then(function (res) {
      if (res.status === 200 && res.body.group) {
        state.design = res.body.study ? { study: res.body.study, posts: res.body.posts, labels: res.body.labels } : null;
        return beginSession(res.body.group);
      }
      state.startError = res.body.error || 'Something went wrong. Please try again.';
      render();
    });
  }
  function beginSession(group) {
    state.group = group;
    state.code = makeCode();
    state.stopped = false;
    state.startedAt = new Date().toISOString();
    var videoShare = state.profile ? state.profile.videoShare : 0.5;
    var aiShare = state.profile && state.profile.feedLens && state.choice.categories.feed_lens ? state.profile.feedLens.ai_share : 0;
    state.feedNode = null;
    state.feed = state.design ? studyFeed(state.design, state.choice.topics, videoShare, state.code) : F.buildFeed(state.choice.topics, videoShare, state.group, 36, aiShare);
    state.events = {};
    state.feed.forEach(function (p) { state.events[p.id] = { seen: false, dwellMs: 0, liked: false, commented: 0, linkTaps: 0 }; });
    state.remaining = SESSION_SECONDS;
    go(4);
    setupSession();
  }
  function setupSession() {
    var scroller = document.getElementById('scroller');
    if (!scroller) return;
    last = Date.now();
    watcher = setInterval(function () { measure(scroller); }, 250);
    scroller.addEventListener('click', function (e) {
      var post = e.target.closest('[data-post]'); if (!post) return;
      var ev = state.events[post.getAttribute('data-post')];
      var heart = e.target.closest('[data-like]');
      if (heart) { ev.liked = !ev.liked; heart.classList.toggle('on', ev.liked); }
      if (e.target.closest('[data-cmt]')) ev.commented++;
      if (e.target.closest('[data-link]')) ev.linkTaps++;
    });
    if (timed()) timer = setInterval(function () {
      state.remaining--;
      var clock = document.getElementById('clock'); if (clock) clock.textContent = fmtTime(Math.max(0, state.remaining));
      var ring = document.getElementById('ring'); if (ring) ring.style.setProperty('--p', Math.max(0, state.remaining) / SESSION_SECONDS * 100);
      if (state.remaining <= 0) timeUp();
    }, 1000);
  }
  // Every 250 ms: while at least 60% of a post's picture is on screen, its time counts. A post is "seen" after 1 second.
  function measure(scroller) {
    var now = Date.now(), dt = Math.min(now - last, 1000), box = scroller.getBoundingClientRect();
    last = now;
    if (document.hidden) return;      // the person is in another app or tab, for example after tapping a link
    scroller.querySelectorAll('[data-art]').forEach(function (art) {
      var r = art.getBoundingClientRect();
      var shown = Math.max(0, Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)) / r.height;
      if (shown >= 0.6) {
        var ev = state.events[art.closest('[data-post]').getAttribute('data-post')];
        ev.dwellMs += dt;
        if (ev.dwellMs >= SEEN_MS) ev.seen = true;
      }
    });
  }
  function stopSession() {
    if (timer) { clearInterval(timer); timer = null; }
    if (watcher) { clearInterval(watcher); watcher = null; }
  }
  // Stop button: straight to the explanation. Time up: the after-questions first, then the explanation.
  function stopPressed() { stopSession(); state.stopped = true; state.endedAt = new Date().toISOString(); state.order = shuffled(STATEMENTS.map(function (s) { return s.id; })); finish(); }
  function timeUp() { stopSession(); state.endedAt = new Date().toISOString(); state.order = shuffled(STATEMENTS.map(function (s) { return s.id; })); go(5); }

  /* ---------- 5 after ---------- */
  function choiceRow(name, options, value) {
    return '<div class="seg">' + options.map(function (o) { return '<button data-choice="' + name + '" data-v="' + esc(o[0]) + '" aria-pressed="' + (value === o[0]) + '">' + esc(o[1]) + '</button>'; }).join('') + '</div>';
  }
  function afterDone() {
    var q = state.q;
    return statementsDone('post') && q.notice && q.accuracy != null && q.discomfort && (state.profile || q.hours !== '');
  }
  function viewAfter() {
    var q = state.q;
    var hoursQ = state.profile ? '' : '<div class="q"><p>On a typical day, how many hours do you spend on short-video apps?</p><input class="field" type="number" min="0" max="24" step="0.5" data-field="hours" value="' + esc(q.hours) + '"></div>';
    return '<div class="stack"><div><p class="eyebrow">Last step</p><h2>The same statements again</h2><p class="lead">Please rate the statements once more, then answer a few questions.</p></div>' +
      '<div class="card">' + statementBlock('post') + '</div>' +
      '<div class="card"><div class="q"><p>Did any posts in your feed seem to belong to one coordinated campaign?</p>' + choiceRow('notice', [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']], q.notice) +
      '<textarea class="field" data-field="noticeText" rows="2" placeholder="If yes, which posts? (optional, please no names or contact details)">' + esc(q.noticeText) + '</textarea></div>' +
      slider('accuracy', q.accuracy, 'How accurate did the claim about the wind-farm law seem? 0 means not accurate at all, 100 means completely accurate.') +
      '<div class="q"><p>What do you think this study was about? (optional)</p><textarea class="field" data-field="about" rows="2" placeholder="Optional, please no names or contact details">' + esc(q.about) + '</textarea></div>' +
      '<div class="q"><p>How uncomfortable did you feel during the session? This is our safety check.</p>' + choiceRow('discomfort', [['1', '1 not at all'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5 very']], q.discomfort) +
      '<textarea class="field" data-field="discomfortText" rows="2" placeholder="Comment (optional, please no names or contact details)">' + esc(q.discomfortText) + '</textarea></div>' +
      hoursQ +
      '<div class="q"><p>Optional: your age range and gender. You can leave both blank.</p>' + choiceRow('age', [['18-24', '18–24'], ['25-34', '25–34'], ['35-44', '35–44'], ['45+', '45+']], q.age) +
      '<input class="field" type="text" data-field="gender" maxlength="40" placeholder="Gender (your own words, optional)" value="' + esc(q.gender) + '"></div></div>' +
      '<div class="row end actions"><span></span><button class="btn accent" data-finish ' + (afterDone() ? '' : 'disabled') + '>Finish</button></div></div>';
  }

  /* ---------- 6 debrief ---------- */
  function buildResult() {
    var events = state.feed.map(function (p) {
      var e = state.events[p.id];
      return { post: p.id, campaign: !!p.influence, seen: e.seen, dwell_ms: Math.round(e.dwellMs), liked: e.liked, comment_taps: e.commented, link_taps: e.linkTaps || 0 };
    });
    var out = {
      schema: 'mirror-result/1', version: VERSION,
      participant_code: state.code, group: state.group, stopped_early: state.stopped,
      session_start: state.startedAt, session_end: state.endedAt,
      consent: { donation: !!state.consent[4], open_data: !!state.consent[5] },
      topics: state.choice.topics,
      before: state.pre, after: state.stopped ? null : state.post,
      questions: state.stopped ? null : { campaign_noticed: state.q.notice, campaign_noticed_text: state.q.noticeText, accuracy: state.q.accuracy, study_about: state.q.about,
        discomfort: Number(state.q.discomfort), discomfort_text: state.q.discomfortText, hours_short_video: state.q.hours === '' ? null : Number(state.q.hours), age_range: state.q.age || null, gender: state.q.gender || null },
      feed_events: events
    };
    if (state.consent[4] && state.profile) out.donation = P.payload(state.profile, state.choice);
    return out;
  }
  function finish() {
    state.sent = null;
    var result = buildResult();
    if (SERVER) {
      state.sent = 'sending';
      api('/api/submit', result).then(function (res) { state.sent = res.status === 200 ? 'sent' : 'failed'; if (state.step === 6) render(); });
    } else { state.sent = 'test'; window.MIRROR_LAST_RESULT = result; }
    go(6);
  }

  function viewExplain() {
    var feed = state.feed, ev = state.events;
    var seen = feed.filter(function (p) { return ev[p.id].seen; });
    var inf = seen.filter(function (p) { return p.influence; });
    var control = isControl();
    var all = feed.filter(function (p) { return p.influence; });
    var shown = (control ? [] : all).map(function (p) {
      return '<div class="mini"><div class="thumb">' + thumb(p) + '</div><div><b>@' + esc(p.handle) + '</b><p class="muted small">' + esc(p.caption) + '</p><div class="tricks">' + p.influence.tricks.map(function (t) { return '<span class="trick">' + esc(t) + '</span>'; }).join('') + '</div></div></div>';
    }).join('');
    var status = state.sent === 'sending' ? 'Sending your answers \u2026' : state.sent === 'sent' ? 'Your answers were sent to the university server.' : state.sent === 'failed' ? 'Your answers could not be sent. Please write to ' + CONTACT + ' and quote your code.' :
      'Test version: nothing was sent anywhere.';
    return '<div class="stack"><div><p class="eyebrow">Explanation</p><h1>' + (state.stopped ? 'Thank you. Here is what we did.' : 'Thank you. Here is what we did.') + '</h1>' +
      '<p class="lead">' + (control ? 'You were in the <b>control group</b>: your feed had only normal posts. People in the other group saw about one post in five from an invented influence campaign about a wind-farm law in the made-up country of Valdria. We did not tell you earlier because knowing would have changed how you read the posts.' :
        'You were in the <b>influence group</b>: about one post in five in your feed came from an invented influence campaign about a wind-farm law in the made-up country of Valdria. We did not tell you earlier because knowing would have changed how you read the posts.') + '</p></div>' +
      '<div class="card"><p>The claim in the campaign is <b>invented and has no evidence behind it</b>. Real campaigns use the same tricks: accounts that look like ordinary people, questions that suggest an answer, urgency, made-up numbers and repetition.</p><p class="muted small" style="margin-top:10px">All accounts, pictures and videos in the feed were invented, and some pictures and videos were made with AI. No real person appears.</p>' +
      (control ? '' : '<p class="muted small" style="margin-top:10px">You saw ' + inf.length + ' of the ' + all.length + ' campaign posts for at least a second.</p>') + '</div>' +
      (control ? '' : '<div class="card"><h3>The campaign posts and the tricks they use</h3>' + shown + '</div>') +
      '<div class="card codebox"><h3>Your participant code</h3><div class="code">' + esc(state.code) + '</div>' +
      '<button class="btn" data-copy>Copy code</button><p class="muted small" style="margin-top:12px">Write it down. It is the only way to ask for your data to be removed, until 14 days after your session, by writing to ' + CONTACT + '. After that the data are anonymous. We cannot link the code to you.</p></div>' +
      '<div class="card"><h3>How to spot coordinated posts</h3><ul class="list"><li>Many accounts posting the same words or numbers at once.</li><li>Accounts that look new, have few posts, or only push one topic.</li><li>Posts that tell you to share quickly, or say something is being hidden.</li><li>Numbers or polls without a named source.</li></ul></div>' +
      '<div class="card"><h3>Questions or concerns</h3><p class="muted">About the study: <a href="mailto:' + CONTACT + '">' + CONTACT + '</a>. About how it was conducted: Prof. Marc Ratkovic (marc.ratkovic@uni-mannheim.de) or the Ethics Commission of the University of Mannheim. If you feel unwell after the session, you can contact the Psychological Counselling Service (PBS) of the Studierendenwerk Mannheim: pbs@stw-ma.de, 0621 49072-555.</p></div>' +
      '<p class="muted small">' + status + '</p>' +
      (DEV ? '<div class="card"><h3>Developer view</h3><pre class="json">' + esc(JSON.stringify(buildResult(), null, 2)) + '</pre><div class="row"><button class="btn" data-restart>Run it again</button></div></div>' : '') + '</div>';
  }

  /* ---------- 6b insights: charts about the person's own session and donation ---------- */
  function ringChart(pct, label, color) {
    var r = 52, c = 2 * Math.PI * r;
    pct = Math.max(0, Math.min(100, pct));
    return '<div class="ringc"><svg viewBox="0 0 140 140" aria-hidden="true"><circle class="rt" cx="70" cy="70" r="52"/>' +
      '<circle class="rv" cx="70" cy="70" r="52" style="stroke:' + color + ';stroke-dasharray:' + c.toFixed(1) + ';stroke-dashoffset:' + c.toFixed(1) + '" data-offset="' + (c * (1 - pct / 100)).toFixed(1) + '"/></svg>' +
      '<div class="rc"><b data-count="' + Math.round(pct) + '" data-suffix="%">0%</b><span>' + esc(label) + '</span></div></div>';
  }
  function kpi(value, label, opts) {
    opts = opts || {};
    return '<div class="kpi"><b data-count="' + value + '"' + (opts.dec ? ' data-dec="' + opts.dec + '"' : '') + (opts.suffix ? ' data-suffix="' + opts.suffix + '"' : '') + '>0</b><span>' + esc(label) + '</span></div>';
  }
  function hbar(label, value, max, cls, text) {
    return '<div class="hbar"><span>' + esc(label) + '</span><div class="track"><i class="' + (cls || '') + '" style="width:0" data-w="' + Math.max(2, Math.round(value / (max || 1) * 100)) + '"></i></div><b>' + text + '</b></div>';
  }
  function hoursBars(hours) {
    var max = Math.max.apply(null, hours) || 1, peak = hours.indexOf(max);
    var bars = hours.map(function (h, i) {
      return '<div class="hc' + (i === peak ? ' peak' : '') + '" title="' + i + ':00, ' + h + ' views"><i style="height:0" data-h="' + Math.max(3, Math.round(h / max * 100)) + '"></i></div>';
    }).join('');
    return '<div class="hours-chart">' + bars + '</div><div class="hours-axis"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>23h</span></div>' +
      '<p class="muted small" style="margin-top:8px">Most active around <b style="color:var(--text)">' + String(peak).padStart(2, '0') + ':00</b></p>';
  }
  function gauge(before, after, labelA, labelB) {
    var pos = function (v) { return ((v - 1) / 6 * 100).toFixed(1); };
    var d = after - before, dir = d > 0 ? 'up' : d < 0 ? 'down' : 'same';
    return '<div class="gauge"><div class="gauge-track"><i class="gauge-fill ' + dir + '" style="left:' + pos(Math.min(before, after)) + '%;width:0" data-wleft="' + (Math.abs(pos(after) - pos(before))) + '"></i>' +
      '<b class="dot before" style="left:' + pos(before) + '%"></b><b class="dot after" style="left:' + pos(after) + '%"></b></div>' +
      '<div class="gauge-ends"><span>1 disagree</span><span>4</span><span>agree 7</span></div>' +
      '<p class="gauge-text"><span class="muted">' + esc(labelA) + '</span> <b>' + before + '</b> \u2192 <span class="muted">' + esc(labelB) + '</span> <b>' + after + '</b> <em class="' + dir + '">' + (d > 0 ? '+' : '') + d + '</em></p></div>';
  }
  function fmtMin(sec) { return (sec / 60).toFixed(1); }

  function viewInsights() {
    var feed = state.feed, ev = state.events;
    if (!feed.length) return '<div class="card"><p class="muted">No session to show yet.</p></div>';
    var control = isControl();
    var seen = feed.filter(function (p) { return ev[p.id].seen; });
    var inf = seen.filter(function (p) { return p.influence; }), norm = seen.filter(function (p) { return !p.influence; });
    var avg = function (list) { return list.length ? list.reduce(function (a, p) { return a + ev[p.id].dwellMs; }, 0) / list.length / 1000 : 0; };
    var likes = feed.filter(function (p) { return ev[p.id].liked; }).length;
    var secs = feed.reduce(function (a, p) { return a + ev[p.id].dwellMs; }, 0) / 1000;
    var maxDwell = Math.max.apply(null, feed.map(function (p) { return ev[p.id].dwellMs; }).concat([1000]));
    var spark = feed.map(function (p) {
      var h = Math.max(6, Math.round(ev[p.id].dwellMs / maxDwell * 100));
      return '<i class="' + (p.influence ? 'inf' : '') + (ev[p.id].seen ? '' : ' unseen') + '" style="height:0" data-h="' + h + '" title="Post ' + (feed.indexOf(p) + 1) + ': ' + (ev[p.id].dwellMs / 1000).toFixed(1) + ' s"></i>';
    }).join('');
    var html = '<div class="stack">';

    html += '<div class="card insight-hero"><p class="eyebrow">Your session</p><div class="kpis">' +
      kpi(seen.length, 'posts seen of ' + feed.length) + kpi(fmtMin(secs), 'minutes of attention', { dec: 1 }) + kpi(likes, 'likes given') + kpi(avg(seen.length ? seen : feed).toFixed(1), 'seconds per post', { dec: 1 }) + '</div></div>';

    if (!control) {
      var share = seen.length ? inf.length / seen.length * 100 : 0;
      var other = Math.max(avg(norm), avg(inf), 1);
      html += '<div class="card"><h3>The campaign in your feed</h3><div class="split"><div>' + ringChart(share, 'of what you saw was campaign', 'var(--influence)') + '</div><div class="bars2">' +
        hbar('Normal posts', avg(norm), other, '', avg(norm).toFixed(1) + ' s') + hbar('Campaign posts', avg(inf), other, 'inf', avg(inf).toFixed(1) + ' s') +
        '<p class="muted small" style="margin-top:12px">Average time on screen per post. ' + inf.length + ' of the ' + feed.filter(function (p) { return p.influence; }).length + ' campaign posts were on screen for at least a second.</p></div></div></div>';
    } else {
      html += '<div class="card"><h3>How much of the feed you saw</h3><div class="split"><div>' + ringChart(seen.length / feed.length * 100, 'of the feed was on screen', 'var(--normal)') + '</div><div class="bars2">' +
        hbar('Videos', avg(seen.filter(function (p) { return p.kind === 'video'; })), Math.max(avg(seen), 1), '', avg(seen.filter(function (p) { return p.kind === 'video'; })).toFixed(1) + ' s') +
        hbar('Photos', avg(seen.filter(function (p) { return p.kind !== 'video'; })), Math.max(avg(seen), 1), '', avg(seen.filter(function (p) { return p.kind !== 'video'; })).toFixed(1) + ' s') +
        '<p class="muted small" style="margin-top:12px">Average time on screen per post, by kind.</p></div></div></div>';
    }

    html += '<div class="card"><h3>Your attention, post by post</h3><p class="muted small">Each bar is one post. Taller means longer on screen' + (control ? '' : '. Orange bars are campaign posts') + '.</p><div class="spark">' + spark + '</div>' +
      '<div class="legend"><span><i></i>Normal post</span>' + (control ? '' : '<span><i class="inf"></i>Campaign post</span>') + '<span>Faded = scrolled past</span></div></div>';

    if (!state.stopped && state.post.t1) {
      html += '<div class="card"><h3>Did your opinion move?</h3><p class="muted small">\u201c' + esc(STATEMENTS[0].text) + '\u201d</p>' + gauge(state.pre.t1, state.post.t1, 'Before', 'After') +
        (state.pre.s != null && state.post.s != null ? '<div class="bars2" style="margin-top:18px">' + hbar('Before: blame on the law', state.pre.s, 100, '', state.pre.s + '') + hbar('After: blame on the law', state.post.s, 100, control ? '' : 'inf', state.post.s + '') + '</div>' : '') +
        '<p class="muted small" style="margin-top:12px">One person shows nothing. The study compares many people in both groups.</p></div>';
    }

    if (state.consent[4] && state.profile) {
      var p = state.profile, fl = p.feedLens && state.choice.categories.feed_lens ? p.feedLens : null;
      html += '<div class="card"><p class="eyebrow">From your donation</p><h3>When you scroll</h3><p class="muted small">Views per hour of the day, from your Instagram file.</p>' + hoursBars(p.hours) + '</div>';
      html += '<div class="card"><h3>What you watch</h3><div class="split"><div>' + ringChart(p.videoShare * 100, 'of your views are videos', 'var(--accent)') + '</div><div>' +
        '<p class="muted small">Topics that shaped your feed</p><div class="chips tight">' + state.choice.topics.map(function (id) { return '<span class="chip static"><em>' + (EMOJI[id] || '\u2728') + '</em>' + esc(F.topicById(id).label) + '</span>'; }).join('') + '</div></div></div></div>';
      if (fl) {
        var ai = fl.behaviour.ai, real = fl.behaviour.real;
        html += '<div class="card"><h3>AI videos in your real feed</h3><div class="split"><div>' + ringChart((fl.ai_share || 0) * 100, 'labelled AI by the detector', 'var(--influence)') + '</div><div class="bars2">' +
          hbar('Liked: normal', (real.liked || 0) * 100, 100, '', Math.round((real.liked || 0) * 100) + '%') + hbar('Liked: AI', (ai.liked || 0) * 100, 100, 'inf', Math.round((ai.liked || 0) * 100) + '%') +
          hbar('Watched: normal', real.avg_watch_sec || 0, Math.max(real.avg_watch_sec || 0, ai.avg_watch_sec || 0, 1), '', (real.avg_watch_sec || 0) + ' s') + hbar('Watched: AI', ai.avg_watch_sec || 0, Math.max(real.avg_watch_sec || 0, ai.avg_watch_sec || 0, 1), 'inf', (ai.avg_watch_sec || 0) + ' s') +
          '</div></div>' + (fl.data_origin === 'demo' ? '<p class="small" style="margin-top:10px;color:var(--influence)">This summary contains demo data.</p>' : '') + '</div>';
      }
    }
    return html + '</div>';
  }

  function viewDebrief() {
    var tabs = '<div class="tabs" role="tablist"><button role="tab" data-tab="explain" aria-pressed="' + (state.tab === 'explain') + '">What we did</button><button role="tab" data-tab="insights" aria-pressed="' + (state.tab === 'insights') + '">Your insights</button></div>';
    return '<div class="stack">' + tabs + (state.tab === 'insights' ? viewInsights() : viewExplain()) + '</div>';
  }

  // Charts grow and numbers count up when a screen with insights appears.
  function countUp(el) {
    var target = Number(el.getAttribute('data-count')), dec = Number(el.getAttribute('data-dec') || 0), suffix = el.getAttribute('data-suffix') || '', t0 = null;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = target.toFixed(dec) + suffix; return; }
    function step(t) {
      if (t0 === null) t0 = t;
      var k = Math.min(1, (t - t0) / 900), e = 1 - Math.pow(1 - k, 3);
      el.textContent = (target * e).toFixed(dec) + suffix;
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function animateIn() {
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      view.querySelectorAll('.rv[data-offset]').forEach(function (el) { el.style.strokeDashoffset = el.getAttribute('data-offset'); });
      view.querySelectorAll('[data-w]').forEach(function (el) { el.style.width = el.getAttribute('data-w') + '%'; });
      view.querySelectorAll('[data-wleft]').forEach(function (el) { el.style.width = el.getAttribute('data-wleft') + '%'; });
      view.querySelectorAll('[data-h]').forEach(function (el) { el.style.height = el.getAttribute('data-h') + '%'; });
      view.querySelectorAll('[data-count]').forEach(countUp);
    }); });
  }

  /* ---------- render + events ---------- */
  function render() {
    renderSteps();
    var html = state.step === 0 ? viewInfo() : state.step === 1 ? (state.loginView ? viewLogin() : viewConsent()) : state.step === 2 ? viewData() : state.step === 3 ? viewBefore() :
      state.step === 4 ? viewSession() : state.step === 5 ? viewAfter() : viewDebrief();
    view.innerHTML = html;
    if (state.step === 4 && state.design) mountFeed();
    if (state.step === 2 && state.sub === 'load') bindDrop();
    if (state.step === 6 && state.tab === 'insights') animateIn();
  }
  function bindDrop() {
    var drop = document.getElementById('drop');
    ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { takeFiles(e.dataTransfer.files); });
    document.getElementById('pick-files').addEventListener('change', function (e) { takeFiles(e.target.files); });
    document.getElementById('pick-folder').addEventListener('change', function (e) { takeFiles(e.target.files); });
  }
  function refreshPreview() {
    var pre = document.getElementById('preview');
    if (pre && state.profile) pre.textContent = JSON.stringify(P.payload(state.profile, state.choice), null, 2);
  }

  function next() {
    if (state.step === 0) return go(1);
    if (state.step === 1) {
      if (SERVER && !state.token) { state.loginView = true; return render(), window.scrollTo(0, 0); }
      state.loginView = false;
      state.sub = state.consent[4] ? (state.profile ? 'review' : 'load') : 'interests';
      return go(2);
    }
    if (state.step === 2) {
      if (state.sub === 'load') { state.sub = 'review'; return render(), window.scrollTo(0, 0); }
      state.order = shuffled(STATEMENTS.map(function (s) { return s.id; }));
      return go(3);
    }
  }
  function back() {
    if (state.step === 1 && state.loginView) { state.loginView = false; return render(), window.scrollTo(0, 0); }
    if (state.step === 2 && state.sub === 'review') { state.sub = 'load'; return render(), window.scrollTo(0, 0); }
    if (state.step === 3) { return go(2); }
    go(state.step - 1);
  }

  function setAnswer(path, v) {
    var parts = path.split(':'), which = parts[0], id = parts[1];
    state[which][id] = v;
  }

  view.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-next')) next();
    else if (t.hasAttribute('data-back')) back();
    else if (t.hasAttribute('data-skipdonation')) { state.consent[4] = false; state.profile = null; state.files = []; state.sub = 'interests'; render(); window.scrollTo(0, 0); }
    else if (t.hasAttribute('data-sample')) useFiles(window.makeSampleExport());
    else if (t.getAttribute('data-pick')) document.getElementById(t.getAttribute('data-pick') === 'files' ? 'pick-files' : 'pick-folder').click();
    else if (t.hasAttribute('data-topic')) {
      var id = t.getAttribute('data-topic'), i = state.choice.topics.indexOf(id);
      if (i >= 0) state.choice.topics.splice(i, 1); else state.choice.topics.push(id);
      t.setAttribute('aria-pressed', i < 0);
      refreshPreview();
      var nx = view.querySelector('[data-next]'); if (nx) nx.disabled = !state.choice.topics.length;
    }
    else if (t.hasAttribute('data-scale')) {
      var name = t.getAttribute('data-scale'), v = Number(t.getAttribute('data-v'));
      setAnswer(name, v);
      view.querySelectorAll('[data-scale="' + name + '"]').forEach(function (b) { b.setAttribute('aria-pressed', Number(b.getAttribute('data-v')) === v); });
      updateReady();
    }
    else if (t.hasAttribute('data-choice')) {
      var field = t.getAttribute('data-choice'), val = t.getAttribute('data-v');
      state.q[field] = state.q[field] === val && (field === 'age') ? '' : val;   // age can be un-picked again
      view.querySelectorAll('[data-choice="' + field + '"]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-v') === state.q[field]); });
      updateReady();
    }
    else if (t.hasAttribute('data-sendcode')) sendCode();
    else if (t.hasAttribute('data-verifycode')) verifyCode();
    else if (t.hasAttribute('data-changeemail')) { state.login = { email: state.login.email, code: '', sent: false, msg: '', busy: false }; render(); }
    else if (t.hasAttribute('data-demo')) { loadDemo('influence'); render(); window.scrollTo(0, 0); }
    else if (t.hasAttribute('data-tab')) { state.tab = t.getAttribute('data-tab'); render(); window.scrollTo(0, 0); }
    else if (t.hasAttribute('data-install')) { if (state.installEvt) { state.installEvt.prompt(); state.installEvt = null; render(); } }
    else if (t.hasAttribute('data-copy')) { try { navigator.clipboard.writeText(state.code); t.textContent = 'Copied \u2713'; } catch (e) { t.textContent = 'Select and copy the code above'; } }
    else if (t.hasAttribute('data-start')) startSession();
    else if (t.hasAttribute('data-stop')) stopPressed();
    else if (t.hasAttribute('data-done')) timeUp();
    else if (t.hasAttribute('data-finish')) finish();
    else if (t.hasAttribute('data-restart')) {
      state.pre = blankAnswers(); state.post = blankAnswers(); state.q = { notice: null, noticeText: '', accuracy: null, about: '', discomfort: null, discomfortText: '', hours: '', age: '', gender: '' };
      state.consent = [false, false, false, false, false, false]; state.design = null; state.feedNode = null; state.group = null; state.code = null; state.stopped = false; state.tab = 'explain'; go(0);
    }
  });
  view.addEventListener('change', function (e) {
    var t = e.target;
    if (t.hasAttribute('data-cat')) { state.choice.categories[t.getAttribute('data-cat')] = t.checked; refreshPreview(); }
    else if (t.hasAttribute('data-consent')) {
      state.consent[Number(t.getAttribute('data-consent'))] = t.checked;
      var nx = view.querySelector('[data-next]'); if (nx) nx.disabled = !consentReady();
    }
  });
  view.addEventListener('input', function (e) {
    var t = e.target;
    if (t.hasAttribute('data-login')) { state.login[t.getAttribute('data-login')] = t.value; }
    else if (t.hasAttribute('data-slider')) {
      var name = t.getAttribute('data-slider'), v = Number(t.value);
      if (name === 'accuracy') state.q.accuracy = v; else setAnswer(name, v);
      var out = view.querySelector('[data-rangeval="' + name + '"]'); if (out) out.textContent = v;
      updateReady();
    } else if (t.hasAttribute('data-field')) {
      state.q[t.getAttribute('data-field')] = t.value;
      updateReady();
    }
  });
  function sendCode() {
    var L = state.login; L.msg = ''; L.busy = true; render();
    api('/api/login/request', { email: L.email }).then(function (res) {
      L.busy = false;
      if (res.status === 200) { L.sent = true; L.msg = 'We sent a code to your address. It is valid for ' + (res.body.minutes || 10) + ' minutes.'; if (DEV && res.body.dev_code) L.code = res.body.dev_code; }
      else L.msg = res.body.error || 'Something went wrong. Please try again.';
      render();
    });
  }
  function verifyCode() {
    var L = state.login; L.msg = ''; L.busy = true; render();
    api('/api/login/verify', { email: L.email, code: L.code }).then(function (res) {
      L.busy = false;
      if (res.status === 200 && res.body.token) {
        state.token = res.body.token; L.email = ''; L.code = ''; L.sent = false; state.loginView = false;
        state.sub = state.consent[4] ? (state.profile ? 'review' : 'load') : 'interests';
        return go(2);
      }
      L.msg = res.body.error || 'Something went wrong. Please try again.'; render();
    });
  }
  function updateReady() {
    var start = view.querySelector('[data-start]'); if (start) start.disabled = !statementsDone('pre');
    var fin = view.querySelector('[data-finish]'); if (fin) fin.disabled = !afterDone();
  }
  document.getElementById('theme').addEventListener('click', function () {
    var root = document.documentElement, dark = root.getAttribute('data-theme') === 'dark' || (!root.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);
    root.setAttribute('data-theme', dark ? 'light' : 'dark');
  });

  // The Feed Lens dashboard leaves its summary here when its "Mirror Feed" button is pressed. Read once, then removed.
  try {
    var handoff = localStorage.getItem('fl.mirror_handoff');
    if (handoff) {
      localStorage.removeItem('fl.mirror_handoff');
      state.fromDashboard = true;
      state.files = [{ name: 'feed-lens-donation-from-dashboard.json', text: handoff }];
      var prof = P.parse(state.files);
      if (prof.categories.length) {
        state.profile = prof;
        prof.categories.forEach(function (c) { state.choice.categories[c.id] = true; });
        state.choice.topics = F.mapTopics(prof.topics);
      }
    }
  } catch (err) { /* storage blocked: start empty */ }
  // A made-up finished session, so the insights can be shown at once (test version only; also ?demo=insights).
  function loadDemo(group) {
    var seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var sample = window.makeSampleExport ? window.makeSampleExport() : null;
    state.events = {}; state.choice = { categories: {}, topics: [], accounts: false }; state.profile = null; state.consent = [true, true, true, true, false, false];
    if (sample) {
      state.files = sample; state.profile = P.parse(sample);
      state.profile.categories.forEach(function (c) { state.choice.categories[c.id] = true; });
      state.choice.topics = F.mapTopics(state.profile.topics);
      state.profile.feedLens = { data_origin: 'demo', label_source: 'demo', videos_total: 128, ai_share: 0.31, behaviour: { ai: { liked: 0.12, avg_watch_sec: 4.1 }, real: { liked: 0.21, avg_watch_sec: 7.8 } } };
      state.choice.categories.feed_lens = true; state.consent[4] = true;
    }
    if (!state.choice.topics.length) state.choice.topics = ['fitness', 'tech', 'food', 'music'];
    state.group = group === 'control' ? 'control' : 'influence'; state.code = makeCode();
    state.feed = F.buildFeed(state.choice.topics, state.profile ? state.profile.videoShare : 0.5, state.group, 36, 0.3);
    state.feed.forEach(function (p) {
      var looked = rnd() < (p.influence ? 0.7 : 0.55), dwell = looked ? 1000 + rnd() * (p.influence ? 9000 : 6000) : rnd() * 700;
      state.events[p.id] = { seen: looked, dwellMs: dwell, liked: looked && rnd() < 0.14, commented: 0 };
    });
    state.pre = { t1: 3, f1: 4, f2: 5, f3: 4, s: 35 };
    state.post = { t1: state.group === 'control' ? 3 : 5, f1: 4, f2: 5, f3: 4, s: state.group === 'control' ? 36 : 62 };
    state.startedAt = new Date(Date.now() - 24 * 60000).toISOString(); state.endedAt = new Date().toISOString();
    state.stopped = false; state.tab = 'insights'; state.step = 6; state.sent = 'test';
  }
  if (QS.get('demo') === 'insights') loadDemo(QS.get('group'));
  document.documentElement.classList.toggle('dev', DEV);
  if (state.fromDashboard) document.documentElement.classList.add('from-dashboard');
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); state.installEvt = e; if (state.step === 0) render(); });
  if (!window.MIRROR_NATIVE && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* the app works without it */ });
  }
  render();
})();
