// Researcher page, screen 2: studies. Groups, injected posts, the recommender setting, a check of the feed order
// and publishing. All text from the server is added with textContent, never as HTML.
(function () {
  const R = (window.Research = window.Research || {});
  let studies = [], modes = {}, labels = {};
  let current = null;        // the study being edited (a copy)
  let currentId = '';
  let dirty = false;
  let message = '';
  const interests = [];      // topics of an imagined participant, only for the check of the feed order
  const copy = (o) => JSON.parse(JSON.stringify(o));

  async function load(selectId) {
    const data = await R.api('studies');
    studies = data.studies; modes = data.modes; labels = data.labels;
    const found = studies.find((s) => s.id === selectId) || studies.find((s) => s.published) || studies[0];
    current = found ? copy(found) : null;
    currentId = found ? found.id : '';
    dirty = false;
  }

  R.studyPage = function (main) {
    load(currentId).then(() => draw(main)).catch((e) => alert(e.message));
  };

  function draw(main) {
    const el = R.el;
    const posts = new Map(R.posts().map((p) => [p.id, p]));
    const locked = !!(current && (current.published || current.participants));
    const live = !!(current && current.published);
    const error = el('p', { class: 'error', role: 'alert' }, message);
    message = '';
    const state = el('span', { class: 'count' });
    const mark = () => { dirty = true; state.textContent = 'Not saved yet'; };
    const redraw = () => draw(main);
    const guard = (fn) => async () => {
      error.textContent = '';
      try { await fn(); } catch (e) { error.textContent = e.message; }
    };
    const save = async () => {
      const result = await R.api('studies', Object.assign({}, current, { id: currentId || undefined }));
      await load(result.id);
      redraw();
    };

    const picker = el('select', { 'aria-label': 'Study', onchange: (e) => {
      if (dirty && !window.confirm('Leave without saving your changes?')) { e.target.value = currentId; return; }
      load(e.target.value).then(redraw);
    } }, studies.map((s) => el('option', { value: s.id }, s.name + (s.published ? ' (published)' : ''))), !currentId && current ? el('option', { value: '' }, current.name) : null);
    picker.value = currentId;

    const newStudy = () => {
      if (dirty && !window.confirm('Leave without saving your changes?')) return;
      current = { name: 'New study', feed_length: 36, mode: 'interests', timer: true, layout: 'instagram', groups: [{ name: 'Group A', items: [] }, { name: 'Group B', items: [] }] };
      currentId = '';
      dirty = true;
      redraw();
    };

    const head = el('div', { class: 'topbar' },
      el('div', { class: 'titles' }, el('div', { class: 'accent two-tone' }), el('h1', {}, 'Study'),
        el('p', {}, 'Which group sees which injected posts, and how the other posts are picked.')),
      el('div', { class: 'controls study' }, studies.length || current ? picker : null, el('button', { class: 'btn', type: 'button', onclick: newStudy }, 'New study')));

    if (!current) { main.replaceChildren(head, el('p', {}, 'No study yet. Make the first one with "New study".')); return; }

    const field = (node, name, number) => {
      node.value = current[name];
      node.disabled = locked;
      node.addEventListener('input', () => { current[name] = number ? Number(node.value) : node.value; mark(); });
      return node;
    };

    // ----- Settings -----
    const timer = el('input', { type: 'checkbox' });
    timer.checked = current.timer !== false;
    timer.disabled = locked;
    timer.addEventListener('change', () => { current.timer = timer.checked; mark(); });
    const look = el('select', {}, el('option', { value: 'instagram' }, 'Photo feed (like Instagram)'), el('option', { value: 'tiktok' }, 'Short videos (like TikTok)'));
    look.value = current.layout || 'instagram';
    look.disabled = locked;
    look.addEventListener('change', () => { current.layout = look.value; mark(); });
    const settings = el('section', { class: 'card study' },
      el('div', { class: 'study-fields' },
        el('label', {}, 'App look', look),
        el('label', {}, 'Study name', field(el('input', { maxlength: 80 }), 'name')),
        el('label', {}, 'Posts in the feed', field(el('input', { type: 'number', min: 5, max: 200 }), 'feed_length', true)),
        el('label', {}, 'How ordinary posts are picked', field(el('select', {}, Object.keys(modes).map((m) => el('option', { value: m }, R.cap(m)))), 'mode'))),
      el('p', { class: 'count', style: 'margin-top:10px' }, modes[current.mode] + '. Campaign posts only appear where you inject them.'),
      el('label', { class: 'timer-switch' }, timer, '30-minute timer (off: people scroll as long as they like)'));
    settings.querySelectorAll('select')[1].addEventListener('change', () => { settings.querySelector('p').textContent = modes[current.mode] + '. Campaign posts only appear where you inject them.'; });

    // ----- Groups -----
    const groups = el('div', { class: 'groups' }, current.groups.map((group, g) => {
      const name = el('input', { maxlength: 40, 'aria-label': 'Group name' });
      name.value = group.name; name.disabled = locked;
      name.addEventListener('input', () => { group.name = name.value; mark(); });
      const rows = group.items.map((item, i) => {
        const post = posts.get(item.post);
        const position = el('input', { type: 'number', min: 1, max: current.feed_length, 'aria-label': 'Position' });
        position.value = item.position; position.disabled = locked;
        position.addEventListener('input', () => { item.position = Number(position.value); mark(); });
        const label = el('select', { 'aria-label': 'Label shown on the post' }, Object.keys(labels).map((k) => el('option', { value: k }, labels[k])));
        label.value = item.label; label.disabled = locked;
        label.addEventListener('change', () => { item.label = label.value; mark(); });
        return el('div', { class: 'inject' }, post ? R.art(post) : el('div'),
          el('div', { style: 'min-width:0' }, el('div', { class: 'who' }, post ? post.handle : 'Missing post'), el('div', { class: 'cap' }, post ? post.caption : '')),
          locked ? el('span') : el('button', { class: 'btn-ghost small-btn', type: 'button', 'aria-label': 'Remove from group', onclick: () => { group.items.splice(i, 1); dirty = true; redraw(); } }, '✕'),
          el('div', { class: 'set' }, 'Position', position, 'Label', label));
      });
      return el('section', { class: 'card study' },
        el('div', { class: 'group-head' }, name,
          !locked && current.groups.length > 1 ? el('button', { class: 'btn-ghost small-btn', type: 'button', onclick: () => {
            if (group.items.length && !window.confirm('Remove this group and its injected posts?')) return;
            current.groups.splice(g, 1); dirty = true; redraw();
          } }, 'Remove group') : null),
        rows.length ? rows : el('p', { class: 'count' }, 'No injected posts: this group sees only ordinary posts.'),
        locked ? null : el('button', { class: 'btn-ghost small-btn', type: 'button', style: 'margin-top:10px', onclick: () => choosePost(group, redraw) }, 'Inject a post'));
    }));

    const groupBar = el('div', { class: 'status-row' },
      !locked && current.groups.length < 6 ? el('button', { class: 'btn-ghost small-btn', type: 'button', onclick: () => {
        let n = current.groups.length;
        let candidate;
        do { candidate = 'Group ' + String.fromCharCode(65 + n++); } while (current.groups.some((x) => x.name === candidate));
        current.groups.push({ name: candidate, items: [] }); dirty = true; redraw();
      } }, 'Add group') : null);

    // ----- Save and publish -----
    const actions = el('div', { class: 'status-row' },
      el('span', { class: live ? 'badge-live' : 'badge-draft' }, live ? 'Published' : locked ? 'Closed' : 'Draft'),
      current.participants ? el('span', { class: 'count' }, current.participants + ' people assigned. The design can no longer change.') : null,
      locked ? null : el('button', { class: 'btn', type: 'button', onclick: guard(save) }, 'Save'),
      el('button', { class: live ? 'btn-ghost' : 'btn', type: 'button', onclick: guard(async () => {
        if (!locked) await save();
        await R.api('studies/publish', { id: currentId, publish: !live });
        await load(currentId);
        redraw();
      }) }, live ? (current.participants ? 'Stop (unpublish)' : 'Unpublish to edit') : locked ? 'Publish again' : 'Save and publish'),
      currentId ? el('button', { class: 'btn-ghost', type: 'button', onclick: () => {
        if (dirty && !window.confirm('Copy the study with your unsaved changes?')) return;
        current = { name: (current.name + ' (copy)').slice(0, 80), feed_length: current.feed_length, mode: current.mode, timer: current.timer !== false, layout: current.layout || 'instagram', groups: copy(current.groups) };
        currentId = '';
        dirty = true;
        redraw();
      } }, 'Copy study') : null,
      !locked && currentId ? el('button', { class: 'btn-ghost', type: 'button', onclick: guard(async () => {
        if (!window.confirm('Delete the study "' + current.name + '"? The posts stay in the bank.')) return;
        await R.api('studies/delete', { id: currentId });
        currentId = '';
        await load('');
        redraw();
      }) }, 'Delete study') : null,
      state);

    // ----- Check the feed order -----
    const order = el('ol', { class: 'order' });
    const which = el('select', { 'aria-label': 'Group to check' }, current.groups.map((x, i) => el('option', { value: i }, x.name)));
    const showOrder = guard(async () => {
      const design = { feed_length: current.feed_length, mode: current.mode, items: current.groups[Number(which.value)].items };
      order.replaceChildren(...window.FeedBuild.build(design, R.posts(), interests, 0.5, 'check').map((row, i) => {
        const post = posts.get(row.id) || { handle: '?', caption: '', topic: '' };
        return el('li', { class: row.injected ? 'injected' : '' }, el('span', { class: 'n' }, String(i + 1)),
          el('span', { class: 't' }, post.handle + ' · ' + post.caption),
          el('span', { class: 'k' }, row.injected ? 'INJECTED' + (row.label ? ' · ' + labels[row.label] : '') : R.cap(post.topic)));
      }));
    });
    const chips = el('div', { class: 'chips-row' }, R.topics().map((t) => el('button', { type: 'button', 'aria-pressed': String(interests.includes(t)), onclick: (e) => {
      const at = interests.indexOf(t);
      if (at >= 0) interests.splice(at, 1); else interests.push(t);
      e.target.setAttribute('aria-pressed', String(at < 0));
    } }, R.cap(t))));
    const check = el('section', { class: 'card study' },
      el('div', { class: 'card-head' }, el('div', {}, el('h3', {}, 'Check the feed order'),
        el('p', {}, 'Pick the topics of an imagined participant, then see what a group would get.'))),
      chips,
      el('div', { class: 'status-row', style: 'margin-top:12px' }, which, el('button', { class: 'btn-ghost', type: 'button', onclick: showOrder }, 'Show feed')),
      order);

    // What the January ethics application describes. Anything else needs a word with the supervisor first.
    const beyond = [];
    if (current.groups.length !== 2) beyond.push('it has ' + current.groups.length + ' groups instead of two');
    if (Number(current.feed_length) !== 36) beyond.push('the feed has ' + current.feed_length + ' posts instead of 36');
    if (current.mode !== 'interests') beyond.push('ordinary posts are not picked by topics');
    if (current.groups.some((x) => x.items.some((i) => i.label))) beyond.push('it shows labels, which the application says are not shown');
    if (current.timer === false) beyond.push('the 30-minute timer is off');
    if (current.layout === 'tiktok') beyond.push('it looks like a short-video app');
    const linked = new Set(current.groups.flatMap((x) => x.items.map((i) => i.post)));
    if (R.posts().some((p) => p.link && (p.collection === 'everyday' || linked.has(p.id)))) beyond.push('some posts have links to outside pages');
    if (R.posts().some((p) => p.written_by && (p.collection === 'everyday' || linked.has(p.id)))) beyond.push('some post texts were written by AI');
    const note = beyond.length ? el('p', { class: 'error' }, 'Different from your ethics application: ' + beyond.join('; ') + '. Fine for testing, not for real participants yet.') : null;

    const here = ['localhost', '127.0.0.1'].includes(location.hostname);
    const join = live ? el('p', { class: 'help-live' }, 'This study is running. People take part at ',
      el('a', { href: here ? '/?dev=1' : '/', target: '_blank', rel: 'noopener' }, location.origin + (here ? '/?dev=1' : '')), here ? ' (practice: this computer only, the login code fills itself in).' : '.') : null;
    main.replaceChildren(head, settings, groups, groupBar, actions, error, join || '', note || '',
      el('p', { class: 'count' }, 'Use only invented content. Real participants take part only after the ethics approval.'), check);
    if (dirty) state.textContent = 'Not saved yet';
  }

  // ----- Choose a post from the bank -----
  function choosePost(group, done) {
    const el = R.el;
    const dialog = el('dialog', { class: 'picker', 'aria-label': 'Inject a post' });
    const list = el('div', { class: 'pick-list' });
    const search = el('input', { type: 'search', placeholder: 'Search account or text', 'aria-label': 'Search' });
    const kind = el('select', { 'aria-label': 'Collection' }, el('option', { value: 'campaign' }, 'Campaign'), el('option', { value: 'everyday' }, 'Everyday'), el('option', { value: '' }, 'All posts'));
    const used = new Set(group.items.map((i) => i.post));
    const nextFree = () => {
      const taken = new Set(group.items.map((i) => i.position));
      let n = group.items.length ? Math.max(...taken) + 4 : 3;
      if (n > current.feed_length) n = 1;
      while (taken.has(n) && n < current.feed_length) n++;
      return n;
    };
    const show = () => {
      const q = search.value.toLowerCase();
      const found = R.posts().filter((p) => !used.has(p.id) && (!kind.value || p.collection === kind.value) && (!q || (p.handle + ' ' + p.caption + ' ' + (p.headline || '')).toLowerCase().includes(q)));
      list.replaceChildren(...found.map((p) => el('div', { class: 'pick' }, R.art(p),
        el('div', { style: 'min-width:0' }, el('b', {}, p.handle), el('div', {}, p.headline || p.caption)),
        el('button', { class: 'btn-ghost small-btn', type: 'button', onclick: () => {
          group.items.push({ post: p.id, position: nextFree(), label: '' });
          dirty = true;
          dialog.close();
          done();
        } }, 'Add'))));
      if (!found.length) list.append(el('p', { class: 'count' }, 'No posts match. You can create one on the Posts screen.'));
    };
    search.addEventListener('input', show);
    kind.addEventListener('change', show);
    dialog.append(el('div', { class: 'status-row' }, search, kind), list, el('button', { class: 'btn-ghost', type: 'button', onclick: () => dialog.close() }, 'Close'));
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    show();
    dialog.showModal();
  }
})();
