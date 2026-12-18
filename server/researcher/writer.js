// Researcher page: "Write with AI". The server asks the AI for drafts; the researcher reads them, changes what they
// like and adds the ticked ones to the post bank. All text is added with textContent or as field values, never as HTML.
(function () {
  const R = (window.Research = window.Research || {});
  const form = { topic: '', about: '', language: 'en', count: 10, model: '', collection: 'everyday' };   // kept while the page is open
  const AT_ONCE = 5;

  R.writerDialog = function (done) {
    const el = R.el;
    const dialog = el('dialog', { class: 'picker writer', 'aria-label': 'Write with AI' });
    const fields = el('div', { class: 'writer-fields' }, el('p', { class: 'count' }, 'Looking for the AI ...'));
    const list = el('div', { class: 'writer-list' });
    const status = el('p', { class: 'count', role: 'status' });
    const error = el('p', { class: 'error', role: 'alert' });
    let drafts = [], busy = false, added = 0;
    const write = el('button', { class: 'btn', type: 'button', disabled: true }, 'Write');
    const add = el('button', { class: 'btn', type: 'button', disabled: true }, 'Add ticked posts');
    const close = el('button', { class: 'btn-ghost', type: 'button', onclick: () => dialog.close() }, 'Close');

    const update = () => {
      const ticked = drafts.filter((d) => d.use).length;
      add.disabled = busy || !ticked;
      add.textContent = ticked ? 'Add ' + ticked + (ticked === 1 ? ' post' : ' posts') + ' to the bank' : 'Add ticked posts';
      write.disabled = busy || !form.model;
    };
    const card = (draft) => {
      const tick = el('input', { type: 'checkbox', 'aria-label': 'Use this post' });
      tick.checked = draft.use;
      tick.addEventListener('change', () => { draft.use = tick.checked; update(); });
      const caption = el('textarea', { maxlength: 500, rows: 2, dir: 'auto', 'aria-label': 'Caption' });
      caption.value = draft.post.caption;
      caption.addEventListener('input', () => { draft.post.caption = caption.value; });
      draft.node = el('div', { class: 'draft' }, tick, el('div', {}, el('b', {}, draft.post.handle), caption,
        draft.post.comments.map((c) => el('div', { class: 'draft-comment', dir: 'auto' }, el('b', {}, c.handle + ' '), c.text))));
      return draft.node;
    };

    write.addEventListener('click', async () => {
      busy = true;
      error.textContent = '';
      drafts = [];
      list.replaceChildren();
      update();
      let failures = 0;
      while (drafts.length < form.count && failures < 2 && dialog.isConnected) {
        status.textContent = 'Writing ... ' + drafts.length + ' of ' + form.count + ' (about 5 seconds per post)';
        try {
          const data = await R.api('write', Object.assign({}, form, { count: Math.min(AT_ONCE, form.count - drafts.length), drafted: drafts.map((d) => d.post.caption) }));
          data.posts.forEach((post) => {
            const draft = { post: post, use: true };
            drafts.push(draft);
            list.append(card(draft));
          });
          update();
        } catch (e) { failures++; error.textContent = e.message; }
      }
      busy = false;
      status.textContent = drafts.length ? drafts.length + ' drafts. Read them, change them or untick bad ones.' : '';
      update();
    });

    add.addEventListener('click', async () => {
      busy = true;
      error.textContent = '';
      update();
      try {
        for (const draft of drafts.filter((d) => d.use)) {
          await R.api('posts', draft.post);          // one by one, so nothing is added twice after an error
          drafts = drafts.filter((d) => d !== draft);
          draft.node.remove();
          added++;
        }
        status.textContent = added + ' posts added to the bank.';
      } catch (e) { error.textContent = e.message; }
      busy = false;
      update();
    });

    const bind = (node, name) => {
      node.value = form[name];
      node.addEventListener('change', () => { form[name] = name === 'count' ? Number(node.value) : node.value; update(); });
      node.addEventListener('input', () => { if (name === 'about') form.about = node.value; });
      return node;
    };
    const select = (name, pairs) => bind(el('select', {}, pairs.map(([v, label]) => el('option', { value: v }, label))), name);

    R.api('writer').then((data) => {
      if (!data.models.length) { fields.replaceChildren(el('p', { class: 'error' }, 'The AI is not running. Open the Ollama app, close this window and try again.')); return; }
      if (!data.models.includes(form.model)) form.model = data.models[0];
      if (!R.topics().includes(form.topic)) form.topic = R.topics()[0];
      fields.replaceChildren(
        el('label', { class: 'wide' }, 'What should the posts be about? (optional)', bind(el('input', { maxlength: 300, placeholder: 'for example: kittens, or cooking with cast iron' }), 'about')),
        el('label', {}, 'Topic', select('topic', R.topics().map((t) => [t, R.cap(t)]))),
        el('label', {}, 'Language', select('language', [['en', 'English'], ['de', 'German'], ['ur', 'Urdu']])),
        el('label', {}, 'How many', select('count', [5, 10, 20, 50].map((n) => [n, String(n)]))),
        el('label', {}, 'Collection', select('collection', [['everyday', 'Everyday'], ['campaign', 'Campaign']])),
        el('label', {}, 'AI model', select('model', data.models.map((m) => [m, m]))));
      update();
    }).catch((e) => { error.textContent = e.message; });

    dialog.append(el('h2', {}, 'Write with AI'),
      el('p', { class: 'count' }, 'The AI runs on this computer. The posts are invented and have no pictures. Read every draft before you add it.'),
      fields, el('div', { class: 'status-row' }, write, add, close), status, error, list);
    dialog.addEventListener('close', () => { dialog.remove(); if (added) done(); });
    document.body.append(dialog);
    dialog.showModal();
  };
})();
