// Export: an Excel file (.xlsx) and a PDF report.
// An .xlsx file is a zip of small XML files, so this builds it by hand and needs no outside code.
// Everything is created on this device and saved through the browser's normal download.
(function () {
  const FL = (window.FL = window.FL || {});
  const S = FL.stats;

  // ---------- A minimal zip writer (files are stored, not compressed) ----------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function zip(files, mime) {
    const encoder = new TextEncoder();
    const parts = [];
    const directory = [];
    let offset = 0;
    files.forEach((file) => {
      const name = encoder.encode(file.name);
      const data = typeof file.data === 'string' ? encoder.encode(file.data) : file.data;   // text or raw bytes
      const crc = crc32(data);

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);       // names are UTF-8
      local.setUint16(8, 0, true);            // stored, no compression
      local.setUint16(12, 0x21, true);        // date: 1980-01-01
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      parts.push(new Uint8Array(local.buffer), name, data);

      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 20, true);
      entry.setUint16(8, 0x0800, true);
      entry.setUint16(14, 0x21, true);
      entry.setUint32(16, crc, true);
      entry.setUint32(20, data.length, true);
      entry.setUint32(24, data.length, true);
      entry.setUint16(28, name.length, true);
      entry.setUint32(42, offset, true);
      directory.push(new Uint8Array(entry.buffer), name);

      offset += 30 + name.length + data.length;
    });

    const directorySize = directory.reduce((sum, chunk) => sum + chunk.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);
    return new Blob(parts.concat(directory, [new Uint8Array(end.buffer)]),
      { type: mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // ---------- Building the sheets ----------
  const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function esc(value) {
    return String(value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function columnName(index) {
    let n = index + 1;
    let name = '';
    while (n > 0) {
      const m = (n - 1) % 26;
      name = String.fromCharCode(65 + m) + name;
      n = Math.floor((n - 1) / 26);
    }
    return name;
  }

  // rows: array of arrays. Numbers stay numbers, everything else is text.
  // opts: { widths: [...], headerRow: index of the bold header row, boldRows: [...], freeze: true }
  function sheetXml(rows, opts) {
    const bold = {};
    (opts.boldRows || []).forEach((r) => { bold[r] = true; });
    if (opts.headerRow != null) bold[opts.headerRow] = true;

    let xml = XML_HEAD + '<worksheet xmlns="' + NS_MAIN + '">';
    if (opts.freeze && opts.headerRow != null) {
      xml += '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + (opts.headerRow + 1) + '" topLeftCell="A' + (opts.headerRow + 2) +
        '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
    }
    xml += '<cols>' + (opts.widths || []).map((w, i) =>
      '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols><sheetData>';
    rows.forEach((row, r) => {
      xml += '<row r="' + (r + 1) + '">';
      row.forEach((cell, c) => {
        if (cell === null || cell === undefined || cell === '') return;
        const ref = columnName(c) + (r + 1);
        const style = bold[r] ? ' s="1"' : '';
        if (typeof cell === 'number' && isFinite(cell)) {
          xml += '<c r="' + ref + '"' + style + '><v>' + cell + '</v></c>';
        } else {
          xml += '<c r="' + ref + '" t="inlineStr"' + style + '><is><t xml:space="preserve">' + esc(cell) + '</t></is></c>';
        }
      });
      xml += '</row>';
    });
    return xml + '</sheetData></worksheet>';
  }

  function workbook(sheets) {
    const n = sheets.length;
    const files = [];
    files.push({
      name: '[Content_Types].xml',
      data: XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        sheets.map((s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    });
    files.push({
      name: '_rels/.rels',
      data: XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="' + NS_REL + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    });
    files.push({
      name: 'xl/workbook.xml',
      data: XML_HEAD + '<workbook xmlns="' + NS_MAIN + '" xmlns:r="' + NS_REL + '"><sheets>' +
        sheets.map((s, i) => '<sheet name="' + esc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>',
    });
    files.push({
      name: 'xl/_rels/workbook.xml.rels',
      data: XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + NS_REL + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
        '<Relationship Id="rId' + (n + 1) + '" Type="' + NS_REL + '/styles" Target="styles.xml"/></Relationships>',
    });
    files.push({
      name: 'xl/styles.xml',
      data: XML_HEAD + '<styleSheet xmlns="' + NS_MAIN + '">' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    });
    sheets.forEach((s, i) => files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: sheetXml(s.rows, s.opts) }));
    return zip(files);
  }

  // ---------- The content of the Excel file ----------
  const round1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
  const pct1 = (v) => (v == null ? null : Math.round(v * 1000) / 10);
  const yesNo = (v) => (v ? 'Yes' : 'No');
  const stamp = (ts) => new Date(ts).toLocaleString('sv-SE');   // 2026-10-14 21:35:10, sorts correctly in Excel
  const mean = (arr) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);

  function buildWorkbook(range) {
    const now = Date.now();
    const win = S.windowFor(range, now);
    const list = S.pick(FL.store.events, win.start, win.end);
    const cur = S.compute(list);
    const a = cur.ai;
    const r = cur.real;
    const diff = (x, y) => (x == null || y == null ? null : round1(x - y));
    const placeholder = list.some((e) => e.labelSource === 'placeholder');

    const summary = [
      ['Feed Lens results'],
      ['Period', win.name.charAt(0).toUpperCase() + win.name.slice(1) + ' (' + new Date(win.start).toLocaleDateString('en-GB') + ' to ' + new Date(now).toLocaleDateString('en-GB') + ')'],
      ['Created', new Date(now).toLocaleString('en-GB')],
      ['Data', FL.store.isDemo ? 'Demo data (example videos, not real browsing)' : 'Recorded on this device'],
      ['Labels', FL.store.isDemo ? 'Example labels' : placeholder ? 'Placeholder labels, not real detections yet' : 'Detector labels'],
      ['Note', 'These numbers show patterns in browsing. They do not show that AI videos cause anything.'],
      [],
      ['Measure', 'Normal videos', 'AI videos', 'Difference (AI minus normal)'],
      ['Videos', r.n, a.n, a.n - r.n],
      ['Average watch time (seconds)', round1(r.watch), round1(a.watch), diff(round1(a.watch), round1(r.watch))],
      ['Share of video watched (%)', pct1(r.completion), pct1(a.completion), diff(pct1(a.completion), pct1(r.completion))],
      ['Skipped in under 3 seconds (%)', pct1(r.skip), pct1(a.skip), diff(pct1(a.skip), pct1(r.skip))],
      ['Replayed (%)', pct1(r.replays), pct1(a.replays), diff(pct1(a.replays), pct1(r.replays))],
      ['Liked (%)', pct1(r.like), pct1(a.like), diff(pct1(a.like), pct1(r.like))],
      ['Opened comments (%)', pct1(r.comment), pct1(a.comment), diff(pct1(a.comment), pct1(r.comment))],
      ['Saved (%)', pct1(r.save), pct1(a.save), diff(pct1(a.save), pct1(r.save))],
      ['Shared (%)', pct1(r.share), pct1(a.share), diff(pct1(a.share), pct1(r.share))],
      ['Any reaction (%)', pct1(r.any), pct1(a.any), diff(pct1(a.any), pct1(r.any))],
      ['Check-ins answered', r.moodN, a.moodN, null],
      ['Average mood after video (1 to 5)', round1(r.mood), round1(a.mood), diff(round1(a.mood), round1(r.mood))],
      [],
      ['AI share of all videos (%)', pct1(cur.share)],
    ];

    const videos = [[
      'Date and time', 'Label', 'Label source', 'Confidence (%)', 'Video length (s)', 'Watched (s)', 'Share watched (%)',
      'Replays', 'Liked', 'Opened comments', 'Saved', 'Shared', 'Mood after video (1 to 5)', 'Guessed it was AI',
    ]];
    list.slice().sort((x, y) => x.ts - y.ts).forEach((e) => {
      videos.push([
        stamp(e.ts),
        e.label === 'ai' ? 'Likely AI' : 'Likely real',
        e.labelSource === 'detector' ? 'Detector' : e.labelSource === 'placeholder' ? 'Placeholder' : 'Demo',
        Math.round(e.confidence * 100),
        e.durationSec,
        round1(e.watchSec),
        pct1(Math.min(1, e.watchSec / (e.durationSec || 1))),
        e.replays,
        yesNo(e.liked), yesNo(e.commented), yesNo(e.saved), yesNo(e.shared),
        e.checkin ? e.checkin.mood : '',
        e.checkin ? yesNo(e.checkin.guessedAI) : '',
      ]);
    });

    const daily = [[win.hourly ? 'Hour' : 'Day', 'Videos', 'Normal videos', 'AI videos', 'AI share (%)', 'Avg watch, normal (s)', 'Avg watch, AI (s)']];
    S.buckets(list, win).forEach((b) => {
      daily.push([
        b.tip, b.total, b.real, b.ai, pct1(b.share),
        round1(mean(b.events.filter((e) => e.label === 'real').map((e) => e.watchSec))),
        round1(mean(b.events.filter((e) => e.label === 'ai').map((e) => e.watchSec))),
      ]);
    });

    return workbook([
      { name: 'Summary', rows: summary, opts: { widths: [38, 18, 18, 28], boldRows: [0, 7] } },
      { name: 'Videos', rows: videos, opts: { widths: [20, 12, 14, 14, 16, 12, 16, 9, 8, 16, 8, 9, 22, 18], headerRow: 0, freeze: true } },
      { name: 'By day', rows: daily, opts: { widths: [18, 10, 15, 12, 13, 22, 20], headerRow: 0, freeze: true } },
    ]);
  }

  // The file handed to Mirror Feed. Only summary numbers: no URLs, captions, usernames or single events.
  // Keys are lower-case snake_case, the same as the Mirror donation preview.
  function buildMirrorFile() {
    const events = FL.store.events.slice();
    const cur = S.compute(events);
    const rate3 = (v) => (v == null ? null : Math.round(v * 1000) / 1000);
    const side = (s) => ({
      videos: s.n, avg_watch_sec: round1(s.watch), share_watched: rate3(s.completion), skipped_under_3s: rate3(s.skip),
      liked: rate3(s.like), opened_comments: rate3(s.comment), saved: rate3(s.save), shared: rate3(s.share),
    });
    const hours = new Array(24).fill(0);
    events.forEach((e) => { hours[new Date(e.ts).getHours()]++; });
    const times = events.map((e) => e.ts);
    const day = (ts) => new Date(ts).toISOString().slice(0, 10);
    return {
      schema: 'feed-lens-donation/1',
      source: 'feed_lens',
      data_origin: FL.store.isDemo ? 'demo' : 'recorded',
      label_source: events.some((e) => e.labelSource === 'detector') ? 'detector' : events.some((e) => e.labelSource === 'placeholder') ? 'placeholder' : 'demo',
      period: { from: times.length ? day(Math.min.apply(null, times)) : null, to: times.length ? day(Math.max.apply(null, times)) : null },
      videos_total: cur.n,
      ai_share: rate3(cur.share),
      behaviour: { ai: side(cur.ai), real: side(cur.real) },
      activity_by_hour: hours,
    };
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  FL.exporter = {
    // Saves an Excel file for the chosen period.
    xlsx: function (range) {
      const name = 'feed-lens-results-' + new Date().toISOString().slice(0, 10) + '.xlsx';
      download(buildWorkbook(range), name);
    },
    // Opens the printable report. In the print window, choose "Save as PDF".
    pdf: function (range) {
      window.open('report.html?range=' + encodeURIComponent(range), '_blank');
    },
    // Saves the summary file that Mirror Feed reads (step "Your data").
    mirror: function () {
      const name = 'feed-lens-donation-' + new Date().toISOString().slice(0, 10) + '.json';
      download(new Blob([JSON.stringify(buildMirrorFile(), null, 2)], { type: 'application/json' }), name);
    },
    zip: zip,                // used by the examples download
    save: download,
    // Hands the summary to the Mirror page that opens next. Same browser, same origin; Mirror reads it once and deletes it.
    handoff: function () {
      try { localStorage.setItem('fl.mirror_handoff', JSON.stringify(buildMirrorFile())); } catch (err) { /* storage blocked: Mirror starts empty */ }
    },
    _build: buildWorkbook,   // used by tests
    _mirrorFile: buildMirrorFile,
  };
})();
