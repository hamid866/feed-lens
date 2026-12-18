// Runs on instagram.com. It watches which videos are on screen, how long they play and how the student reacts.
// It sends only numbers and true/false flags to the background worker. It never reads captions, usernames or video files.
(function () {
  if (window.__feedLensTracker) return;
  window.__feedLensTracker = true;

  const MIN_VISIBLE = 0.6;   // share of the video that must be on screen to count as "watching"
  const MIN_WATCH_MS = 700;  // shorter looks are ignored
  const TICK_MS = 250;
  const FRAME_AT_MS = [250, 750, 1750, 3250];   // watching time at which the detector's frames are taken
  const ASK_CHANCE = 1 / 8;  // check-ins: about one video in eight ...
  const ASK_GAP_MS = 60000;  // ... and never more than once a minute

  // Names of Instagram's buttons, in English and German (lower case).
  const REACTIONS = {
    liked: ['like', 'gefällt mir'],
    commented: ['comment', 'kommentieren', 'kommentar'],
    saved: ['save', 'speichern'],
    shared: ['share', 'teilen'],
  };

  let active = false;           // true only while the student is signed in, has consented and tracking is on
  let detecting = false;        // true only while the student has switched on the on-device detector in the dashboard
  let collecting = false;       // true only while the student has switched on "collect examples" in the dashboard
  let asking = false;           // true only while the student has switched on check-in questions in the dashboard
  const views = new Map();      // <video> element -> what we know about the current look at it
  let badge = null, badgeTxt = null, seenCount = 0, lastReason = '';

  // ---------- Is recording allowed? ----------
  function setActive(value) {
    if (value === active) return;
    active = value;
    if (!active) { views.clear(); closeCheckin(); }   // anything half-recorded is thrown away, not saved
    else rescan();
    updateBadge();
    updatePanel();
  }
  function setCollecting(value) {
    collecting = !!value;
    updatePanel();
  }
  try {
    chrome.storage.local.get(['fl_state', 'fl_examples', 'fl_detector', 'fl_checkins']).then((r) => {
      setCollecting(!!(r.fl_examples && r.fl_examples.collect));
      detecting = !!(r.fl_detector && r.fl_detector.enabled);
      asking = !!(r.fl_checkins && r.fl_checkins.enabled);
      setActive(!!(r.fl_state && r.fl_state.active));
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.fl_examples) setCollecting(!!(changes.fl_examples.newValue && changes.fl_examples.newValue.collect));
      if (changes.fl_detector) detecting = !!(changes.fl_detector.newValue && changes.fl_detector.newValue.enabled);
      if (changes.fl_checkins) { asking = !!(changes.fl_checkins.newValue && changes.fl_checkins.newValue.enabled); if (!asking) closeCheckin(); }
      if (changes.fl_state) setActive(!!(changes.fl_state.newValue && changes.fl_state.newValue.active));
    });
  } catch (e) { /* extension was reloaded; this page needs a refresh */ }

  // ---------- A small visible indicator, so recording is never hidden ----------
  function updateBadge() {
    if (!active) { if (badge) { badge.remove(); badge = null; badgeTxt = null; } return; }
    if (badge) return;
    badge = document.createElement('div');
    const shadow = badge.attachShadow({ mode: 'closed' });
    shadow.innerHTML =
      '<style>' +
      '.pill{position:fixed;left:14px;bottom:14px;z-index:2147483647;display:flex;align-items:center;gap:8px;' +
      'font:600 12px system-ui,-apple-system,sans-serif;color:#fff;background:#10151b;padding:7px 12px;border-radius:99px;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.35);opacity:.92;pointer-events:none}' +
      '.dot{width:8px;height:8px;border-radius:50%;background:#2fc02f}' +
      '</style><div class="pill"><span class="dot"></span><span class="txt">Feed Lens v0.3 is recording</span></div>';
    badgeTxt = shadow.querySelector('.txt');
    document.documentElement.appendChild(badge);
  }


  // ---------- Tap panel: "AI" / "Real" examples to train and test the detector ----------
  // Only visible while collecting is on. A tap saves a few small frames of the video that is most on screen.
  // The frames stay in the extension on this device. Nothing is read from the page except the picture itself.
  const FRAMES_PER_EXAMPLE = 8;
  const FRAME_GAP_MS = 450;
  const MAX_SIDE = 512;
  let panel = null, panelNote = null, busy = false;

  function updatePanel() {
    if (!(active && collecting)) { if (panel) { panel.remove(); panel = null; panelNote = null; } return; }
    if (panel) return;
    panel = document.createElement('div');
    const shadow = panel.attachShadow({ mode: 'closed' });
    shadow.innerHTML =
      '<style>' +
      '.box{position:fixed;right:14px;bottom:14px;z-index:2147483647;font:600 12px system-ui,-apple-system,sans-serif;color:#fff;' +
      'background:#10151b;border-radius:16px;padding:10px 12px;box-shadow:0 8px 26px rgba(0,0,0,.4);width:190px}' +
      '.t{opacity:.75;font-weight:500;margin-bottom:8px;line-height:1.35}' +
      '.row{display:flex;gap:8px}' +
      'button{flex:1;border:0;border-radius:10px;padding:9px 0;font:700 13px system-ui;cursor:pointer;color:#fff}' +
      'button.ai{background:#e2602d}button.real{background:#3987e5}button:disabled{opacity:.45;cursor:default}' +
      '.n{margin-top:8px;opacity:.85;min-height:16px}' +
      '</style><div class="box"><div class="t">Is the video on screen AI-made?</div>' +
      '<div class="row"><button class="ai" data-l="ai">AI</button><button class="real" data-l="real">Real</button></div><div class="n"></div></div>';
    panelNote = shadow.querySelector('.n');
    shadow.querySelectorAll('button').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      saveExample(b.getAttribute('data-l'), shadow);
    }));
    document.documentElement.appendChild(panel);
  }

  // The video most on screen right now.
  function mainVideo() {
    let best = null, bestShown = 0;
    document.querySelectorAll('video').forEach((v) => {
      const r = v.getBoundingClientRect();
      const shown = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
      if (shown > bestShown) { best = v; bestShown = shown; }
    });
    return best;
  }
  function grab(video) {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);       // throws if the page marks the video as protected
  }
  // A small picture for the on-device detector. It stays in memory, is looked at once by the detector and is dropped.
  function grabSmall(video) {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, 320 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);        // throws if the page marks the video as protected
  }
  async function saveExample(label, shadow) {
    if (busy) return;
    const video = mainVideo();
    if (!video) { panelNote.textContent = 'No video on screen.'; return; }
    busy = true;
    shadow.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const frames = [];
    try {
      for (let i = 0; i < FRAMES_PER_EXAMPLE; i++) {
        const frame = grab(video);
        if (frame) frames.push(frame);
        panelNote.textContent = 'Saving ' + (i + 1) + ' of ' + FRAMES_PER_EXAMPLE + '...';
        await new Promise((r) => setTimeout(r, FRAME_GAP_MS));
      }
    } catch (e) { frames.length = 0; panelNote.textContent = 'This video is protected, skipped.'; }
    if (frames.length) {
      try {
        const reply = await chrome.runtime.sendMessage({ type: 'fl:example', example: { ts: Date.now(), label: label, frames: frames } });
        panelNote.textContent = reply && reply.ok ? 'Saved as ' + (label === 'ai' ? 'AI' : 'Real') + '. Total: ' + reply.counts.ai + ' AI, ' + reply.counts.real + ' Real' : 'Not saved.';
      } catch (e) { panelNote.textContent = 'Not saved (reload this page).'; }
    }
    shadow.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    busy = false;
  }

  // ---------- Following each video ----------
  const io = new IntersectionObserver((entries) => {
    if (!active) return;
    entries.forEach((entry) => {
      const video = entry.target;
      const view = views.get(video);
      const visible = entry.intersectionRatio >= MIN_VISIBLE;
      if (visible && !view) {
        views.set(video, {
          startedAt: Date.now(), watchMs: 0, replays: 0, lastTime: video.currentTime || 0, ratio: entry.intersectionRatio,
          liked: false, commented: false, saved: false, shared: false,
          frames: [], protectedVideo: false,
        });
      } else if (visible && view) {
        view.ratio = entry.intersectionRatio;
      } else if (!visible && view) {
        finish(video);
      }
    });
  }, { threshold: [0, 0.3, 0.6, 0.8, 1] });

  const known = new WeakSet();
  function track(video) {
    if (known.has(video)) return;
    known.add(video);
    io.observe(video);
    video.addEventListener('dblclick', () => { const v = views.get(video); if (v) v.liked = true; }); // double-tap to like
  }
  function rescan() {
    document.querySelectorAll('video').forEach((video) => { track(video); io.unobserve(video); io.observe(video); });
  }

  // Count playing time and loops. Runs four times a second.
  setInterval(() => {
    if (!active || document.visibilityState !== 'visible') return;
    views.forEach((view, video) => {
      if (!video.isConnected) { finish(video); return; }
      if (!video.paused && !video.ended && video.readyState >= 2) view.watchMs += TICK_MS;
      const duration = video.duration;
      const time = video.currentTime;
      if (isFinite(duration) && duration > 0 && view.lastTime > duration * 0.8 && time < duration * 0.25) view.replays++;
      view.lastTime = time;
      // While the detector is on: small frames early, so videos that are skipped quickly can be judged too.
      if (detecting && !view.protectedVideo && view.frames.length < FRAME_AT_MS.length && view.watchMs >= FRAME_AT_MS[view.frames.length]) {
        try { const f = grabSmall(video); if (f) view.frames.push(f); } catch (e) { view.protectedVideo = true; view.frames = []; }
      }
    });
  }, TICK_MS);

  // A look at a video is over: send it, if it was long enough.
  function finish(video) {
    const view = views.get(video);
    views.delete(video);
    if (!view || !active) return;
    const duration = video.duration;
    if (!isFinite(duration) || duration <= 0 || view.watchMs < MIN_WATCH_MS) return;
    const base = {
      ts: view.startedAt,
      durationSec: duration,
      watchSec: view.watchMs / 1000,
      replays: view.replays,
      liked: view.liked,
      commented: view.commented,
      saved: view.saved,
      shared: view.shared,
    };
    const frames = view.frames;
    view.frames = [];
    // No label is ever made up: a video the detector could not judge is stored as "unknown".
    const unknown = (reason) => { lastReason = reason; return Object.assign({}, base, { label: 'unknown', confidence: null, labelSource: 'none' }); };
    if (!detecting) { send(unknown('detector off')); return; }
    if (frames.length < 2) { send(unknown(view.protectedVideo ? 'video protected' : 'only ' + frames.length + ' frame(s)')); return; }
    // Ask the detector (in this extension's offscreen page).
    let p;
    try { p = chrome.runtime.sendMessage({ type: 'fl:classify', frames: frames }); } catch (e) { send(unknown('extension reloaded, refresh the page')); return; }
    Promise.resolve(p).then((r) => {
      if (!r || !r.ok) return unknown((r && r.error) || 'no answer');
      return Object.assign({}, base, {
        label: r.label === 'unsure' ? 'unsure' : (r.score >= 0.5 ? 'ai' : 'real'),
        confidence: Math.round(Math.max(r.score, 1 - r.score) * 100) / 100, labelSource: 'detector',
      });
    }).catch((e) => unknown(String((e && e.message) || e).slice(0, 60))).then(send);
  }
  // The pill shows what was just recorded, so a test takes a minute: how many videos, and the last label.
  // While check-ins are on, the label is hidden, so it cannot influence the student's own guess.
  function note(event) {
    seenCount++;
    if (!badgeTxt) return;
    const count = 'Feed Lens v0.3 is recording \u00b7 ' + seenCount + ' video' + (seenCount > 1 ? 's' : '');
    if (asking) { badgeTxt.textContent = count; return; }
    const last = event.labelSource === 'detector'
      ? (event.label === 'unsure' ? 'not sure' : (event.label === 'ai' ? 'AI' : 'normal')) + ' ' + Math.round(event.confidence * 100) + '%'
      : (detecting ? 'not judged (' + (lastReason || 'unknown') + ')' : 'not judged (detector off)');
    badgeTxt.textContent = count + ' \u00b7 last: ' + last;
  }
  function send(event) {
    note(event);
    let p;
    try { p = Promise.resolve(chrome.runtime.sendMessage({ type: 'fl:event', event: event })); } catch (e) { return; /* extension was reloaded */ }
    p.then((reply) => { if (reply && reply.ok && reply.id != null) maybeAsk(reply.id); }).catch(() => {});
  }

  // ---------- Check-in questions (off by default) ----------
  // Two taps about the video just watched: how it felt (1 to 5) and whether it looked AI-made.
  let checkin = null, checkinTimer = null, lastAsked = 0;
  function closeCheckin() {
    clearTimeout(checkinTimer);
    if (checkin) { checkin.remove(); checkin = null; }
  }
  function maybeAsk(id) {
    if (!active || !asking || checkin || document.visibilityState !== 'visible') return;
    if (Date.now() - lastAsked < ASK_GAP_MS || Math.random() >= ASK_CHANCE) return;
    lastAsked = Date.now();
    checkin = document.createElement('div');
    const shadow = checkin.attachShadow({ mode: 'closed' });
    shadow.innerHTML =
      '<style>' +
      '.box{position:fixed;right:14px;bottom:' + (collecting ? 170 : 14) + 'px;z-index:2147483647;width:240px;font:600 13px system-ui,-apple-system,sans-serif;' +
      'color:#fff;background:#10151b;border-radius:16px;padding:12px;box-shadow:0 8px 26px rgba(0,0,0,.4)}' +
      '.t{margin-bottom:10px;line-height:1.35}.s{font-weight:500;opacity:.75;font-size:11px;margin-top:6px}' +
      '.row{display:flex;gap:6px}button{flex:1;border:0;border-radius:10px;padding:9px 0;font:700 13px system-ui;cursor:pointer;color:#fff;background:#2b3440}' +
      'button:hover{background:#3987e5}.skip{margin-top:8px;width:100%;background:transparent;opacity:.7;font-weight:500}' +
      '</style><div class="box"><div class="t"></div><div class="row"></div><div class="s"></div><button class="skip" type="button">Skip</button></div>';
    const q = shadow.querySelector('.t'), row = shadow.querySelector('.row'), hint = shadow.querySelector('.s');
    const ask = (text, small, choices, done) => {
      q.textContent = text;
      hint.textContent = small;
      row.textContent = '';
      choices.forEach((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = c[0];
        b.addEventListener('click', (e) => { e.stopPropagation(); done(c[1]); });
        row.appendChild(b);
      });
    };
    shadow.querySelector('.skip').addEventListener('click', (e) => { e.stopPropagation(); closeCheckin(); });
    ask('The video you just watched: how do you feel after it?', '1 = very bad, 5 = very good',
      [['1', 1], ['2', 2], ['3', 3], ['4', 4], ['5', 5]], (mood) => {
        ask('Do you think that video was made by AI?', '', [['Yes, AI', true], ['No, real', false]], (guessedAI) => {
          try {
            const sent = chrome.runtime.sendMessage({ type: 'fl:checkin', id: id, checkin: { mood: mood, guessedAI: guessedAI } });
            if (sent && sent.catch) sent.catch(() => {});
          } catch (e) { /* extension was reloaded */ }
          closeCheckin();
        });
      });
    document.documentElement.appendChild(checkin);
    checkinTimer = setTimeout(closeCheckin, 25000);   // never stays in the way
  }
  window.addEventListener('pagehide', () => { Array.from(views.keys()).forEach(finish); });

  // ---------- Reactions: likes, comments, saves, shares ----------
  document.addEventListener('click', (e) => {
    if (!active) return;
    // The reaction belongs to the video that is most on screen.
    let best = null;
    views.forEach((view) => { if (!best || view.ratio > best.ratio) best = view; });
    if (!best) return;
    const path = e.composedPath ? e.composedPath().slice(0, 7) : [];
    for (const node of path) {
      if (!node || !node.getAttribute) continue;
      let name = (node.getAttribute('aria-label') || '').trim().toLowerCase();
      if (!name && node.tagName && node.tagName.toLowerCase() === 'svg') {
        const title = node.querySelector('title');
        name = title ? title.textContent.trim().toLowerCase() : '';
      }
      if (!name) continue;
      for (const key in REACTIONS) {
        if (REACTIONS[key].indexOf(name) >= 0) { best[key] = true; return; }
      }
    }
  }, true);

  // ---------- Finding videos as Instagram loads them ----------
  new MutationObserver((mutations) => {
    mutations.forEach((m) => m.addedNodes.forEach((node) => {
      if (node.nodeType !== 1) return;
      if (node.tagName === 'VIDEO') track(node);
      else if (node.querySelectorAll) node.querySelectorAll('video').forEach(track);
    }));
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.querySelectorAll('video').forEach(track);
})();
