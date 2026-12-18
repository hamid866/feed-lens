// Demo data. The real extension will fill FL.store.events from the user's own browsing.
// One event = one video the student watched.
(function () {
  const FL = (window.FL = window.FL || {});
  const HOUR = 3600000;

  // Seeded random numbers so the demo looks the same on every reload.
  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const normal = (rand, mean, sd) => mean + sd * (rand() + rand() + rand() - 1.5) * 2;

  // How busy each hour of the day is (index 0 = midnight). Evenings are busiest.
  const HOUR_WEIGHTS = [0.5, 0.3, 0.2, 0.1, 0.1, 0.1, 0.3, 0.6, 0.8, 0.7, 0.7, 0.9, 1.4, 1.5, 1.0, 0.9, 1.0, 1.2, 1.5, 1.9, 2.4, 2.6, 2.2, 1.2];

  let nextId = 1;

  function makeEvent(rand, ts, aiProb) {
    const isAI = rand() < aiProb;
    const durationSec = Math.round(clamp(normal(rand, isAI ? 21 : 25, 9), 6, 75));
    const skipped = rand() < (isAI ? 0.21 : 0.15);
    let watchSec = skipped
      ? rand() * 2.8
      : Math.max(3, durationSec * clamp(normal(rand, isAI ? 0.62 : 0.7, 0.25), 0.15, 1));
    const replays = !skipped && rand() < (isAI ? 0.06 : 0.12) ? 1 : 0;
    if (replays) watchSec += durationSec * 0.8;

    const react = (p) => !skipped && rand() < p;
    const event = {
      id: nextId++,
      ts: ts,
      label: isAI ? 'ai' : 'real',
      confidence: isAI ? 0.62 + rand() * 0.35 : 0.68 + rand() * 0.3,
      durationSec: durationSec,
      watchSec: Math.round(watchSec * 10) / 10,
      replays: replays,
      liked: react(isAI ? 0.06 : 0.11),
      commented: react(isAI ? 0.008 : 0.015),
      saved: react(isAI ? 0.014 : 0.028),
      shared: react(isAI ? 0.01 : 0.02),
      checkin: null,
    };
    if (rand() < 0.12) {
      event.checkin = {
        mood: Math.round(clamp(normal(rand, isAI ? 3.0 : 3.55, 0.95), 1, 5)),
        guessedAI: isAI ? rand() < 0.56 : rand() < 0.17,
      };
    }
    return event;
  }

  function generate(days, now) {
    const rand = mulberry32(20260414);
    const events = [];
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    const currentHour = new Date(now).getHours();
    const fullWeight = HOUR_WEIGHTS.reduce((s, w) => s + w, 0);

    for (let d = days - 1; d >= 0; d--) {
      const day = new Date(midnight);
      day.setDate(midnight.getDate() - d);
      const idx = days - 1 - d;
      const weekend = day.getDay() === 0 || day.getDay() === 6;
      // The share of AI videos in this student's feed slowly grows over the weeks.
      const aiProb = clamp(0.11 + idx * 0.0034 + (rand() - 0.5) * 0.06, 0.05, 0.5);
      const baseTotal = weekend ? 26 + rand() * 14 : 15 + rand() * 12;

      const hours = [];
      for (let h = 0; h < 24; h++) {
        if (d === 0 && h > currentHour) break;
        hours.push(h);
      }
      const dayWeight = hours.reduce((s, h) => s + HOUR_WEIGHTS[h], 0);
      const total = Math.round((baseTotal * dayWeight) / fullWeight);

      for (let i = 0; i < total; i++) {
        let pick = rand() * dayWeight;
        let hour = hours[hours.length - 1];
        for (const h of hours) {
          pick -= HOUR_WEIGHTS[h];
          if (pick <= 0) { hour = h; break; }
        }
        let ts = day.getTime() + hour * HOUR + rand() * HOUR;
        if (ts > now) ts = now - rand() * 60000;
        events.push(makeEvent(rand, ts, aiProb));
      }
    }
    events.sort((a, b) => a.ts - b.ts);
    return events;
  }

  // One new video, used by the "Live demo" switch.
  function liveEvent() {
    const e = makeEvent(Math.random, Date.now(), 0.33);
    e.fresh = true;
    return e;
  }

  FL.demo = { generate: generate, liveEvent: liveEvent };

  // Older recordings used made-up "placeholder" labels and a separate "uncertain" flag. Read them honestly:
  // a placeholder label is no label at all, and an uncertain one is "not sure".
  FL.normalise = function (e) {
    if (e.labelSource === 'placeholder' || e.labelSource === 'none') return Object.assign({}, e, { label: 'unknown', confidence: null, labelSource: 'none' });
    if (e.uncertain && e.label !== 'unknown') return Object.assign({}, e, { label: 'unsure' });
    return e;
  };

  // Are we running as the real Chrome extension, or as a plain web page (the demo)?
  FL.env = { isExtension: typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id) };

  // The store holds the videos the dashboard shows.
  // Demo (plain web page): generated example videos, kept in memory only.
  // Extension: the real videos recorded on Instagram, read from this browser's own database.
  FL.store = {
    events: [],
    tracking: true,
    isDemo: !FL.env.isExtension,
    init: function () { if (this.isDemo) this.events = generate(70, Date.now()); },
    load: function () {
      if (this.isDemo) { this.init(); return Promise.resolve(); }
      return FLDB.all().then((rows) => { this.events = rows.map(FL.normalise); }).catch(() => { this.events = []; });
    },
    add: function (e) { if (this.tracking) this.events.push(e); },
    clear: function () {
      this.events = [];
      if (!this.isDemo) FLDB.clear().catch(() => {});
    },
    sizeKB: function () { return Math.max(1, Math.round(JSON.stringify(this.events).length / 1024)); },
  };
})();
