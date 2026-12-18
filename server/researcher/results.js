// Researcher page, screen 4: results. Group totals on screen, one row per participant in the downloads.
(function () {
  const R = (window.Research = window.Research || {});
  let study = null, timer = null;

  const show = (v, unit) => (v === null || v === undefined ? '–' : v + (unit || ''));
  const signed = (v) => (v === null || v === undefined ? '–' : (v > 0 ? '+' : '') + v);

  // [label, how to read it from a group]
  const MEASURES = [
    ['Put into this group', (g) => show(g.assigned)],
    ['Sessions received', (g) => show(g.sessions)],
    ['Finished with the questions', (g) => show(g.finished)],
    ['Stopped early', (g) => show(g.stopped)],
    ['Posts seen (average)', (g) => show(g.posts_seen)],
    ['Campaign posts seen (average)', (g) => show(g.campaign_seen)],
    ['Seconds on a campaign post', (g) => show(g.seconds_campaign, ' s')],
    ['Seconds on another post', (g) => show(g.seconds_other, ' s')],
    ['Campaign posts liked', (g) => show(g.liked_campaign === null ? null : Math.round(g.liked_campaign), '%')],
    ['Other posts liked', (g) => show(g.liked_other === null ? null : Math.round(g.liked_other), '%')],
    ['Wind-farm statement, before (1 to 7)', (g) => show(g.target.before)],
    ['Wind-farm statement, after (1 to 7)', (g) => show(g.target.after)],
    ['Change in the wind-farm statement', (g) => signed(g.target.change)],
    ['Change in the slider (0 to 100)', (g) => signed(g.slider.change)],
    ['Change in the unrelated statements', (g) => signed(g.fillers)],
    ['Noticed a campaign ("yes")', (g) => show(g.noticed_yes, '%')],
    ['Discomfort (1 to 5, average)', (g) => show(g.discomfort)],
    ['People who tapped a link', (g) => show(g.link_people)],
    ['Link taps (all people)', (g) => show(g.link_taps)],
    ['Donated data', (g) => show(g.donated)],
  ];

  R.resultsPage = function (main) {
    clearInterval(timer);
    R.api('studies').then((data) => {
      const studies = data.studies;
      if (study === null || (study && study !== 'none' && !studies.some((s) => s.id === study))) {
        const first = studies.find((s) => s.published) || studies.find((s) => s.participants) || studies[0];
        study = first ? first.id : '';
      }
      build(main, studies);
    }).catch((e) => alert(e.message));
  };

  async function download(kind, error) {
    const res = await fetch('/api/researcher/export?study=' + encodeURIComponent(study) + '&kind=' + kind, { headers: { 'X-Researcher-Key': R.key() } });
    if (!res.ok) { error.textContent = 'The download did not work.'; return; }
    const text = await res.text();
    if (!text) { error.textContent = 'There is nothing to download yet.'; return; }
    const link = R.el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: 'mirror-' + kind + '-' + new Date().toISOString().slice(0, 10) + '.csv' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }

  function build(main, studies) {
    const el = R.el;
    const tiles = el('div', { class: 'grid-tiles' });
    const body = el('div', { class: 'results-body' });
    const stamp = el('span', { class: 'count' });
    const error = el('p', { class: 'error', role: 'alert' });
    const tile = (label, value) => el('div', { class: 'card tile' }, el('div', { class: 'tile-label' }, label), el('div', { class: 'tile-value' }, String(value)));

    async function refresh() {
      try {
        const data = await R.api('results?study=' + encodeURIComponent(study));
        const g = data.groups;
        const sum = (key) => g.reduce((s, x) => s + x[key], 0);
        tiles.replaceChildren(
          tile('Put into a group', data.assigned === null ? '–' : data.assigned),
          tile('Sessions received', data.sessions),
          tile('Stopped early', sum('stopped')),
          tile('High discomfort (4 or 5)', sum('discomfort_high')));
        if (!data.sessions && !data.assigned) {
          body.replaceChildren(el('section', { class: 'card' }, el('p', {}, 'No sessions yet. Publish the study, then take part in the app.')));
        } else {
          body.replaceChildren(el('section', { class: 'card' },
            el('div', { class: 'card-head' }, el('div', {}, el('h3', {}, 'Groups side by side'), el('p', {}, 'Averages per person. "–" means there is nothing to count yet.'))),
            el('div', { class: 'table-host' }, el('table', { class: 'data' },
              el('thead', {}, el('tr', {}, el('th', {}, 'Measure'), g.map((x) => el('th', { class: 'num' }, x.name)))),
              el('tbody', {}, MEASURES.map(([label, read]) => el('tr', {}, el('td', {}, label), g.map((x) => el('td', { class: 'num' }, read(x))))))))),
          Math.min(...g.map((x) => x.finished)) < 15 ? el('p', { class: 'count' }, 'These groups are still very small, so differences can easily be chance. Follow the analysis you registered, and do not change the study because of what you see here.') : '');
        }
        stamp.textContent = 'Updated ' + new Date().toLocaleTimeString('en-GB') + ' · refreshes every 10 seconds';
      } catch (e) { error.textContent = e.message; clearInterval(timer); }
    }

    const select = el('select', { 'aria-label': 'Study', onchange: (e) => { study = e.target.value; refresh(); } },
      studies.map((s) => el('option', { value: s.id }, s.name + (s.published ? ' (published)' : ''))),
      el('option', { value: 'none' }, 'Sessions outside a study'));
    select.value = study;

    // Withdrawal: a participant quotes the code from their last screen.
    const code = el('input', { maxlength: 8, placeholder: 'Participant code', 'aria-label': 'Participant code', autocomplete: 'off' });
    const removed = el('span', { class: 'count' });
    const remove = el('button', { class: 'btn-ghost', type: 'button', onclick: async () => {
      removed.textContent = '';
      error.textContent = '';
      const value = code.value.trim().toUpperCase();
      if (value.length !== 8) { removed.textContent = 'A code has 8 characters.'; return; }
      if (!window.confirm('Delete the session ' + value + ' for good? This cannot be undone.')) return;
      try { await R.api('results/delete', { code: value }); code.value = ''; removed.textContent = 'Deleted.'; refresh(); } catch (e) { removed.textContent = e.message; }
    } }, 'Delete this session');

    main.replaceChildren(
      el('div', { class: 'topbar' },
        el('div', { class: 'titles' }, el('div', { class: 'accent two-tone' }), el('h1', {}, 'Results'), el('p', {}, 'How the groups compare so far.')),
        el('div', { class: 'controls study' }, select)),
      tiles, body,
      el('section', { class: 'card study' },
        el('div', { class: 'card-head' }, el('div', {}, el('h3', {}, 'Download the data'), el('p', {}, 'CSV files for Excel, R or Python. Participants appear under their random code only. Keep the files on the university computer or server.'))),
        el('div', { class: 'status-row' },
          el('button', { class: 'btn', type: 'button', onclick: () => download('participants', error) }, 'One row per participant'),
          el('button', { class: 'btn-ghost', type: 'button', onclick: () => download('posts', error) }, 'One row per post seen'))),
      el('section', { class: 'card study' },
        el('div', { class: 'card-head' }, el('div', {}, el('h3', {}, 'A participant withdraws'), el('p', {}, 'Possible until 14 days after the session. Enter the code they were shown.'))),
        el('div', { class: 'status-row' }, code, remove, removed)),
      stamp, error);

    refresh();
    clearInterval(timer);
    timer = setInterval(() => {
      if (!stamp.isConnected) clearInterval(timer);
      else if (document.visibilityState === 'visible') refresh();
    }, 10000);
  }
})();
