// Turns the list of watched videos into the numbers the dashboard shows.
(function () {
  const FL = (window.FL = window.FL || {});
  const DAY = 86400000;
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const rate = (arr, key) => (arr.length ? arr.filter((e) => e[key]).length / arr.length : null);
  const weekday = (ts) => (new Date(ts).getDay() + 6) % 7; // Monday = 0

  // ---- Formatting ----
  const fmt = {
    pct: (v, d) => (v == null ? '–' : (v * 100).toFixed(d || 0) + '%'),
    sec: (v) => (v == null ? '–' : v.toFixed(1) + 's'),
    num: (v) => (v == null ? '–' : v.toLocaleString('en-GB')),
    one: (v) => (v == null ? '–' : v.toFixed(1)),
  };

  // ---- Time windows ----
  function windowFor(range, now) {
    const today = startOfDay(now);
    const days = range === 'today' ? 1 : range === '7d' ? 7 : 30;
    const start = addDays(today, -(days - 1));
    return {
      range: range,
      days: days,
      hourly: range === 'today',
      start: start,
      end: now + 1,
      prevStart: addDays(start, -days),
      prevEnd: start,
      now: now,
      name: range === 'today' ? 'today' : 'the last ' + days + ' days',
      prevName: range === 'today' ? 'yesterday' : 'the previous ' + days + ' days',
    };
  }
  const pick = (events, a, b) => events.filter((e) => e.ts >= a && e.ts < b);

  // ---- Core numbers ----
  function side(arr) {
    const withCheckin = arr.filter((e) => e.checkin);
    return {
      n: arr.length,
      watch: mean(arr.map((e) => e.watchSec)),
      completion: mean(arr.map((e) => Math.min(1, e.watchSec / e.durationSec))),
      skip: arr.length ? arr.filter((e) => e.watchSec < 3).length / arr.length : null,
      replays: mean(arr.map((e) => e.replays)),
      like: rate(arr, 'liked'),
      comment: rate(arr, 'commented'),
      save: rate(arr, 'saved'),
      share: rate(arr, 'shared'),
      any: arr.length ? arr.filter((e) => e.liked || e.commented || e.saved || e.shared).length / arr.length : null,
      moodN: withCheckin.length,
      mood: mean(withCheckin.map((e) => e.checkin.mood)),
    };
  }

  function compute(list) {
    const ai = list.filter((e) => e.label === 'ai');
    const real = list.filter((e) => e.label === 'real');
    // "AI share" and every AI-against-normal number use only videos the detector judged.
    const judged = ai.length + real.length;
    const unsure = list.filter((e) => e.label === 'unsure').length;
    // How the student's guess compared with the detector's label.
    const guess = { aiAsAi: 0, aiAsReal: 0, realAsAi: 0, realAsReal: 0, n: 0 };
    list.forEach((e) => {
      if (!e.checkin) return;
      guess.n++;
      if (e.label === 'ai') e.checkin.guessedAI ? guess.aiAsAi++ : guess.aiAsReal++;
      else if (e.label === 'real') e.checkin.guessedAI ? guess.realAsAi++ : guess.realAsReal++;
    });
    return {
      n: list.length,
      judged: judged,
      unsure: unsure,
      unknown: list.length - judged - unsure,
      share: judged ? ai.length / judged : null,
      ai: side(ai),
      real: side(real),
      guess: guess,
    };
  }

  // ---- Chart data ----
  function buckets(list, win) {
    const out = [];
    if (win.hourly) {
      const nowH = new Date(win.now).getHours();
      for (let h = 0; h <= nowH; h++) {
        const label = String(h).padStart(2, '0') + ':00';
        out.push({ label: label, tip: 'Today, ' + label, ai: 0, real: 0, unsure: 0, unknown: 0, events: [] });
      }
      list.forEach((e) => { const b = out[new Date(e.ts).getHours()]; if (b) { b[e.label]++; b.events.push(e); } });
    } else {
      for (let i = 0; i < win.days; i++) {
        const d = new Date(addDays(win.start, i));
        out.push({
          label: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
          tip: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
          ai: 0,
          real: 0,
          unsure: 0,
          unknown: 0,
          events: [],
        });
      }
      list.forEach((e) => {
        const i = Math.round((startOfDay(e.ts) - win.start) / DAY);
        if (out[i]) { out[i][e.label]++; out[i].events.push(e); }
      });
    }
    out.forEach((b) => {
      b.judged = b.ai + b.real;
      b.other = b.unsure + b.unknown;
      b.total = b.judged + b.other;
      b.share = b.judged ? b.ai / b.judged : null;
    });
    return out;
  }

  // Small per-day series for the tile sparklines. The last day is left out because it is only partly over.
  // A day with too little data gives null, and the sparkline simply skips it.
  function dailySeries(list, win) {
    const b = buckets(list, win);
    const used = win.hourly ? b : b.slice(0, -1);
    const meanOf = (arr) => (arr.length >= 3 ? mean(arr) : null);
    return {
      videos: used.map((x) => x.total),
      aiWatch: used.map((x) => meanOf(x.events.filter((e) => e.label === 'ai').map((e) => e.watchSec))),
      aiSkip: used.map((x) => {
        const ai = x.events.filter((e) => e.label === 'ai');
        return ai.length >= 3 ? ai.filter((e) => e.watchSec < 3).length / ai.length : null;
      }),
      // Check-ins are rare, so mood is averaged over a rolling week.
      aiMood: used.map((_, i) => meanOf(
        used.slice(Math.max(0, i - 6), i + 1).flatMap((x) => x.events).filter((e) => e.label === 'ai' && e.checkin).map((e) => e.checkin.mood))),
    };
  }

  // Number of days in a row (ending today or yesterday) with at least one video.
  function streak(events, now) {
    const days = new Set(events.map((e) => new Date(e.ts).toDateString()));
    let day = startOfDay(now);
    if (!days.has(new Date(day).toDateString())) day = addDays(day, -1);
    let count = 0;
    while (days.has(new Date(day).toDateString())) { count++; day = addDays(day, -1); }
    return count;
  }

  // Awards shown on the overview. Each one shows how far along the student is.
  function awards(events, now) {
    const all = compute(events);
    const aiChecks = all.guess.aiAsAi + all.guess.aiAsReal;
    const spot = aiChecks ? all.guess.aiAsAi / aiChecks : 0;
    const days = streak(events, now);
    return [
      { name: 'Week streak', desc: 'Use Feed Lens 7 days in a row', icon: 'flame', done: days >= 7, progress: Math.min(days, 7) + ' / 7 days' },
      { name: 'Sharp eye', desc: 'Recognise 70% of AI videos (10+ check-ins)', icon: 'eye', done: aiChecks >= 10 && spot >= 0.7, progress: aiChecks >= 10 ? Math.round(spot * 100) + '% so far' : aiChecks + ' / 10 check-ins' },
      { name: 'Reflective', desc: 'Answer 25 check-in questions', icon: 'checkins', done: all.guess.n >= 25, progress: Math.min(all.guess.n, 25) + ' / 25' },
      { name: 'Curious viewer', desc: 'Watch 500 videos with Feed Lens on', icon: 'video', done: events.length >= 500, progress: Math.min(events.length, 500) + ' / 500' },
    ];
  }

  // 7 weekdays x 24 hours; each cell has the total and AI count.
  function heat(list) {
    const rows = DOW.map(() => Array.from({ length: 24 }, () => ({ total: 0, ai: 0 })));
    list.forEach((e) => {
      const cell = rows[weekday(e.ts)][new Date(e.ts).getHours()];
      cell.total++;
      if (e.label === 'ai') cell.ai++;
    });
    return rows;
  }

  const BIN_LABELS = ['Under 3s', '3–8s', '8–15s', '15–30s', '30s+'];
  const BIN_EDGES = [3, 8, 15, 30];
  function watchBins(list) {
    const counts = { ai: [0, 0, 0, 0, 0], real: [0, 0, 0, 0, 0] };
    const totals = { ai: 0, real: 0 };
    list.forEach((e) => {
      if (!counts[e.label]) return;
      let i = BIN_EDGES.findIndex((edge) => e.watchSec < edge);
      if (i === -1) i = 4;
      counts[e.label][i]++;
      totals[e.label]++;
    });
    const share = (key) => counts[key].map((c) => (totals[key] ? c / totals[key] : 0));
    return { labels: BIN_LABELS, ai: share('ai'), real: share('real'), aiN: totals.ai, realN: totals.real };
  }

  function moodDist(list) {
    const counts = { ai: [0, 0, 0, 0, 0], real: [0, 0, 0, 0, 0] };
    const totals = { ai: 0, real: 0 };
    list.forEach((e) => {
      if (!e.checkin || !counts[e.label]) return;
      counts[e.label][e.checkin.mood - 1]++;
      totals[e.label]++;
    });
    const share = (key) => counts[key].map((c) => (totals[key] ? c / totals[key] : 0));
    return { ai: share('ai'), real: share('real'), aiN: totals.ai, realN: totals.real };
  }

  // ---- Plain-language insights ----
  function insights(cur, prev, win, list) {
    const out = [];
    if (cur.n < 10) {
      return [{ icon: 'info', html: 'Not enough videos in this period yet. Browse a little more, or pick a longer period.' }];
    }
    if (cur.judged < 10) {
      return [{ icon: 'info', html: 'Only <b>' + cur.judged + '</b> of ' + cur.n + ' videos have an AI or normal label, which is too few to compare. Keep watching with the detector switched on.' }];
    }
    let line = 'AI videos made up <b>' + fmt.pct(cur.share) + '</b> of the videos that could be judged (' + cur.ai.n + ' of ' + cur.judged + ').';
    if (prev.judged >= 20) {
      const diff = Math.round((cur.share - prev.share) * 100);
      if (Math.abs(diff) >= 1) line += ' That is ' + Math.abs(diff) + ' points ' + (diff > 0 ? 'more' : 'less') + ' than ' + win.prevName + '.';
    }
    out.push({ icon: 'spark', html: line });

    if (cur.ai.n >= 8 && cur.real.n >= 8) {
      const r = cur.ai.watch / cur.real.watch - 1;
      out.push({
        icon: 'timeline',
        html: 'You watch AI videos for <b>' + fmt.sec(cur.ai.watch) + '</b> on average, ' + Math.abs(Math.round(r * 100)) + '% ' +
          (r < 0 ? 'less' : 'more') + ' than normal videos (' + fmt.sec(cur.real.watch) + ').',
      });
      out.push({
        icon: 'compare',
        html: 'You scroll past <b>' + fmt.pct(cur.ai.skip) + '</b> of AI videos in under 3 seconds, compared with ' + fmt.pct(cur.real.skip) + ' of normal videos.',
      });
    }
    if (cur.ai.moodN >= 5 && cur.real.moodN >= 5) {
      out.push({
        icon: 'checkins',
        html: 'After AI videos you rated your mood <b>' + fmt.one(cur.ai.mood) + '/5</b>, versus ' + fmt.one(cur.real.mood) +
          '/5 after normal videos (based on ' + cur.ai.moodN + ' and ' + cur.real.moodN + ' check-ins).',
      });
    }
    const g = cur.guess;
    if (g.aiAsAi + g.aiAsReal >= 5) {
      out.push({
        icon: 'privacy',
        html: 'You recognised <b>' + fmt.pct(g.aiAsAi / (g.aiAsAi + g.aiAsReal)) + '</b> of the videos the detector labelled AI.',
      });
    }
    // Busiest hour for AI videos.
    const perHour = new Array(24).fill(0);
    list.forEach((e) => { if (e.label === 'ai') perHour[new Date(e.ts).getHours()]++; });
    const peak = perHour.indexOf(Math.max.apply(null, perHour));
    if (perHour[peak] >= 4) {
      out.push({ icon: 'timeline', html: 'Most AI videos reach you around <b>' + String(peak).padStart(2, '0') + ':00</b>.' });
    }
    return out;
  }

  const LABEL_NAMES = { ai: 'Likely AI', real: 'Likely real', unsure: 'Not sure', unknown: 'Not judged' };
  FL.labelName = (label) => LABEL_NAMES[label] || 'Not judged';
  FL.fmt = fmt;
  FL.stats = {
    DOW: DOW,
    windowFor: windowFor,
    pick: pick,
    compute: compute,
    buckets: buckets,
    dailySeries: dailySeries,
    streak: streak,
    awards: awards,
    heat: heat,
    watchBins: watchBins,
    moodDist: moodDist,
    insights: insights,
  };
})();
