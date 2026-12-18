// Background worker. It receives one message per watched video from the Instagram tracker and stores it locally.
importScripts('dashboard/db.js', 'dashboard/examples-db.js');

// Clicking the toolbar icon opens the dashboard.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/index.html') });
});

// Only these fields are ever stored: numbers, true/false flags and the label.
const LABELS = ['ai', 'real', 'unsure', 'unknown'];
// No URLs, captions, usernames or video content.
function clean(e) {
  const num = (v, fallback) => (typeof v === 'number' && isFinite(v) ? v : fallback);
  return {
    ts: num(e.ts, Date.now()),
    label: LABELS.indexOf(e.label) >= 0 && e.labelSource === 'detector' ? e.label : 'unknown',   // 'unsure' = detector close to 50/50
    confidence: e.labelSource === 'detector' ? Math.min(1, Math.max(0, num(e.confidence, 0.5))) : null,
    labelSource: e.labelSource === 'detector' ? 'detector' : 'none',
    durationSec: Math.max(0, Math.round(num(e.durationSec, 0))),
    watchSec: Math.max(0, Math.round(num(e.watchSec, 0) * 10) / 10),
    replays: Math.max(0, Math.round(num(e.replays, 0))),
    liked: !!e.liked,
    commented: !!e.commented,
    saved: !!e.saved,
    shared: !!e.shared,
    checkin: null,
  };
}

// A labelled example: a few frames the student chose to save as "AI" or "Real". Only while collecting is switched on.
function cleanExample(e) {
  const ok = (f) => typeof f === 'string' && f.indexOf('data:image/jpeg;base64,') === 0 && f.length < 600000;
  return {
    ts: typeof e.ts === 'number' ? e.ts : Date.now(),
    label: e.label === 'ai' ? 'ai' : 'real',
    frames: (Array.isArray(e.frames) ? e.frames : []).filter(ok).slice(0, 8),
    source: 'tap',
  };
}

// ---------- On-device detector ----------
// The model runs in an offscreen page of this extension (it needs a canvas and WebAssembly). Frames come from the
// Instagram tab, are looked at once and are thrown away. Only the label (ai / real / unsure) goes on.
// Chrome has no "does the offscreen page exist" call of its own: ask the runtime for its contexts instead.
async function hasOffscreen() {
  if (!chrome.runtime.getContexts) return false;
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  return contexts.length > 0;
}
async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  try {
    await chrome.offscreen.createDocument({
      url: 'detector/offscreen.html', reasons: ['WORKERS'], justification: 'Run the AI-video detector on the user\'s own device',
    });
  } catch (e) {
    if (!/single offscreen/i.test(String(e && e.message))) throw e;     // it was created a moment ago by another call
  }
}
function classify(frames) {
  const ok = (f) => typeof f === 'string' && f.indexOf('data:image/jpeg;base64,') === 0 && f.length < 400000;
  const list = (Array.isArray(frames) ? frames : []).filter(ok).slice(0, 8);
  if (list.length < 2) return Promise.resolve({ ok: false });
  return chrome.storage.local.get(['fl_state', 'fl_detector']).then((r) => {
    if (!r.fl_state || !r.fl_state.active || !r.fl_detector || !r.fl_detector.enabled) return { ok: false };
    return ensureOffscreen().then(() => chrome.runtime.sendMessage({ type: 'fl:offscreen-classify', frames: list }))
      .then((reply) => reply || { ok: false, error: 'no answer from the detector page' })
      .catch((e) => ({ ok: false, error: String((e && e.message) || e).slice(0, 70) }))
      .then((reply) => chrome.storage.local.set({ fl_diag: { ok: !!reply.ok, error: reply.error || '', at: Date.now() } }).then(() => reply));   // shown on the dashboard
  }).catch((e) => ({ ok: false, error: String((e && e.message) || e).slice(0, 70) }));
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'fl:classify') {
    classify(message.frames).then(sendResponse);
    return true;
  }
  if (message && message.type === 'fl:offscreen-classify') return;   // answered by the offscreen page
  if (message && message.type === 'fl:example' && message.example) {
    chrome.storage.local.get(['fl_state', 'fl_examples']).then((r) => {
      if (!r.fl_state || !r.fl_state.active || !r.fl_examples || !r.fl_examples.collect) { sendResponse({ ok: false }); return; }
      const example = cleanExample(message.example);
      if (!example.frames.length) { sendResponse({ ok: false }); return; }
      return FLEX.add(example).then(() => FLEX.counts()).then((counts) => sendResponse({ ok: true, counts: counts }));
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message && message.type === 'fl:checkin' && message.checkin) {
    chrome.storage.local.get(['fl_state', 'fl_checkins']).then((r) => {
      const mood = Math.round(message.checkin.mood);
      if (!r.fl_state || !r.fl_state.active || !r.fl_checkins || !r.fl_checkins.enabled || !(mood >= 1 && mood <= 5)) { sendResponse({ ok: false }); return; }
      return FLDB.patch(message.id, { checkin: { mood: mood, guessedAI: !!message.checkin.guessedAI } }).then((done) => {
        sendResponse({ ok: done });
        chrome.runtime.sendMessage({ type: 'fl:changed' }).catch(() => { /* dashboard is not open */ });
      });
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (!message || message.type !== 'fl:event' || !message.event) return;

  // Record only while the student is signed in, has given consent and tracking is switched on.
  chrome.storage.local.get('fl_state').then((result) => {
    const state = result.fl_state;
    if (!state || !state.active) { sendResponse({ ok: false }); return; }
    return FLDB.add(clean(message.event)).then((id) => {
      sendResponse({ ok: true, id: id });
      chrome.runtime.sendMessage({ type: 'fl:changed' }).catch(() => { /* dashboard is not open */ });
    });
  }).catch(() => sendResponse({ ok: false }));

  return true; // the answer is sent asynchronously
});
