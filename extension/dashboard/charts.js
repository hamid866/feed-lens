// Small chart library written with plain SVG, so the extension needs no outside code.
// Every chart has a tooltip on hover and keyboard focus, and the views add a "Table" twin for each one.
(function () {
  const FL = (window.FL = window.FL || {});
  const NS = 'http://www.w3.org/2000/svg';

  function svg(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }
  function label(parent, x, y, str, cls, anchor) {
    const t = svg('text', { x: x, y: y, class: cls || 'ax-text', 'text-anchor': anchor || 'middle' }, parent);
    t.textContent = str;
    return t;
  }
  function html(tag, cls, parent, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    if (parent) parent.appendChild(n);
    return n;
  }
  function isDark() {
    const t = document.documentElement.dataset.theme;
    if (t) return t === 'dark';
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  // ---------- Tooltip (one shared element) ----------
  const tip = html('div', 'tip', document.body);
  tip.hidden = true;

  function showTip(x, y, title, rows) {
    tip.textContent = '';
    html('div', 'tip-title', tip, title);
    rows.forEach((r) => {
      const row = html('div', 'tip-row', tip);
      if (r.color) html('span', 'tip-key', row).style.background = r.color;
      html('span', 'tip-name', row, r.name);
      html('span', 'tip-val', row, r.value);
    });
    tip.hidden = false;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    let left = x + 16;
    if (left + w > window.innerWidth - 8) left = x - w - 16;
    let top = y - h - 14;
    if (top < 8) top = y + 18;
    tip.style.left = Math.max(8, left) + 'px';
    tip.style.top = top + 'px';
  }
  function hideTip() { tip.hidden = true; }

  let gradientCount = 0;

  // ---------- Helpers ----------
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function ticks(max, count) {
    if (!(max > 0)) return { ticks: [0, 1], max: 1 };
    const step = niceStep(max / count);
    const top = Math.ceil(max / step - 1e-9) * step;
    const out = [];
    for (let v = 0; v <= top + step / 1000; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return { ticks: out, max: top };
  }
  function legend(host, items, kind) {
    const l = html('div', 'legend', host);
    items.forEach((s) => {
      const item = html('span', 'legend-item', l);
      html('span', kind === 'line' ? 'key-line' : 'key-rect', item).style.background = s.color;
      item.appendChild(document.createTextNode(s.name));
    });
  }
  function empty(host, msg) {
    host.textContent = '';
    const d = html('div', 'empty', host);
    html('p', null, d, msg || 'No videos in this period yet.');
  }
  function barPath(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h));
    return 'M' + x + ',' + (y + h) + ' L' + x + ',' + (y + r) + ' Q' + x + ',' + y + ' ' + (x + r) + ',' + y +
      ' L' + (x + w - r) + ',' + y + ' Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + ' L' + (x + w) + ',' + (y + h) + ' Z';
  }

  // ---------- Line / area chart ----------
  // o: { series:[{name,color,points:[{y}]}], xLabels:[], tips:[], yFmt, valFmt, yMax, height, label }
  function line(host, o) {
    host.textContent = '';
    const series = o.series;
    const n = series[0].points.length;
    if (!n) return empty(host);
    if (series.length > 1) legend(host, series, 'line');

    const W = Math.max(300, host.clientWidth);
    const H = o.height || 240;
    const m = { l: 44, r: 44, t: 14, b: 28 };
    const pw = W - m.l - m.r;
    const ph = H - m.t - m.b;
    const root = svg('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.label || '' }, host);

    const maxVal = Math.max.apply(null, series.flatMap((s) => s.points.map((p) => p.y)));
    const t = ticks(o.yMax != null ? o.yMax : maxVal * 1.15, 4);
    const x = (i) => (n === 1 ? m.l + pw / 2 : m.l + (pw * i) / (n - 1));
    const y = (v) => m.t + ph - (ph * v) / t.max;

    t.ticks.forEach((v) => {
      svg('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === 0 ? 'axis-line' : 'grid-line' }, root);
      label(root, m.l - 8, y(v) + 4, o.yFmt ? o.yFmt(v) : String(v), 'ax-text', 'end');
    });
    const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 74))));
    o.xLabels.forEach((txt, i) => { if (i % step === 0) label(root, x(i), H - 8, txt, 'ax-text', 'middle'); });

    const defs = svg('defs', {}, root);
    series.forEach((s) => {
      const gid = 'lg' + ++gradientCount;
      const grad = svg('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
      svg('stop', { offset: '0%', 'stop-color': s.color, 'stop-opacity': 0.26 }, grad);
      svg('stop', { offset: '100%', 'stop-color': s.color, 'stop-opacity': 0 }, grad);
      const pts = s.points.map((p, i) => x(i) + ',' + y(p.y));
      svg('path', { d: 'M' + x(0) + ',' + y(0) + ' L' + pts.join(' L') + ' L' + x(n - 1) + ',' + y(0) + ' Z', fill: 'url(#' + gid + ')' }, root);
      svg('path', { d: 'M' + pts.join(' L'), fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, root);
      const last = s.points[n - 1];
      svg('circle', { cx: x(n - 1), cy: y(last.y), r: 4, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2 }, root);
      if (series.length === 1) label(root, x(n - 1) + 10, y(last.y) + 4, o.valFmt(last.y), 'end-label', 'start');
    });

    const cross = svg('g', { style: 'display:none' }, root);
    const cl = svg('line', { y1: m.t, y2: m.t + ph, class: 'cross-line' }, cross);
    const dots = series.map((s) => svg('circle', { r: 4, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2 }, cross));
    const hit = svg('rect', { x: m.l, y: m.t, width: pw, height: ph, class: 'hit', tabindex: 0, role: 'group', 'aria-label': (o.label || 'Chart') + ', use arrow keys to read values' }, root);

    let cur = n - 1;
    function at(i, evt) {
      cur = Math.max(0, Math.min(n - 1, i));
      cross.style.display = '';
      cl.setAttribute('x1', x(cur));
      cl.setAttribute('x2', x(cur));
      dots.forEach((d, si) => { d.setAttribute('cx', x(cur)); d.setAttribute('cy', y(series[si].points[cur].y)); });
      const r = root.getBoundingClientRect();
      showTip(evt ? evt.clientX : r.left + x(cur), evt ? evt.clientY : r.top + y(series[0].points[cur].y), o.tips[cur],
        series.map((s) => ({ color: s.color, name: s.name, value: o.valFmt(s.points[cur].y) })));
    }
    const off = () => { cross.style.display = 'none'; hideTip(); };
    hit.addEventListener('pointermove', (e) => {
      const r = root.getBoundingClientRect();
      at(n === 1 ? 0 : Math.round(((e.clientX - r.left - m.l) / pw) * (n - 1)), e);
    });
    hit.addEventListener('pointerleave', off);
    hit.addEventListener('blur', off);
    hit.addEventListener('focus', () => at(cur));
    hit.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); at(cur - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); at(cur + 1); }
    });
  }

  // ---------- Column chart (grouped or stacked) ----------
  // o: { cats:[], series:[{name,color,values:[]}], stacked, tips, yFmt, valFmt, yMax, height, labelWidth }
  function columns(host, o) {
    host.textContent = '';
    const cats = o.cats;
    const series = o.series;
    const nC = cats.length;
    const nS = series.length;
    if (!nC) return empty(host);
    if (nS > 1) legend(host, series, 'rect');

    const W = Math.max(300, host.clientWidth);
    const H = o.height || 240;
    const m = { l: 46, r: 10, t: 14, b: 28 };
    const pw = W - m.l - m.r;
    const ph = H - m.t - m.b;
    const root = svg('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.label || '' }, host);

    const totals = cats.map((_, i) => o.stacked ? series.reduce((s, se) => s + se.values[i], 0) : Math.max.apply(null, series.map((se) => se.values[i])));
    const t = ticks(o.yMax != null ? o.yMax : Math.max.apply(null, totals) * 1.1, 4);
    const y = (v) => m.t + ph - (ph * v) / t.max;
    const band = pw / nC;
    const gap = 2;
    const barMax = o.barMax || 24;

    t.ticks.forEach((v) => {
      svg('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === 0 ? 'axis-line' : 'grid-line' }, root);
      label(root, m.l - 8, y(v) + 4, o.yFmt ? o.yFmt(v) : String(v), 'ax-text', 'end');
    });

    const every = Math.max(1, Math.ceil((o.labelWidth || 46) / band));
    const hits = [];

    cats.forEach((cat, i) => {
      const bx0 = m.l + band * i;
      const hl = svg('rect', { x: bx0, y: m.t, width: band, height: ph, class: 'band-hl' }, root);
      if (i % every === 0) label(root, bx0 + band / 2, H - 8, cat, 'ax-text', 'middle');

      if (o.stacked) {
        const bw = Math.min(barMax, band * 0.62);
        const bx = bx0 + (band - bw) / 2;
        let cum = 0;
        let topIdx = -1;
        series.forEach((s, si) => { if (s.values[i] > 0) topIdx = si; });
        series.forEach((s, si) => {
          const v = s.values[i];
          if (v <= 0) return;
          const yT = y(cum + v);
          const yB = y(cum);
          const h = Math.max(1, yB - yT - (cum > 0 ? gap : 0));
          svg('path', { d: barPath(bx, yT, bw, h, si === topIdx ? 4 : 0), fill: s.color }, root);
          cum += v;
        });
      } else {
        const bw = Math.min(barMax, (band * 0.72 - gap * (nS - 1)) / nS);
        const gw = bw * nS + gap * (nS - 1);
        const start = bx0 + (band - gw) / 2;
        series.forEach((s, si) => {
          const v = s.values[i];
          if (v <= 0) return;
          const h = Math.max(1, y(0) - y(v));
          svg('path', { d: barPath(start + si * (bw + gap), y(v), bw, h, 4), fill: s.color }, root);
        });
      }

      hits.push({ i: i, hl: hl, bx0: bx0 });
    });

    hits.forEach((h) => {
      const r = svg('rect', { x: h.bx0, y: m.t, width: band, height: ph + 22, class: 'hit', tabindex: 0, role: 'img', 'aria-label': (o.tips ? o.tips[h.i] : cats[h.i]) }, root);
      const show = (cx, cy) => {
        h.hl.style.opacity = 1;
        const rows = series.map((s) => ({ color: s.color, name: s.name, value: o.valFmt(s.values[h.i]) }));
        if (o.stacked) rows.push({ name: 'Total', value: o.valFmt(totals[h.i]) });
        showTip(cx, cy, o.tips ? o.tips[h.i] : cats[h.i], rows);
      };
      const hide = () => { h.hl.style.opacity = 0; hideTip(); };
      r.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
      r.addEventListener('pointerleave', hide);
      r.addEventListener('focus', () => { const b = r.getBoundingClientRect(); show(b.left + b.width / 2, b.top + 24); });
      r.addEventListener('blur', hide);
    });
  }

  // ---------- Heatmap (weekday x hour) ----------
  const RAMP = ['#cde2fb', '#b7d3f6', '#9ec5f4', '#86b6ef', '#6da7ec', '#5598e7', '#3987e5', '#2a78d6', '#256abf', '#1c5cab', '#184f95', '#104281', '#0d366b'];
  function ramp(f) {
    const list = isDark() ? RAMP.slice().reverse() : RAMP;
    return list[Math.min(list.length - 1, Math.max(0, Math.round(f * (list.length - 1))))];
  }
  // o: { rows:['Mon',...], cells:[[{total,ai}]], label }
  function heatmap(host, o) {
    host.textContent = '';
    const max = Math.max.apply(null, o.cells.flatMap((r) => r.map((c) => c.total)));
    if (!max) return empty(host);

    const W = Math.max(300, host.clientWidth);
    const m = { l: 36, r: 4, t: 4, b: 22 };
    const cw = (W - m.l - m.r) / 24;
    const ch = 24;
    const H = m.t + ch * o.rows.length + m.b;
    const root = svg('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.label || '' }, host);

    o.rows.forEach((name, r) => {
      label(root, m.l - 8, m.t + r * ch + ch / 2 + 4, name, 'ax-text', 'end');
      for (let c = 0; c < 24; c++) {
        const cell = o.cells[r][c];
        const rect = svg('rect', {
          x: m.l + c * cw + 1, y: m.t + r * ch + 1, width: Math.max(2, cw - 2), height: ch - 2, rx: 3,
          fill: cell.total ? ramp(cell.total / max) : 'var(--surface-2)',
        }, root);
        const hh = String(c).padStart(2, '0');
        rect.addEventListener('pointermove', (e) => {
          rect.setAttribute('stroke', 'var(--text)');
          rect.setAttribute('stroke-width', 1.5);
          showTip(e.clientX, e.clientY, name + ', ' + hh + ':00 to ' + String((c + 1) % 24).padStart(2, '0') + ':00', [
            { name: 'Videos', value: String(cell.total) },
            { color: 'var(--ai)', name: 'Labelled AI', value: String(cell.ai) },
          ]);
        });
        rect.addEventListener('pointerleave', () => { rect.removeAttribute('stroke'); hideTip(); });
      }
    });
    for (let c = 0; c < 24; c += 3) label(root, m.l + c * cw + cw / 2, H - 6, c + 'h', 'ax-text', 'middle');

    const lg = html('div', 'legend', host);
    lg.style.marginTop = '10px';
    lg.style.marginBottom = '0';
    html('span', null, lg, 'Fewer videos');
    const grad = html('span', null, lg);
    const steps = [0, 0.25, 0.5, 0.75, 1].map(ramp).join(',');
    grad.style.cssText = 'display:inline-block;width:120px;height:8px;border-radius:4px;align-self:center;background:linear-gradient(to right,' + steps + ')';
    html('span', null, lg, 'More videos');
  }

  // ---------- Proportion bar ----------
  // parts: [{name,color,value}]
  function proportion(host, parts) {
    host.textContent = '';
    const total = parts.reduce((s, p) => s + p.value, 0);
    if (!total) return empty(host);
    const track = html('div', 'prop-track', host);
    parts.forEach((p) => {
      if (p.value <= 0) return;
      const seg = html('div', 'prop-seg', track);
      seg.style.width = (p.value / total) * 100 + '%';
      seg.style.background = p.color;
      seg.addEventListener('pointermove', (e) => showTip(e.clientX, e.clientY, p.name, [{ color: p.color, name: 'Videos', value: String(p.value) }]));
      seg.addEventListener('pointerleave', hideTip);
    });
    const lg = html('div', 'prop-legend', host);
    parts.forEach((p) => {
      const item = html('span', 'legend-item', lg);
      html('span', 'key-rect', item).style.background = p.color;
      item.appendChild(document.createTextNode(p.name + ' '));
      html('b', null, item, Math.round((p.value / total) * 100) + '%');
      item.appendChild(document.createTextNode(' (' + p.value + ')'));
    });
  }

  // ---------- Sparkline ----------
  // Missing days (null) are skipped, so the line only joins days that have data.
  function spark(raw, color) {
    const values = raw.filter((v) => v != null);
    const W = 84, H = 34, p = 4;
    const node = svg('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' });
    if (values.length < 2) return node;
    const max = Math.max.apply(null, values);
    const min = Math.min.apply(null, values);
    const span = max - min || 1;
    const x = (i) => p + ((W - 2 * p) * i) / (values.length - 1);
    const y = (v) => H - p - ((H - 2 * p) * (v - min)) / span;
    const pts = values.map((v, i) => x(i) + ',' + y(v));
    const gid = 'sg' + ++gradientCount;
    const grad = svg('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, svg('defs', {}, node));
    svg('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.28 }, grad);
    svg('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0 }, grad);
    svg('path', { d: 'M' + x(0) + ',' + H + ' L' + pts.join(' L') + ' L' + x(values.length - 1) + ',' + H + ' Z', fill: 'url(#' + gid + ')' }, node);
    svg('path', { d: 'M' + pts.join(' L'), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, node);
    svg('circle', { cx: x(values.length - 1), cy: y(values[values.length - 1]), r: 4, fill: color, stroke: 'var(--surface)', 'stroke-width': 2 }, node);
    return node;
  }

  // Fills a gauge or ring arc. It grows from empty when a page opens, and appears instantly on live updates.
  function grow(el, finalValue, animate) {
    if (animate === false) {
      el.style.transition = 'none';
      el.setAttribute('stroke-dasharray', finalValue);
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => el.setAttribute('stroke-dasharray', finalValue)));
    setTimeout(() => { el.style.transition = 'none'; el.setAttribute('stroke-dasharray', finalValue); }, 1300);
  }

  // ---------- Half-circle gauge ----------
  // o: { value (0..1 of the dial), display, sub, color, maxLabel, label }
  function gauge(host, o) {
    host.textContent = '';
    const W = 250, H = 150, cx = 125, cy = 118, r = 92, sw = 16;
    const root = svg('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.label || '' }, host);
    const d = 'M ' + (cx - r) + ',' + cy + ' A ' + r + ',' + r + ' 0 0 1 ' + (cx + r) + ',' + cy;
    const len = Math.PI * r;
    svg('path', { d: d, fill: 'none', 'stroke-width': sw, 'stroke-linecap': 'round', style: 'stroke: color-mix(in srgb, ' + o.color + ' 16%, var(--surface))' }, root);
    const fill = svg('path', {
      d: d, fill: 'none', 'stroke-width': sw, 'stroke-linecap': 'round', stroke: o.color,
      'stroke-dasharray': '0 ' + len, style: 'transition: stroke-dasharray 0.9s cubic-bezier(0.2, 0.7, 0.2, 1)',
    }, root);
    grow(fill, Math.max(0.01, len * Math.min(1, o.value)) + ' ' + len, o.animate);
    label(root, cx, cy - 20, o.display, 'gauge-num', 'middle');
    label(root, cx, cy, o.sub, 'gauge-sub', 'middle');
    label(root, cx - r, cy + 22, '0%', 'ax-text', 'middle');
    label(root, cx + r, cy + 22, o.maxLabel, 'ax-text', 'middle');
  }

  // ---------- Progress ring ----------
  // o: { value (0..1), display, sub, color, size, label }
  function ring(host, o) {
    host.textContent = '';
    const size = o.size || 116;
    const sw = 11;
    const r = (size - sw) / 2;
    const c = 2 * Math.PI * r;
    const root = svg('svg', { width: size, height: size, viewBox: '0 0 ' + size + ' ' + size, role: 'img', 'aria-label': o.label || '' }, host);
    svg('circle', { cx: size / 2, cy: size / 2, r: r, fill: 'none', 'stroke-width': sw, style: 'stroke: color-mix(in srgb, ' + o.color + ' 16%, var(--surface))' }, root);
    const arc = svg('circle', {
      cx: size / 2, cy: size / 2, r: r, fill: 'none', 'stroke-width': sw, 'stroke-linecap': 'round', stroke: o.color,
      'stroke-dasharray': '0 ' + c, transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')',
      style: 'transition: stroke-dasharray 0.9s cubic-bezier(0.2, 0.7, 0.2, 1)',
    }, root);
    grow(arc, Math.max(0.01, c * Math.min(1, o.value)) + ' ' + c, o.animate);
    label(root, size / 2, size / 2 + 2, o.display, 'ring-num', 'middle');
    label(root, size / 2, size / 2 + 18, o.sub, 'ring-sub', 'middle');
  }

  // ---------- Table twin ----------
  function table(host, headers, rows) {
    host.textContent = '';
    const t = html('table', 'data', host);
    const head = html('tr', null, html('thead', null, t));
    headers.forEach((h, i) => html('th', i ? 'num' : null, head, h));
    const body = html('tbody', null, t);
    rows.forEach((r) => {
      const tr = html('tr', null, body);
      r.forEach((cell, i) => html('td', i ? 'num' : 'strong', tr, cell));
    });
  }

  FL.charts = { line: line, columns: columns, heatmap: heatmap, proportion: proportion, spark: spark, gauge: gauge, ring: ring, table: table, hideTip: hideTip, isDark: isDark, css: css };
})();
