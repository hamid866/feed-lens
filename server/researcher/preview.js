// Researcher page, screen 3: the feed of a study group as a participant would see it. Nothing here is recorded.
(function () {
  const R = (window.Research = window.Research || {});
  let studies = [], labels = {};
  let studyId = '', group = 0, seed = 1, marks = true;
  const interests = ['food', 'travel'];

  R.previewPage = function (main) {
    R.api('studies').then((data) => {
      studies = data.studies;
      labels = data.labels;
      if (!studies.some((s) => s.id === studyId)) {
        const first = studies.find((s) => s.published) || studies[0];
        studyId = first ? first.id : '';
        group = 0;
      }
      draw(main);
    }).catch((e) => alert(e.message));
  };

  function draw(main) {
    const el = R.el;
    const head = el('div', { class: 'topbar' }, el('div', { class: 'titles' }, el('div', { class: 'accent two-tone' }), el('h1', {}, 'Preview'),
      el('p', {}, 'The feed of one group, as a participant would see it. Only saved changes are shown. Nothing is recorded here.')));
    const study = studies.find((s) => s.id === studyId);
    if (!study) { main.replaceChildren(head, el('p', {}, 'No study yet. Make one on the Study screen.')); return; }
    if (group >= study.groups.length) group = 0;

    const phone = el('div', { class: 'preview-phone' + (marks ? ' mark-injected' : '') });
    const info = el('p', { class: 'count' });
    const error = el('p', { class: 'error', role: 'alert' });
    const next = el('button', { class: 'btn-ghost', type: 'button' }, 'Jump to next injected post');

    async function show() {
      error.textContent = '';
      try {
        const posts = new Map(R.posts().map((p) => [p.id, p]));
        const design = { feed_length: study.feed_length, mode: study.mode, items: study.groups[group].items };
        const rows = window.FeedBuild.build(design, R.posts(), interests, 0.5, seed).map((row) => ({ post: posts.get(row.id), label: row.label, injected: row.injected })).filter((r) => r.post);
        phone.replaceChildren(window.FeedView(rows, labels, { marks: true, layout: study.layout }));
        const places = rows.map((r, i) => (r.injected ? i + 1 : 0)).filter(Boolean);
        info.textContent = rows.length + ' posts. ' + (places.length ? 'Injected at position ' + places.join(', ') + '.' : 'No injected posts in this group.');
        next.hidden = !places.length;
      } catch (e) { error.textContent = e.message; }
    }
    next.addEventListener('click', () => {
      const scroll = phone.querySelector('.fv-scroll');
      const list = [...scroll.querySelectorAll('.fv-injected')];
      if (!list.length) return;
      const target = list.find((n) => n.offsetTop > scroll.scrollTop + 8) || list[0];
      scroll.scrollTo({ top: target.offsetTop });
    });

    const studySelect = el('select', { onchange: (e) => { studyId = e.target.value; group = 0; draw(main); } }, studies.map((s) => el('option', { value: s.id }, s.name + (s.published ? ' (published)' : ''))));
    studySelect.value = studyId;
    const groupSelect = el('select', { onchange: (e) => { group = Number(e.target.value); show(); } }, study.groups.map((g, i) => el('option', { value: i }, g.name)));
    groupSelect.value = group;
    const chips = el('div', { class: 'chips-row' }, R.topics().map((t) => el('button', { type: 'button', 'aria-pressed': String(interests.includes(t)), onclick: (e) => {
      const at = interests.indexOf(t);
      if (at >= 0) interests.splice(at, 1); else interests.push(t);
      e.target.setAttribute('aria-pressed', String(at < 0));
      show();
    } }, R.cap(t))));
    const mark = el('input', { type: 'checkbox' });
    mark.checked = marks;
    mark.addEventListener('change', () => { marks = mark.checked; phone.classList.toggle('mark-injected', marks); });

    main.replaceChildren(head, el('div', { class: 'preview-layout' },
      el('section', { class: 'card study preview-controls' },
        el('label', {}, 'Study', studySelect),
        el('label', {}, 'Group', groupSelect),
        el('div', {}, el('label', {}, "Participant's topics"), chips),
        el('label', { class: 'tick' }, mark, 'Mark injected posts (participants never see the mark)'),
        el('div', { class: 'status-row' }, next, el('button', { class: 'btn-ghost', type: 'button', onclick: () => { seed++; show(); } }, 'Another participant')),
        info, error),
      phone));
    show();
  }
})();
