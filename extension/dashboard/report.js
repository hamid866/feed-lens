// Builds the printable report. It opens in its own tab and uses the same numbers and charts as the dashboard.
(function () {
  const FL = window.FL;
  const S = FL.stats;
  const fmt = FL.fmt;
  const REAL = 'var(--real)';
  const AI = 'var(--ai)';
  const $ = (sel) => document.querySelector(sel);

  document.documentElement.dataset.theme = 'light';   // reports are always light
  const params = new URLSearchParams(location.search);
  const range = ['today', '7d', '30d'].indexOf(params.get('range')) >= 0 ? params.get('range') : '30d';

  const card = (id, title, sub) =>
    '<section class="card"><div class="card-head"><div><h3>' + title + '</h3><p>' + sub + '</p></div></div><div id="' + id + '" class="chart-host"></div></section>';
  const tile = (icon, tone, label, value, sub) =>
    '<div class="card tile"><div class="tile-top"><span class="chip-icon ' + tone + '">' + FL.icon(icon) + '</span><span class="tile-label">' + label + '</span></div>' +
    '<div class="tile-row"><div class="tile-value">' + value + '</div></div><div class="tile-foot"><span class="tile-sub">' + sub + '</span></div></div>';
  const signedPts = (d) => (Math.abs(d) < 0.0005 ? '0.0 pts' : (d > 0 ? '+' : '−') + Math.abs(d * 100).toFixed(1) + ' pts');

  function build() {
    const now = Date.now();
    const win = S.windowFor(range, now);
    const list = S.pick(FL.store.events, win.start, win.end);
    const prevList = S.pick(FL.store.events, win.prevStart, win.prevEnd);
    const cur = S.compute(list);
    const prev = S.compute(prevList);
    const a = cur.ai;
    const r = cur.real;
    const unlabelled = cur.n - cur.judged;
    document.title = 'Feed Lens report ' + new Date(now).toISOString().slice(0, 10);

    const period = win.name.charAt(0).toUpperCase() + win.name.slice(1);
    let html =
      '<header class="rep-head">' + FL.logo(40) + '<h1>Feed Lens report</h1>' +
      '<div class="rep-meta"><div><b>' + period + '</b></div><div>Created ' + new Date(now).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + '</div>' +
      '<div>' + (FL.store.isDemo ? 'Demo data' : 'Recorded on this device') + '</div></div></header>';

    if (FL.store.isDemo) html += '<div class="rep-note"><b>Demo data.</b> These are example videos, not real browsing.</div>';
    if (!FL.store.isDemo && unlabelled) html += '<div class="rep-note"><b>' + unlabelled + ' of ' + cur.n + ' videos have no AI or normal label</b> (not sure, or not judged). They are left out of the AI comparisons.</div>';

    if (!cur.n) {
      html += '<section class="card"><div class="empty"><h3>No videos in this period</h3><p>Watch some videos with Feed Lens switched on, then create the report again.</p></div></section>';
      $('#report').innerHTML = html;
      return;
    }

    const row = (name, rv, av, diff) => '<tr><td class="strong">' + name + '</td><td class="num">' + rv + '</td><td class="num">' + av + '</td><td class="num">' + diff + '</td></tr>';
    const rate = (name, key) => row(name, fmt.pct(r[key], 1), fmt.pct(a[key], 1), r[key] == null || a[key] == null ? '–' : signedPts(a[key] - r[key]));

    html +=
      '<div class="rep-tiles">' +
        tile('video', '', 'Videos watched', fmt.num(cur.n), a.n + ' AI · ' + r.n + ' normal' + (unlabelled ? ' · ' + unlabelled + ' no label' : '')) +
        tile('layers', 'ai', 'AI share of feed', fmt.pct(cur.share), prev.judged >= 10 ? 'was ' + fmt.pct(prev.share) + ' ' + win.prevName : 'no earlier period') +
        tile('timeline', 'ai', 'Avg. watch time, AI', fmt.sec(a.watch), 'vs ' + fmt.sec(r.watch) + ' on normal videos') +
        tile('skip', 'ai', 'Skipped under 3 s, AI', fmt.pct(a.skip), 'vs ' + fmt.pct(r.skip) + ' for normal videos') +
      '</div>' +
      '<section class="card"><div class="card-head"><div><h3>What stands out</h3><p>A plain-language summary of this period.</p></div></div><ul class="insights" id="rep-insights"></ul>' +
        '<p class="caveat">These are patterns in browsing. They do not prove that AI videos cause anything.</p></section>' +
      card('rep-share', win.hourly ? 'AI share by hour' : 'AI share by day', 'Share of videos labelled likely AI') +
      card('rep-react', 'Reactions compared', 'Avg. watched is the average share of a video watched. Skipped early means leaving within 3 seconds.') +
      card('rep-bins', 'How long videos were watched', 'Share of videos by seconds watched.') +
      card('rep-daily', win.hourly ? 'Videos per hour' : 'Videos per day', 'Normal, AI-labelled and unlabelled videos stacked together.') +
      card('rep-heat', 'When videos were watched', 'Darker squares mean more videos.') +
      '<section class="card"><div class="card-head"><div><h3>Side by side</h3><p>Every measure for normal and AI-labelled videos.</p></div></div>' +
        '<table class="data"><thead><tr><th>Measure</th><th class="num">Normal</th><th class="num">AI</th><th class="num">Difference</th></tr></thead><tbody>' +
          row('Videos', fmt.num(r.n), fmt.num(a.n), '') +
          row('Average watch time', fmt.sec(r.watch), fmt.sec(a.watch), '') +
          rate('Share of video watched', 'completion') + rate('Skipped in under 3s', 'skip') + rate('Replayed', 'replays') +
          rate('Liked', 'like') + rate('Opened comments', 'comment') + rate('Saved', 'save') + rate('Shared', 'share') + rate('Any reaction', 'any') +
        '</tbody></table></section>';

    if (cur.guess.n) {
      const g = cur.guess;
      html += '<section class="card"><div class="card-head"><div><h3>Check-ins</h3><p>Short questions answered while watching.</p></div></div>' +
        '<table class="data"><tbody>' +
          row('Check-ins answered', fmt.num(g.n), '', '') +
          row('Average mood after normal videos (1 to 5)', fmt.one(r.mood), '', '') +
          row('Average mood after AI videos (1 to 5)', fmt.one(a.mood), '', '') +
          row('AI-labelled videos recognised', g.aiAsAi + g.aiAsReal ? fmt.pct(g.aiAsAi / (g.aiAsAi + g.aiAsReal)) : '–', '', '') +
        '</tbody></table></section>';
    }

    html += '<p class="rep-foot">Created by Feed Lens on this device. Your data stays in your browser and is deleted when you log out. ' +
      'Labels come from an automatic detector that can be wrong.</p>';
    $('#report').innerHTML = html;

    $('#rep-insights').innerHTML = S.insights(cur, prev, win, list)
      .map((i) => '<li><span class="ico">' + FL.icon(i.icon) + '</span><span>' + i.html + '</span></li>').join('');

    const all = S.buckets(list, win).filter((x) => x.total > 0);
    const b = all.filter((x) => x.judged >= (win.hourly ? 2 : 6));
    FL.charts.line($('#rep-share'), {
      series: [{ name: 'AI share', color: AI, points: b.map((x) => ({ y: x.share })) }],
      xLabels: b.map((x) => x.label), tips: b.map((x) => x.tip + ' · ' + x.total + ' videos'),
      yFmt: (v) => fmt.pct(v), valFmt: (v) => fmt.pct(v), label: 'AI share of videos over time', height: 220,
    });
    const react = [['Avg. watched', r.completion, a.completion], ['Skipped early', r.skip, a.skip], ['Any reaction', r.any, a.any]];
    FL.charts.columns($('#rep-react'), {
      cats: react.map((x) => x[0]),
      series: [{ name: 'Normal videos', color: REAL, values: react.map((x) => x[1] || 0) }, { name: 'AI videos', color: AI, values: react.map((x) => x[2] || 0) }],
      yMax: 1, yFmt: (v) => fmt.pct(v), valFmt: (v) => fmt.pct(v, 1), labelWidth: 76, height: 220, label: 'Reactions compared',
    });
    const bins = S.watchBins(list);
    FL.charts.columns($('#rep-bins'), {
      cats: bins.labels,
      series: [{ name: 'Normal videos', color: REAL, values: bins.real }, { name: 'AI videos', color: AI, values: bins.ai }],
      yFmt: (v) => fmt.pct(v), valFmt: (v) => fmt.pct(v, 1), labelWidth: 52, height: 220, label: 'Watch time distribution',
    });
    const daily = S.buckets(list, win);
    FL.charts.columns($('#rep-daily'), {
      cats: daily.map((x) => x.label), tips: daily.map((x) => x.tip),
      series: [{ name: 'Normal videos', color: REAL, values: daily.map((x) => x.real) }, { name: 'AI videos', color: AI, values: daily.map((x) => x.ai) }]
        .concat(daily.some((x) => x.other) ? [{ name: 'No label', color: 'var(--axis)', values: daily.map((x) => x.other) }] : []),
      stacked: true, yFmt: (v) => String(v), valFmt: (v) => String(v), labelWidth: 56, height: 220, label: 'Videos watched over time',
    });
    FL.charts.heatmap($('#rep-heat'), { rows: S.DOW, cells: S.heat(list), label: 'Videos watched by weekday and hour' });
  }

  $('#print-btn').addEventListener('click', () => window.print());

  FL.store.load().then(() => {
    build();
    // Open the print window by itself, once the charts are drawn.
    setTimeout(() => { try { window.print(); } catch (e) { /* use the button instead */ } }, 900);
  });
})();
