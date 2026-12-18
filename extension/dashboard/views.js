// Every screen of the dashboard. Views only draw things; app.js decides when to draw them.
(function () {
  const FL = (window.FL = window.FL || {});
  const S = FL.stats;
  const fmt = FL.fmt;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const REAL = 'var(--real)';
  // The researcher page of the study server. Change this address when the server moves from this Mac.
  const RESEARCH_URL = 'http://localhost:8080/researcher/';
  // The study page that participants use. ?dev=1 is for practice on this Mac: remove it for a real study.
  const PARTICIPANT_URL = 'http://localhost:8080/?dev=1';
  const AI = 'var(--ai)';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const signedPct = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(Math.round(x * 100)) + '%';
  const signedPts = (d) => (Math.abs(d) < 0.0005 ? '0.0 pts' : (d > 0 ? '+' : '−') + Math.abs(d * 100).toFixed(1) + ' pts');
  const keyDot = (color) => '<span class="key-rect" style="background:' + color + ';display:inline-block;margin-right:7px;vertical-align:-1px"></span>';

  // A number that counts up when the page opens. The text inside is already the final value.
  function count(value, o) {
    o = o || {};
    if (value == null || isNaN(value)) return '–';
    const dec = o.dec || 0;
    const shown = o.num ? Math.round(value).toLocaleString('en-GB') : value.toFixed(dec);
    return '<span data-count="' + value + '" data-dec="' + dec + '"' + (o.num ? ' data-fmt="num"' : '') + (o.suffix ? ' data-suffix="' + o.suffix + '"' : '') + '>' + shown + (o.suffix || '') + '</span>';
  }

  function nameFromEmail(email) {
    const local = String(email || '').split('@')[0].split(/[._-]/)[0] || 'there';
    return local.charAt(0).toUpperCase() + local.slice(1);
  }
  function greeting() {
    const h = new Date().getHours();
    return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }

  function chartCard(id, title, sub) {
    return '<section class="card"><div class="card-head"><div><h3>' + title + '</h3><p>' + sub + '</p></div>' +
      '<button class="tbl-toggle" data-action="table" data-value="' + id + '" aria-pressed="false">Table</button></div>' +
      '<div id="' + id + '-chart" class="chart-host"></div><div id="' + id + '-table" class="table-host" hidden></div></section>';
  }
  // In the real extension there is no demo data, so the empty state explains how to get videos instead.
  const REAL_EMPTY = 'Open Instagram in this browser and watch some videos. Feed Lens records them while tracking is on.';
  function emptyView(title, text, withDemo, realText) {
    const demo = FL.store.isDemo;
    return '<section class="card"><div class="empty"><div class="lens">' + FL.rings('var(--real)', 'var(--ai)', 0.55).replace('viewBox="0 0 500 500"', 'viewBox="170 170 160 160"') + '</div>' +
      '<h3>' + title + '</h3><p>' + (demo ? text : realText || REAL_EMPTY) + '</p>' +
      (withDemo && demo ? '<button class="btn" data-action="reload-demo">Load demo data</button>' : '') + '</div></section>';
  }
  function tile(o) {
    return '<div class="card tile"><div class="tile-top"><span class="chip-icon ' + (o.tone || '') + '">' + FL.icon(o.icon) + '</span><span class="tile-label">' + o.label + '</span></div>' +
      '<div class="tile-row"><div class="tile-value">' + o.value + '</div>' + (o.sparkId ? '<span id="' + o.sparkId + '"></span>' : '') + '</div>' +
      '<div class="tile-foot">' + (o.delta || '') + '<span class="tile-sub">' + (o.sub || '') + '</span></div></div>';
  }
  // Small pill showing the change since the previous period. Neutral on purpose: more or less is not good or bad.
  function deltaPill(cur, prev, kind) {
    if (cur == null || prev == null) return '<span class="pill">No earlier period</span>';
    let d;
    let text;
    if (kind === 'pct') { d = prev ? cur / prev - 1 : 0; text = Math.abs(Math.round(d * 100)) + '%'; }
    else if (kind === 'pts') { d = cur - prev; text = Math.abs(d * 100).toFixed(1) + ' pts'; }
    else { d = cur - prev; text = Math.abs(d).toFixed(1); }
    const flat = Math.abs(d) < (kind === 'pct' ? 0.005 : kind === 'pts' ? 0.0005 : 0.05);
    return '<span class="pill">' + FL.icon(flat ? 'flat' : d > 0 ? 'up' : 'down') + (flat ? 'No change' : text) + ' vs prior</span>';
  }
  function context(state) {
    const win = S.windowFor(state.range, Date.now());
    const list = S.pick(FL.store.events, win.start, win.end);
    const prevList = S.pick(FL.store.events, win.prevStart, win.prevEnd);
    return { win: win, list: list, prevList: prevList, cur: S.compute(list), prev: S.compute(prevList) };
  }

  // =====================================================================
  // Sign-in and consent (shared left-hand artwork)
  // =====================================================================
  function authArt() {
    const point = (icon, title, text) => '<li><span class="ico">' + FL.icon(icon) + '</span><span><b>' + title + '</b>' + text + '</span></li>';
    return '<section class="auth-art">' +
      '<div class="art-rings">' + FL.rings('#ffffff', '#ffffff', 0.15) + '</div>' +
      '<div class="art-brand">' + FL.logo(32) + '<span>Feed Lens</span></div>' +
      '<div class="art-copy"><h2>See how AI videos shape your feed.</h2><ul class="art-points">' +
        point('eye', 'Spot likely AI videos', 'Every video gets a label and a confidence score.') +
        point('compare', 'See your own patterns', 'Compare how you watch and react to AI and normal videos.') +
        point('lock', 'Your data stays with you', 'It lives in this browser and is deleted when you log out.') +
      '</ul></div>' +
      '<div class="art-foot">A student research prototype</div></section>';
  }
  const steps = (n) => '<div class="steps"><span class="s ' + (n === 1 ? 'on' : '') + '"><span class="n">1</span>Sign in</span><span class="bar"></span><span class="s ' + (n === 2 ? 'on' : '') + '"><span class="n">2</span>Consent</span></div>';

  function login(root, h) {
    root.innerHTML =
      '<div class="auth-shell auth">' + authArt() +
      '<section class="auth-pane"><div class="auth-card">' + steps(1) +
        '<div><h1>Welcome to Feed Lens</h1><p class="lede" style="margin-top:10px">Sign in with your university email to get started.</p></div>' +
        '<form id="login-form" class="auth-form">' +
          '<div class="field"><label for="email">University email</label>' +
          '<input id="email" type="email" required placeholder="name@university.edu" autocomplete="email"></div>' +
          '<div class="field" id="code-field" hidden><label for="code">6-digit code</label>' +
          '<input id="code" inputmode="numeric" maxlength="6" placeholder="123456" autocomplete="one-time-code">' +
          '<span class="step-note">Preview mode: any 6 digits will work.</span></div>' +
          '<button class="btn" id="login-btn" type="submit">Send code</button>' +
        '</form>' +
        '<span class="pill-note">Preview sign-in. Sign-in with the university account comes later.</span>' +
        (FL.store.isDemo ? '<button class="link-btn" id="skip" type="button" style="align-self:flex-start">Skip to the dashboard with demo data</button>' : '') +
      '</div></section></div>';

    let sent = false;
    $('#login-form', root).addEventListener('submit', (e) => {
      e.preventDefault();
      if (!sent) {
        sent = true;
        $('#code-field', root).hidden = false;
        $('#login-btn', root).textContent = 'Sign in';
        $('#code', root).focus();
        return;
      }
      const code = $('#code', root).value.trim();
      if (!/^\d{6}$/.test(code)) { $('#code', root).setCustomValidity('Enter 6 digits'); $('#code', root).reportValidity(); return; }
      h.onLogin($('#email', root).value.trim());
    });
    $('#code', root).addEventListener('input', (e) => e.target.setCustomValidity(''));
    const skip = $('#skip', root);
    if (skip) skip.addEventListener('click', h.onSkip);
  }

  function consent(root, h) {
    root.innerHTML =
      '<div class="auth-shell auth">' + authArt() +
      '<section class="auth-pane"><div class="auth-card wide">' + steps(2) +
        '<div><h1>Before you start</h1><p class="lede" style="margin-top:10px">Feed Lens only works with your permission. Please read what it does.</p></div>' +
        '<div class="consent-scroll">' +
          '<div class="consent-block"><h3>' + FL.icon('eye') + 'What Feed Lens records</h3><ul>' +
            '<li>Which Instagram videos you watch and for how long</li>' +
            '<li>Whether you replay, skip, like, comment, save or share them</li>' +
            '<li>Your answers to short check-in questions</li>' +
            '<li>A label for each video: likely AI or likely real</li></ul></div>' +
          '<div class="consent-block"><h3>' + FL.icon('x') + 'What it never records</h3><ul>' +
            '<li>Your Instagram password, messages or private account details</li>' +
            '<li>Video files, or the names of other accounts</li></ul></div>' +
          '<div class="consent-block"><h3>' + FL.icon('lock') + 'Where your data lives</h3><ul>' +
            '<li>Only in this browser. It is not uploaded, sold or shared.</li>' +
            '<li>Only if you switch on the optional detector: a few small pictures of a video are looked at once, on this device, and thrown away. They are never stored or sent anywhere.</li>' +
            '<li>When you log out, everything is deleted. You can also delete it at any time.</li></ul></div>' +
        '</div>' +
        '<form id="consent-form" class="auth-form">' +
          '<label class="check"><input type="checkbox" id="c1"><span>I have read the above and agree that Feed Lens records my viewing behaviour in this browser.</span></label>' +
          '<label class="check"><input type="checkbox" id="c2"><span>I understand that the optional detector, if I switch it on, looks at a few small pictures of videos on this device only. They are never stored or sent.</span></label>' +
          '<div class="two-col">' +
            '<div class="field"><label for="age">Age range <span class="opt">(optional)</span></label><select id="age">' +
              '<option value="">Prefer not to say</option><option>18–24</option><option>25–34</option><option>35–44</option><option>45+</option></select></div>' +
            '<div class="field"><label for="gender">Gender <span class="opt">(optional)</span></label><select id="gender">' +
              '<option value="">Prefer not to say</option><option>Woman</option><option>Man</option><option>Non-binary</option><option>Another description</option></select></div>' +
          '</div>' +
          '<span class="step-note">Age and gender stay in this browser with your other data. They can be removed at any time.</span>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="start" type="submit" disabled>Start using Feed Lens</button>' +
          '<button class="btn-ghost" id="cancel" type="button">Cancel</button></div>' +
        '</form>' +
      '</div></section></div>';

    const c1 = $('#c1', root);
    const c2 = $('#c2', root);
    const update = () => { $('#start', root).disabled = !(c1.checked && c2.checked); };
    c1.addEventListener('change', update);
    c2.addEventListener('change', update);
    $('#consent-form', root).addEventListener('submit', (e) => {
      e.preventDefault();
      if (!(c1.checked && c2.checked)) return;
      h.onAccept({ date: new Date().toISOString(), age: $('#age', root).value, gender: $('#gender', root).value });
    });
    $('#cancel', root).addEventListener('click', h.onCancel);
  }

  // =====================================================================
  // App frame (sidebar + top bar). Built once, then updated.
  // =====================================================================
  const NAV = [
    ['overview', 'Overview', 'overview'],
    ['compare', 'AI vs normal', 'compare'],
    ['timeline', 'Timeline', 'timeline'],
    ['checkins', 'Check-ins', 'checkins'],
    ['privacy', 'Privacy', 'privacy'],
  ];
  const TITLES = {
    overview: ['Overview', 'How AI videos show up in your feed'],
    compare: ['AI vs normal videos', 'How your reactions differ'],
    timeline: ['Timeline', 'What you watched, and when'],
    checkins: ['Check-ins', 'How you felt and what you guessed'],
    privacy: ['Privacy and data', 'You are in control of everything stored here'],
  };

  function shell(root) {
    root.innerHTML =
      '<div class="app">' +
        '<aside class="side">' +
          '<div class="brand">' + FL.logo(30) + '<span>Feed Lens</span></div>' +
          '<div><div class="nav-label" style="margin-bottom:8px">Dashboard</div><nav class="nav" aria-label="Main">' +
            NAV.map((n) => '<a href="#/' + n[0] + '" data-nav="' + n[0] + '">' + FL.icon(n[2]) + '<span>' + n[1] + '</span></a>').join('') +
          '</nav></div>' +
          '<div><div class="nav-label" style="margin-bottom:8px">Donate</div><nav class="nav" aria-label="Mirror Feed"><a href="' + PARTICIPANT_URL + '" target="_blank" rel="noopener">' + FL.icon('doc') + '<span>Mirror Feed</span></a></nav></div>' +
          '<div><div class="nav-label" style="margin-bottom:8px">Research</div><nav class="nav" aria-label="Research"><a href="' + RESEARCH_URL + '" target="_blank" rel="noopener" title="Opens in a new tab. The study server must be running.">' + FL.icon('table') + '<span>Researcher dashboard</span></a></nav></div>' +
          '<div class="side-foot">' +
            '<span class="status on" id="status"><span class="dot"></span><span id="status-text">Tracking on</span></span>' +
            '<div class="user-card"><span class="avatar" id="avatar" data-initial=""></span><div class="user-meta"><span class="user-name" id="user-name"></span><span class="user-line" id="user-line"></span></div></div>' +
            '<button class="btn-ghost" data-action="logout">Log out and delete data</button>' +
          '</div>' +
        '</aside>' +
        '<main class="main">' +
          '<div class="topbar">' +
            '<div class="titles"><div class="accent two-tone"></div><div class="eyebrow" id="page-eyebrow"></div><h1 id="page-title"></h1><p id="page-sub"></p></div>' +
            '<div class="controls">' +
              '<div class="seg" id="range-seg" role="group" aria-label="Time period">' +
                '<button data-action="range" data-value="today">Today</button>' +
                '<button data-action="range" data-value="7d">7 days</button>' +
                '<button data-action="range" data-value="30d">30 days</button>' +
              '</div>' +
              '<button class="icon-btn" id="live-btn" data-action="live" aria-pressed="false"><span class="live-dot"></span>Live demo</button>' +
              '<a class="icon-btn" href="' + PARTICIPANT_URL + '" target="_blank" rel="noopener">Open Mirror Feed</a>' +
              '<div class="menu-wrap"><button class="icon-btn" id="export-btn" data-action="export-menu" aria-haspopup="menu" aria-expanded="false">' + FL.icon('download') + 'Export</button>' +
                '<div class="menu" id="export-menu" role="menu" hidden>' +
                  '<button role="menuitem" data-action="export-pdf">' + FL.icon('doc') + '<span><b>PDF report</b><small>Printable summary with charts</small></span></button>' +
                  '<button role="menuitem" data-action="export-xlsx">' + FL.icon('table') + '<span><b>Excel file</b><small>Summary, every video, by day</small></span></button>' +
                  '<button role="menuitem" data-action="export-json">' + FL.icon('doc') + '<span><b>JSON file</b><small>The same tables, for Python or R</small></span></button>' +
                  '<button role="menuitem" data-action="export-html">' + FL.icon('doc') + '<span><b>HTML file</b><small>The same tables, opens in any browser</small></span></button>' +
                  '<button role="menuitem" data-action="export-mirror">' + FL.icon('doc') + '<span><b>Mirror Feed file</b><small>Summary numbers only, to donate</small></span></button>' +
                '</div></div>' +
              '<button class="icon-btn" id="theme-btn" data-action="theme"></button>' +
            '</div>' +
          '</div>' +
          '<div class="demo-banner" id="demo-banner">' + FL.icon('info') + '<span>This is <b>demo data</b>. The real extension will show your own browsing.</span></div>' +
          '<div class="demo-banner" id="label-banner" hidden></div>' +
          '<div id="view"></div>' +
        '</main>' +
      '</div>';
  }

  function update(root, state) {
    const win = S.windowFor(state.range, Date.now());
    const name = nameFromEmail(state.session && state.session.email);
    $('#page-eyebrow', root).textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#page-title', root).textContent = state.route === 'overview' ? greeting() + ', ' + name : TITLES[state.route][0];
    $('#page-sub', root).textContent = state.route === 'privacy' ? TITLES.privacy[1] : TITLES[state.route][1] + ' · ' + win.name;
    root.querySelectorAll('[data-nav]').forEach((a) => {
      if (a.dataset.nav === state.route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    root.querySelectorAll('#range-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === state.range)));
    const priv = state.route === 'privacy';
    $('#range-seg', root).hidden = priv;
    $('#live-btn', root).hidden = priv || !FL.store.isDemo;
    $('#live-btn', root).setAttribute('aria-pressed', String(state.live));
    const dark = FL.charts.isDark();
    $('#theme-btn', root).innerHTML = FL.icon(dark ? 'sun' : 'moon') + '<span>' + (dark ? 'Light' : 'Dark') + '</span>';
    const on = FL.store.tracking;
    $('#status', root).className = 'status ' + (on ? 'on' : 'off');
    $('#status-text', root).textContent = on ? 'Tracking on' : 'Tracking paused';
    $('#user-name', root).textContent = name;
    $('#user-line', root).textContent = state.session ? state.session.email : '';
    $('#avatar', root).setAttribute('data-initial', name.charAt(0));
    $('#demo-banner', root).hidden = !FL.store.isDemo;
    labelBanner($('#label-banner', root));
  }

  // Says plainly why videos have no AI label: detector off, detector failing, or older videos.
  function labelBanner(el) {
    if (FL.store.isDemo || !FL.detector) { el.hidden = true; return; }
    Promise.all([FL.detector.isOn(), FL.detector.lastResult()]).then(([on, last]) => {
      const unlabelled = FL.store.events.some((e) => e.label === 'unknown');
      let html = '';
      if (!on) {
        html = '<span><b>The AI detector is off, so videos get no AI label.</b> It looks at a few small pictures of each video on this device only. ' +
          '<button class="btn" type="button" data-action="detector-on">Turn on the detector</button> Then refresh Instagram.</span>';
      } else if (last && !last.ok) {
        html = '<span><b>The detector is on, but its last check failed:</b> ' + esc(last.error || 'unknown reason') + '</span>';
      } else if (!last) {
        html = '<span><b>The detector is on and waiting.</b> Refresh Instagram and watch a few videos.</span>';
      } else if (unlabelled) {
        html = '<span><b>The detector is working.</b> Videos watched while it was off or failing stay without a label.</span>';
      }
      el.innerHTML = html ? FL.icon('info') + html : '';
      el.hidden = !html;
    });
  }

  // =====================================================================
  // Overview
  // =====================================================================
  function overview(host, c, animate) {
    if (!c.cur.n) { host.innerHTML = emptyView('No videos in this period', 'Watch some Instagram videos with Feed Lens switched on, or pick a longer period.', true); return; }
    const { cur, prev, win } = c;
    const share = cur.share;
    const level = share == null ? '0%' : share < 0.15 ? 'Light' : share < 0.30 ? 'Moderate' : 'Heavy';
    const ds = S.dailySeries(c.list, win);
    const awards = S.awards(FL.store.events, win.now);
    const streak = S.streak(FL.store.events, win.now);
    const allGuess = S.compute(FL.store.events).guess;

    let heroDelta = '<span class="pill">No earlier period to compare</span>';
    if (share != null && prev.judged >= 10) {
      const d = Math.round((share - prev.share) * 100);
      heroDelta = '<span class="pill">' + FL.icon(d > 0 ? 'up' : d < 0 ? 'down' : 'flat') + Math.abs(d) + ' points ' + (d > 0 ? 'more' : d < 0 ? 'less' : 'unchanged') + ' than ' + win.prevName + '</span>';
    }
    const okPrev = prev.n >= 10;
    const okPrevAi = okPrev && prev.ai.n >= 5;

    // A share needs enough videos behind it, so very small buckets (like today so far) are left off the line.
    const all = S.buckets(c.list, win).filter((x) => x.total > 0);
    const b = all.filter((x) => x.judged >= (win.hourly ? 2 : 6));
    const goal = Math.min(1, allGuess.n / 25);

    host.innerHTML =
      '<div class="stack">' +
      '<section class="card hero-card"><div class="hero-rings">' + FL.rings('var(--real)', 'var(--ai)', 0.30) + '</div>' +
        '<div><div class="hero-eyebrow">' + FL.icon('layers') + 'AI share of your feed · ' + win.name + '</div>' +
        '<div class="hero-figure">' + (share == null ? '0%<span style="font-size:18px;display:block;letter-spacing:0">' + (cur.unsure ? 'No clear result yet' : 'No videos checked by the detector yet') + '</span>' : count(Math.round(share * 100), { suffix: '%' })) + '</div>' + heroDelta +
        '<p class="hero-text">You watched <b>' + fmt.num(cur.n) + '</b> videos. ' +
        (cur.judged
          ? 'The detector judged <b>' + fmt.num(cur.judged) + '</b> of them and labelled <b>' + fmt.num(cur.ai.n) + '</b> as likely AI. ' +
            (cur.unsure ? 'Not sure: ' + fmt.num(cur.unsure) + '. ' : '') + (cur.unknown ? 'Not judged: ' + fmt.num(cur.unknown) + '. ' : '') + 'It can be wrong, so treat labels as estimates.'
          : cur.unsure
            ? 'The detector checked ' + fmt.num(cur.unsure) + ' of them but was not sure. Watch more videos for clear results.'
            : 'None of them has an AI or normal label yet. Switch on the detector in <b>Privacy and data</b>.') +
        '</p></div>' +
        '<div class="hero-right"><div id="hero-gauge"></div><div id="hero-bar"></div></div></section>' +
      '<div class="grid-tiles">' +
        tile({ icon: 'video', tone: '', label: 'Videos watched', value: count(cur.n, { num: true }), sparkId: 'sp-videos',
          delta: deltaPill(cur.n, okPrev ? prev.n : null, 'pct'), sub: cur.ai.n + ' AI · ' + cur.real.n + ' normal' + (cur.n > cur.judged ? ' · ' + (cur.n - cur.judged) + ' no label' : '') }) +
        tile({ icon: 'timeline', tone: 'ai', label: 'Avg. watch time, AI videos', value: cur.judged ? count(cur.ai.watch, { dec: 1, suffix: 's' }) : '0s', sparkId: 'sp-watch',
          delta: deltaPill(cur.ai.watch, okPrevAi ? prev.ai.watch : null, 'pct'), sub: cur.judged ? 'vs <b>' + fmt.sec(cur.real.watch) + '</b> on normal videos' : 'No videos checked yet' }) +
        tile({ icon: 'skip', tone: 'ai', label: 'Skipped in under 3 s, AI videos', value: cur.judged ? count(cur.ai.skip == null ? null : cur.ai.skip * 100, { suffix: '%' }) : '0%', sparkId: 'sp-skip',
          delta: deltaPill(cur.ai.skip, okPrevAi ? prev.ai.skip : null, 'pts'), sub: cur.judged ? 'vs <b>' + fmt.pct(cur.real.skip) + '</b> for normal videos' : 'No videos checked yet' }) +
        tile({ icon: 'smile', tone: 'ai', label: 'Mood after AI videos',
          value: cur.ai.moodN >= 3 ? count(cur.ai.mood, { dec: 1 }) + '<small> / 5</small>' : '<small>No answers yet</small>', sparkId: 'sp-mood',
          delta: cur.ai.moodN >= 3 && prev.ai.moodN >= 3 ? deltaPill(cur.ai.mood, prev.ai.mood, 'abs') : '<span class="pill">Needs more check-ins</span>',
          sub: cur.real.moodN >= 3 ? 'vs <b>' + fmt.one(cur.real.mood) + ' / 5</b> after normal videos' : 'Not enough check-ins yet' }) +
      '</div>' +
      '<div class="grid-2 wide-left">' +
        '<section class="card"><div class="card-head"><div><h3>What stands out</h3><p>A plain-language summary of this period.</p></div></div>' +
          '<ul class="insights" id="insights"></ul>' +
          '<p class="caveat">These are patterns in your own browsing. They do not prove that AI videos cause anything.</p></section>' +
        '<section class="card"><div class="card-head"><div><h3>Your progress</h3><p>Small goals that build up as you use Feed Lens.</p></div></div>' +
          '<div class="progress-top"><div class="streak"><div class="streak-num">' + FL.icon('flame') + count(streak, {}) + '</div><div class="streak-lbl">day streak</div></div>' +
          '<div class="goal"><div class="goal-row"><span>Check-ins answered</span><b>' + Math.min(allGuess.n, 25) + ' / 25</b></div>' +
          '<div class="goal-track"><div class="goal-fill" id="goal-fill" style="width:0"></div></div></div></div>' +
          '<div class="awards">' + awards.map((a) =>
            '<div class="award ' + (a.done ? '' : 'locked') + '"><span class="medal">' + FL.icon(a.done ? a.icon : 'lock') + '</span><div><div class="award-name">' + a.name + '</div>' +
            '<div class="award-desc">' + (a.done ? a.desc : a.progress) + '</div></div></div>').join('') + '</div></section>' +
      '</div>' +
      (cur.judged ? '<div class="grid-2">' +
        chartCard('share', win.hourly ? 'AI share by hour' : 'AI share by day', 'Share of videos labelled likely AI') +
        chartCard('react', 'Reactions compared', 'Avg. watched is the average share of a video you watch. Skipped early means you left within 3 seconds.') +
      '</div>' : '') +
      chartCard('heat', 'When you watch', 'Darker squares mean more videos. Hover a square to see how many were labelled AI.') +
      '</div>';

    FL.charts.gauge($('#hero-gauge'), { value: (share || 0) / 0.6, display: level, sub: 'AI exposure', color: AI, maxLabel: '60%+', label: 'AI exposure: ' + level, animate: animate });
    FL.charts.proportion($('#hero-bar'), [
      { name: 'Normal', color: REAL, value: cur.real.n },
      { name: 'AI', color: AI, value: cur.ai.n },
    ].concat(cur.unsure ? [{ name: 'Not sure', color: 'var(--text-muted)', value: cur.unsure }] : [],
      cur.unknown ? [{ name: 'Not judged', color: 'var(--axis)', value: cur.unknown }] : []));
    $('#sp-videos').appendChild(FL.charts.spark(ds.videos, 'var(--text-2)'));
    $('#sp-watch').appendChild(FL.charts.spark(ds.aiWatch, AI));
    $('#sp-skip').appendChild(FL.charts.spark(ds.aiSkip, AI));
    $('#sp-mood').appendChild(FL.charts.spark(ds.aiMood, AI));
    requestAnimationFrame(() => { const g = $('#goal-fill'); if (g) g.style.width = goal * 100 + '%'; });
    $('#insights').innerHTML = S.insights(cur, prev, win, c.list).map((i) => '<li><span class="ico">' + FL.icon(i.icon) + '</span><span>' + i.html + '</span></li>').join('');

    if (cur.judged) {
    FL.charts.line($('#share-chart'), {
      series: [{ name: 'AI share', color: AI, points: b.map((x) => ({ y: x.share })) }],
      xLabels: b.map((x) => x.label),
      tips: b.map((x) => x.tip + ' · ' + x.total + ' videos'),
      yFmt: (v) => fmt.pct(v),
      valFmt: (v) => fmt.pct(v),
      label: 'AI share of videos over time',
    });
    FL.charts.table($('#share-table'), [win.hourly ? 'Hour' : 'Day', 'Videos', 'AI videos', 'AI share'], all.map((x) => [x.label, x.total, x.ai, fmt.pct(x.share)]));

    const react = [
      ['Avg. watched', cur.real.completion, cur.ai.completion],
      ['Skipped early', cur.real.skip, cur.ai.skip],
      ['Any reaction', cur.real.any, cur.ai.any],
    ];
    FL.charts.columns($('#react-chart'), {
      cats: react.map((r) => r[0]),
      series: [
        { name: 'Normal videos', color: REAL, values: react.map((r) => r[1] || 0) },
        { name: 'AI videos', color: AI, values: react.map((r) => r[2] || 0) },
      ],
      yMax: 1, yFmt: (v) => fmt.pct(v), valFmt: (v) => fmt.pct(v, 1), labelWidth: 76, label: 'Reactions to normal and AI videos',
    });
    FL.charts.table($('#react-table'), ['Measure', 'Normal', 'AI'], react.map((r) => [r[0], fmt.pct(r[1], 1), fmt.pct(r[2], 1)]));
    }

    FL.charts.heatmap($('#heat-chart'), { rows: S.DOW, cells: S.heat(c.list), label: 'Videos watched by weekday and hour' });
    const hot = [];
    S.heat(c.list).forEach((row, r) => row.forEach((cell, h) => { if (cell.total) hot.push([S.DOW[r] + ' ' + String(h).padStart(2, '0') + ':00', cell.total, cell.ai]); }));
    FL.charts.table($('#heat-table'), ['Weekday and hour', 'Videos', 'Labelled AI'], hot);
  }

  // =====================================================================
  // AI vs normal
  // =====================================================================
  function compare(host, c) {
    if (!c.cur.n) { host.innerHTML = emptyView('No videos in this period', 'Pick a longer period to compare AI and normal videos.', true); return; }
    if (!c.cur.judged) { host.innerHTML = emptyView('No labelled videos in this period', 'Pick a longer period to compare AI and normal videos.', false, 'None of these videos has an AI or normal label. Switch on the detector in Privacy and data, then watch some videos.'); return; }
    const a = c.cur.ai;
    const r = c.cur.real;
    const row = (name, rv, av, diff) => '<tr><td class="strong">' + name + '</td><td class="num">' + rv + '</td><td class="num">' + av + '</td><td class="num">' + diff + '</td></tr>';
    const rateRow = (name, key) => row(name, fmt.pct(r[key], 1), fmt.pct(a[key], 1), r[key] == null || a[key] == null ? '–' : signedPts(a[key] - r[key]));
    const bins = S.watchBins(c.list);
    const sideCard = (tone, title, icon, s) =>
      '<section class="side-card ' + tone + '"><div class="who"><span class="chip-icon ' + tone + '">' + FL.icon(icon) + '</span>' + title + '</div>' +
      '<div class="big">' + count(s.watch, { dec: 1, suffix: 's' }) + '</div><div class="cap">average watch time · ' + fmt.num(s.n) + ' videos</div>' +
      '<div class="mini"><div><b>' + fmt.pct(s.completion) + '</b><span>of video watched</span></div><div><b>' + fmt.pct(s.skip) + '</b><span>skipped early</span></div><div><b>' + fmt.pct(s.any, 1) + '</b><span>any reaction</span></div></div></section>';

    host.innerHTML =
      '<div class="stack">' +
      '<div class="versus">' + sideCard('real', 'Normal videos', 'video', r) + sideCard('ai', 'AI videos', 'bolt', a) + '</div>' +
      '<section class="card"><div class="card-head"><div><h3>Side by side</h3><p>Every measure for videos labelled normal and videos labelled likely AI.</p></div></div>' +
        '<div class="table-host"><table class="data"><thead><tr><th>Measure</th>' +
          '<th class="num">' + keyDot(REAL) + 'Normal</th><th class="num">' + keyDot(AI) + 'AI</th><th class="num">Difference</th></tr></thead><tbody>' +
          row('Videos', fmt.num(r.n), fmt.num(a.n), '') +
          row('Average watch time', fmt.sec(r.watch), fmt.sec(a.watch), r.watch && a.watch ? signedPct(a.watch / r.watch - 1) : '–') +
          rateRow('Share of video watched', 'completion') +
          rateRow('Skipped in under 3s', 'skip') +
          rateRow('Replayed', 'replays') +
          rateRow('Liked', 'like') +
          rateRow('Commented', 'comment') +
          rateRow('Saved', 'save') +
          rateRow('Shared', 'share') +
          rateRow('Any reaction', 'any') +
        '</tbody></table></div></section>' +
      '<div class="grid-2">' +
        chartCard('bins', 'How long you watch', 'Share of videos by how many seconds you watched.') +
        chartCard('rates', 'Reactions', 'Share of videos you liked, commented on, saved or shared.') +
      '</div>' +
      '<section class="card"><div class="card-head"><div><h3>Patterns, not proof</h3></div></div>' +
        '<p style="color:var(--text-2);font-size:14px;max-width:70ch">Differences here can come from many things: the topic of a video, the time of day, or how long the clip is. ' +
        'Labels also come from an automatic detector that makes mistakes, and videos marked not sure or not judged are left out here. Use these numbers to notice your habits, not to conclude that AI videos change how you feel.</p></section>' +
      '</div>';

    FL.charts.columns($('#bins-chart'), {
      cats: bins.labels,
      series: [
        { name: 'Normal videos', color: REAL, values: bins.real },
        { name: 'AI videos', color: AI, values: bins.ai },
      ],
      yFmt: (v) => fmt.pct(v), valFmt: (v) => fmt.pct(v, 1), labelWidth: 52, label: 'Watch time distribution',
    });
    FL.charts.table($('#bins-table'), ['Watch time', 'Normal', 'AI'], bins.labels.map((l, i) => [l, fmt.pct(bins.real[i], 1), fmt.pct(bins.ai[i], 1)]));

    const rates = [['Liked', 'like'], ['Commented', 'comment'], ['Saved', 'save'], ['Shared', 'share']];
    FL.charts.columns($('#rates-chart'), {
      cats: rates.map((x) => x[0]),
      series: [
        { name: 'Normal videos', color: REAL, values: rates.map((x) => r[x[1]] || 0) },
        { name: 'AI videos', color: AI, values: rates.map((x) => a[x[1]] || 0) },
      ],
      yFmt: (v) => fmt.pct(v), valFmt: (v) => fmt.pct(v, 1), labelWidth: 52, label: 'Reaction rates',
    });
    FL.charts.table($('#rates-table'), ['Reaction', 'Normal', 'AI'], rates.map((x) => [x[0], fmt.pct(r[x[1]], 1), fmt.pct(a[x[1]], 1)]));
  }

  // =====================================================================
  // Timeline
  // =====================================================================
  function timeline(host, c) {
    if (!c.cur.n) { host.innerHTML = emptyView('No videos in this period', 'Pick a longer period, or load demo data.', true); return; }
    const b = S.buckets(c.list, c.win);
    const recent = c.list.slice(-12).reverse();
    const when = (ts) => new Date(ts).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const reactions = (e) => {
      const out = [];
      if (e.liked) out.push('Liked');
      if (e.commented) out.push('Commented');
      if (e.saved) out.push('Saved');
      if (e.shared) out.push('Shared');
      if (e.replays) out.push('Replayed');
      return out.length ? '<span class="chips">' + out.map((x) => '<span class="chip">' + x + '</span>').join('') + '</span>' : '<span style="color:var(--text-muted)">None</span>';
    };

    host.innerHTML =
      '<div class="stack">' +
      chartCard('daily', c.win.hourly ? 'Videos per hour' : 'Videos per day', 'Normal, AI-labelled and unlabelled videos stacked together.') +
      '<section class="card"><div class="card-head"><div><h3>Latest videos</h3><p>The most recent ' + recent.length + ' in this period' + (FL.store.isDemo ? '. Switch on Live demo to watch new ones arrive.' : '.') + '</p></div></div>' +
        '<div class="table-host"><table class="data"><thead><tr><th>When</th><th>Label</th><th class="num">Confidence</th><th>Watched</th><th>Reactions</th></tr></thead><tbody>' +
        recent.map((e) =>
          '<tr' + (e.fresh ? ' class="fresh"' : '') + '><td class="strong">' + when(e.ts) + '</td>' +
          '<td><span class="badge ' + e.label + '"><i></i>' + FL.labelName(e.label) + '</span></td>' +
          '<td class="num">' + fmt.pct(e.confidence) + '</td>' +
          '<td><span class="meter"><span style="width:' + Math.round(Math.min(1, e.watchSec / e.durationSec) * 100) + '%"></span></span>' + Math.min(e.watchSec, e.durationSec).toFixed(1) + 's of ' + e.durationSec + 's</td>' +
          '<td>' + reactions(e) + '</td></tr>').join('') +
        '</tbody></table></div></section>' +
      '</div>';
    recent.forEach((e) => { e.fresh = false; });

    FL.charts.columns($('#daily-chart'), {
      cats: b.map((x) => x.label), tips: b.map((x) => x.tip),
      series: [
        { name: 'Normal videos', color: REAL, values: b.map((x) => x.real) },
        { name: 'AI videos', color: AI, values: b.map((x) => x.ai) },
      ].concat(b.some((x) => x.other) ? [{ name: 'No label', color: 'var(--axis)', values: b.map((x) => x.other) }] : []),
      stacked: true, yFmt: (v) => String(v), valFmt: (v) => String(v), labelWidth: 56, label: 'Videos watched over time',
    });
    FL.charts.table($('#daily-table'), [c.win.hourly ? 'Hour' : 'Day', 'Normal', 'AI', 'No label', 'Total'], b.map((x) => [x.label, x.real, x.ai, x.other, x.total]));
  }

  // =====================================================================
  // Check-ins
  // =====================================================================
  function checkins(host, c, animate) {
    const g = c.cur.guess;
    if (!g.n) {
      host.innerHTML = emptyView('No check-ins in this period', 'Short questions appear after about one in eight videos. Pick a longer period or load demo data.', true,
        'Check-in questions are off unless you switch them on in Privacy and data. They then appear after about one video in eight.');
      return;
    }
    const spotted = g.aiAsAi + g.aiAsReal ? g.aiAsAi / (g.aiAsAi + g.aiAsReal) : null;
    const md = S.moodDist(c.list);

    host.innerHTML =
      '<div class="stack">' +
      '<div class="grid-tiles">' +
        tile({ icon: 'checkins', tone: '', label: 'Check-ins answered', value: count(g.n, { num: true }), sub: 'in ' + c.win.name }) +
        tile({ icon: 'smile', tone: 'ai', label: 'Mood after AI videos', value: c.cur.ai.moodN ? count(c.cur.ai.mood, { dec: 1 }) + '<small> / 5</small>' : '–', sub: c.cur.ai.moodN + (c.cur.ai.moodN === 1 ? ' answer' : ' answers') + ', scale 1 to 5' }) +
        tile({ icon: 'smile', tone: 'real', label: 'Mood after normal videos', value: c.cur.real.moodN ? count(c.cur.real.mood, { dec: 1 }) + '<small> / 5</small>' : '–', sub: c.cur.real.moodN + (c.cur.real.moodN === 1 ? ' answer' : ' answers') + ', scale 1 to 5' }) +
        tile({ icon: 'target', tone: 'ai', label: 'AI videos you recognised', value: spotted == null ? '–' : count(spotted * 100, { suffix: '%' }), sub: 'of ' + (g.aiAsAi + g.aiAsReal) + ' labelled AI' }) +
      '</div>' +
      '<div class="grid-2">' +
        chartCard('mood', 'How you felt', 'Share of check-ins at each mood level. 1 is very low, 5 is very good.') +
        '<section class="card"><div class="card-head"><div><h3>Your guesses vs the detector</h3><p>What you said compared with the label the detector gave.</p></div></div>' +
          '<div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap"><div id="spot-ring"></div>' +
          '<div class="conf" style="flex:1;min-width:230px">' +
            '<div class="h"></div><div class="h">You said AI</div><div class="h">You said real</div>' +
            '<div class="r">Detector: AI</div><div class="ok"><div class="big">' + g.aiAsAi + '</div><div class="sm">recognised</div></div><div><div class="big">' + g.aiAsReal + '</div><div class="sm">missed</div></div>' +
            '<div class="r">Detector: real</div><div><div class="big">' + g.realAsAi + '</div><div class="sm">false alarm</div></div><div class="ok"><div class="big">' + g.realAsReal + '</div><div class="sm">correct</div></div>' +
          '</div></div>' +
          '<p class="caveat">The detector is not always right either, so "missed" and "false alarm" are relative to its label.</p></section>' +
      '</div></div>';

    FL.charts.ring($('#spot-ring'), { value: spotted || 0, display: spotted == null ? '–' : fmt.pct(spotted), sub: 'recognised', color: AI, label: 'Share of AI videos you recognised', animate: animate });
    const cats = ['1', '2', '3', '4', '5'];
    FL.charts.columns($('#mood-chart'), {
      cats: cats, tips: cats.map((x) => 'Mood ' + x),
      series: [
        { name: 'After normal videos', color: REAL, values: md.real },
        { name: 'After AI videos', color: AI, values: md.ai },
      ],
      yFmt: (v) => fmt.pct(v), valFmt: (v) => fmt.pct(v, 0), labelWidth: 24, label: 'Mood after normal and AI videos',
    });
    FL.charts.table($('#mood-table'), ['Mood', 'After normal', 'After AI'], cats.map((x, i) => [x, fmt.pct(md.real[i], 0), fmt.pct(md.ai[i], 0)]));
  }

  // =====================================================================
  // Privacy
  // =====================================================================
  function privacy(host, state) {
    const n = FL.store.events.length;
    const cn = state.consent || {};
    const given = cn.date ? new Date(cn.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '–';
    const yes = (t) => '<li class="yes">' + FL.icon('check') + '<span>' + t + '</span></li>';
    const no = (t) => '<li class="no">' + FL.icon('x') + '<span>' + t + '</span></li>';

    host.innerHTML =
      '<div class="stack" style="max-width:900px">' +
      '<div class="grid-2">' +
        '<section class="card"><div class="card-head"><div><h3>What Feed Lens stores</h3></div></div><ul class="list-plain">' +
          yes('Videos you watch, and how long') + yes('Your reactions: likes, comments, saves, shares') + yes('Your check-in answers, if you switch the questions on') + yes('The AI label for each video') +
        '</ul></section>' +
        '<section class="card"><div class="card-head"><div><h3>What it never stores</h3></div></div><ul class="list-plain">' +
          no('Passwords, messages or private account details') + no('Video files') + no('Names of other accounts') + no('Anything on a server: pictures are looked at on this device and never sent') +
        '</ul></section>' +
      '</div>' +
      '<section class="card" id="detector-card">' +
        '<div class="setting"><div><h4>Detect AI videos on this device (experimental)</h4><p>While you watch, Feed Lens looks at a few small pictures of the video inside this browser and estimates whether it is AI-made. The pictures are not saved and never leave this device. It was trained and tested on public research videos, not on Instagram, so labels are estimates and can be wrong. Off by default.</p></div>' +
          '<button class="switch" role="switch" id="det-switch" aria-label="Detect AI videos on this device" aria-checked="false" data-action="detector-toggle"' + (FL.detector && FL.detector.available() ? '' : ' disabled') + '></button></div>' +
      '</section>' +
      '<section class="card" id="checkin-card">' +
        '<div class="setting"><div><h4>Check-in questions</h4><p>After about one video in eight, Instagram shows two short questions: how you feel (1 to 5) and whether you think the video was AI-made. You can always skip. The answers stay in this browser. Off by default.</p></div>' +
          '<button class="switch" role="switch" id="ci-switch" aria-label="Check-in questions" aria-checked="false" data-action="checkins-toggle"' + (FL.checkins && FL.checkins.available() ? '' : ' disabled') + '></button></div>' +
      '</section>' +
      '<section class="card" id="examples-card">' +
        '<div class="setting"><div><h4>Collect examples to train the AI detector</h4><p id="ex-text">A small panel appears on Instagram. Tap <b>AI</b> or <b>Real</b> on the video you are watching and Feed Lens saves 8 small frames of it, on this device only. Off by default.</p></div>' +
          '<button class="switch" role="switch" id="ex-switch" aria-label="Collect examples" aria-checked="false" data-action="examples-toggle"' + (FL.examples && FL.examples.available() ? '' : ' disabled') + '></button></div>' +
        '<div class="setting" id="ex-row"><div><h4>Saved examples</h4><p id="ex-counts">' + (FL.examples && FL.examples.available() ? 'Loading...' : 'Only in the installed extension.') + '</p></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn-ghost" data-action="examples-download">Download (zip)</button><button class="btn-ghost" data-action="examples-delete">Delete examples</button></div></div>' +
      '</section>' +
      '<section class="card">' +
        '<div class="setting"><div><h4>Tracking</h4><p>Pause to stop recording. Nothing is saved while it is paused.</p></div>' +
          '<button class="switch" role="switch" aria-label="Tracking" aria-checked="' + FL.store.tracking + '" data-action="tracking"></button></div>' +
        '<div class="setting"><div><h4>Stored in this browser</h4><p>' + fmt.num(n) + ' videos, about ' + FL.store.sizeKB() + ' KB. It stays on this device.</p></div>' +
          (state.confirmDelete ? '' : '<button class="btn-ghost" data-action="delete-ask">Delete all data now</button>') + '</div>' +
        (state.confirmDelete
          ? '<div class="confirm-box"><div><b>Delete all ' + fmt.num(n) + ' videos?</b> This cannot be undone.</div><div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button class="btn btn-danger" data-action="delete-now">Yes, delete everything</button><button class="btn-ghost" data-action="delete-cancel">Cancel</button></div></div>'
          : '') +
        '<div class="setting"><div><h4>Automatic deletion</h4><p>When you log out, all recorded data is deleted from this browser.</p></div>' +
          '<button class="btn-ghost" data-action="logout">Log out now</button></div>' +
        '<div class="setting"><div><h4>Your consent</h4><p>Given on ' + esc(given) + '. Age range: ' + esc(cn.age || 'not shared') + '. Gender: ' + esc(cn.gender || 'not shared') +
          '. Logging out withdraws your consent.</p></div></div>' +
        (FL.store.isDemo ? '<div class="setting"><div><h4>Demo data</h4><p>Reload the example videos used in this preview.</p></div><button class="btn-ghost" data-action="reload-demo">Reload demo data</button></div>' : '') +
      '</section></div>';
    fillExamples(host);
  }

  // Fills in the switch and the counts of the "collect examples" card.
  function fillExamples(host) {
    if (!FL.examples || !FL.examples.available()) return;
    FL.examples.isOn().then((on) => { const s = host.querySelector('#ex-switch'); if (s) s.setAttribute('aria-checked', String(on)); });
    FL.checkins.isOn().then((on) => { const s = host.querySelector('#ci-switch'); if (s) s.setAttribute('aria-checked', String(on)); });
    FL.detector.isOn().then((on) => { const s = host.querySelector('#det-switch'); if (s) s.setAttribute('aria-checked', String(on)); });
    FL.examples.counts().then((c) => {
      const t = host.querySelector('#ex-counts');
      if (t) t.textContent = c.ai + ' AI and ' + c.real + ' real examples (' + c.frames + ' frames). They are deleted when you log out, so download first.';
    });
  }

  // =====================================================================
  // Numbers that count up when a page opens
  // =====================================================================
  function countUp(host) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    host.querySelectorAll('[data-count]').forEach((el) => {
      const end = parseFloat(el.dataset.count);
      const dec = parseInt(el.dataset.dec || '0', 10);
      const suffix = el.dataset.suffix || '';
      const grouped = el.dataset.fmt === 'num';
      const finalText = el.textContent;
      const t0 = performance.now();
      const step = (now) => {
        const f = Math.min(1, (now - t0) / 850);
        const v = end * (1 - Math.pow(1 - f, 3));
        el.textContent = (grouped ? Math.round(v).toLocaleString('en-GB') : v.toFixed(dec)) + suffix;
        if (f < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      // Browsers pause animations in background tabs, so always land on the real value.
      setTimeout(() => { el.textContent = finalText; }, 1100);
    });
  }

  // =====================================================================
  function render(root, state, animate) {
    const host = $('#view', root);
    const c = context(state);
    FL.charts.hideTip();
    host.classList.toggle('enter', !!animate);
    if (state.route === 'privacy') privacy(host, state);
    else if (state.route === 'compare') compare(host, c);
    else if (state.route === 'timeline') timeline(host, c);
    else if (state.route === 'checkins') checkins(host, c, animate);
    else overview(host, c, animate);
    if (animate) countUp(host);
  }

  FL.views = { login: login, consent: consent, shell: shell, update: update, render: render };
})();
