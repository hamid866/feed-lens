// Researcher page, screen 1: the post bank. Plain JavaScript, no libraries.
// All text from the bank is added with textContent, never as HTML.
(function () {
  const root = document.getElementById('root');
  const HUES = { fitness: 150, food: 28, travel: 205, music: 285, football: 120, gaming: 255, memes: 48, tech: 190, fashion: 330, art: 10, pets: 70, news: 220, dating: 345, knitting: 170, cooking: 18, kittens: 40, makeup: 315 };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  const R = (window.Research = window.Research || {});   // shared with study.js
  const pageOf = () => ({ '#study': 'study', '#preview': 'preview', '#results': 'results' })[location.hash] || 'posts';
  let page = pageOf();
  let key = '';
  try { key = sessionStorage.getItem('mirror.researcher') || localStorage.getItem('mirror.researcher') || ''; } catch (e) { /* storage blocked */ }
  let posts = [];
  let topics = [];
  const filter = { text: '', topic: '', collection: '' };

  // ---------- Small helper to build elements ----------
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach((k) => {
      if (k.startsWith('on')) node.addEventListener(k.slice(2), attrs[k]);
      else if (k === 'class') node.className = attrs[k];
      else if (attrs[k] !== false && attrs[k] != null) node.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    children.flat().forEach((c) => { if (c != null && c !== false) node.append(c); });
    return node;
  }

  // ---------- Server ----------
  async function api(path, body) {
    const res = await fetch('/api/researcher/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-Researcher-Key': key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { signOut(data.error); throw new Error(data.error); }
    if (!res.ok) throw new Error(data.error || 'The server did not answer.');
    return data;
  }
  async function uploadVideo(file) {
    if (file.size > 40 * 1024 * 1024) throw new Error('The video is too large. The limit is 40 MB.');
    const res = await fetch('/api/researcher/videos', { method: 'POST', headers: { 'X-Researcher-Key': key, 'Content-Type': 'video/mp4' }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The server did not answer.');
    return data.video;
  }
  async function load() {
    const data = await api('posts');
    posts = data.posts;
    topics = data.topics;
  }

  // ---------- Key screen ----------
  function signOut(message) {
    key = '';
    try { sessionStorage.removeItem('mirror.researcher'); localStorage.removeItem('mirror.researcher'); } catch (e) { /* storage blocked */ }
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    const input = el('input', { type: 'password', autocomplete: 'off', id: 'key', required: true });
    const error = el('p', { class: 'error', role: 'alert' }, message || '');
    // Ticked already only on your own computer; on a server the researcher decides.
    const remember = el('input', { type: 'checkbox' });
    remember.checked = ['localhost', '127.0.0.1'].includes(location.hostname);
    const form = el('form', { class: 'card', onsubmit: async (e) => {
      e.preventDefault();
      key = input.value.trim();
      try {
        await load();
        try { (remember.checked ? localStorage : sessionStorage).setItem('mirror.researcher', key); } catch (err) { /* storage blocked */ }
        shell();
      } catch (err) { error.textContent = err.message; }
    } },
      el('h1', {}, 'Mirror Feed Research'),
      el('p', {}, 'Enter your researcher key or password.'),
      el('p', { class: 'count' }, 'Forgot it? Run "python3 ~/feed-lens/server/set_key.py" in Terminal to choose a new password.'),
      el('div', { class: 'field' }, el('label', { for: 'key' }, 'Researcher key'), input),
      el('label', { class: 'remember' }, remember, 'Remember me on this computer'),
      error,
      el('button', { class: 'btn', type: 'submit' }, 'Open'));
    root.replaceChildren(el('div', { class: 'key-screen' }, form));
    input.focus();
  }

  // ---------- A post's picture ----------
  function art(post) {
    const hue = post.collection === 'campaign' ? 8 : HUES[post.topic] || 220;
    const box = el('div', { class: 'art' });
    if (post.video) box.append(el('video', { src: '/media/' + post.video + '.mp4', preload: 'metadata', muted: '', playsinline: '', controls: '' }));
    else if (post.image) box.append(el('img', { src: '/media/' + post.image + '.jpg', alt: '', loading: 'lazy' }));
    else box.style.background = 'linear-gradient(135deg, hsl(' + hue + ' 70% 40%), hsl(' + ((hue + 40) % 360) + ' 70% 24%))';
    if (post.headline) box.append(el('span', { class: 'headline' }, post.headline));
    if (post.kind === 'video' && !post.video) box.append(el('span', { class: 'play' }, '▶ Video'));
    return box;
  }

  // ---------- The list ----------
  const grid = el('div', { class: 'posts' });
  const counter = el('span', { class: 'count' });

  function visible() {
    const q = filter.text.toLowerCase();
    return posts.filter((p) => (!filter.topic || p.topic === filter.topic) && (!filter.collection || p.collection === filter.collection) &&
      (!q || (p.handle + ' ' + p.caption + ' ' + (p.headline || '')).toLowerCase().includes(q)));
  }
  function card(post) {
    const remove = el('button', { class: 'btn-ghost', type: 'button' }, 'Delete');
    const actions = el('div', { class: 'actions' }, el('button', { class: 'btn-ghost', type: 'button', onclick: () => edit(post) }, 'Edit'), remove);
    remove.addEventListener('click', () => {   // a second click is needed, so nothing is deleted by accident
      if (remove.dataset.sure) {
        api('posts/delete', { id: post.id }).then(load).then(draw).catch((e) => alert(e.message));
        return;
      }
      remove.dataset.sure = '1';
      remove.textContent = 'Click again to delete';
      setTimeout(() => { delete remove.dataset.sure; remove.textContent = 'Delete'; }, 4000);
    });
    return el('article', { class: 'post-card', 'data-id': post.id }, art(post), el('div', { class: 'body' },
      el('div', { class: 'who' }, post.handle),
      el('div', { class: 'cap' }, post.caption),
      el('div', { class: 'tags' }, el('span', {}, cap(post.topic)), post.collection === 'campaign' ? el('span', { class: 'campaign' }, 'Campaign') : null,
        (post.comments || []).length ? el('span', {}, post.comments.length + (post.comments.length === 1 ? ' comment' : ' comments')) : null,
        post.ai_made ? el('span', {}, 'AI picture') : null,
        post.link ? el('span', {}, 'Link') : null,
        post.written_by ? el('span', {}, 'AI text') : null),
      actions));
  }
  function draw() {
    const list = visible();
    counter.textContent = list.length + ' of ' + posts.length + ' posts';
    grid.replaceChildren(...list.slice(0, 200).map(card));      // thousands of cards would make the page slow
    if (list.length > 200) grid.append(el('p', { class: 'count' }, 'The first 200 are shown. Use the search or the filters to find others.'));
    if (!list.length) grid.append(el('p', { class: 'count' }, 'No posts match.'));
  }

  // A short instruction at the top of every screen, so that nobody has to guess what to do.
  const HELP = {
    posts: ['Make posts', 'Press "New post" to write one yourself, or "Write with AI". Everyday posts are normal content. Campaign posts are the ones you want to test.', 'study', 'Next: Study'],
    study: ['Make a study', 'Press "New study". In a group press "Inject a post" and choose your post. Then press "Save and publish".', 'preview', 'Next: Preview'],
    preview: ['Check the feed', 'Choose a group and scroll. This is what a participant sees. Nothing is recorded here.', 'results', 'Next: Results'],
    results: ['Read the results', 'After people have taken part, compare the groups here and download the files for your analysis.', 'posts', 'Back to Posts'],
  };
  function helpBox() {
    const [title, text, next, label] = HELP[page];
    const step = Object.keys(HELP).indexOf(page) + 1;
    const box = el('div', { class: 'help' },
      el('div', { class: 'help-row' }, el('div', {}, el('b', {}, 'Step ' + step + ' of 4: ' + title + '. '), text), el('a', { class: 'btn-ghost', href: '#' + next }, label + ' →')));
    if (page === 'posts') api('studies').then((data) => {
      const live = data.studies.find((s) => s.published);
      if (live) box.append(el('p', { class: 'help-lock' }, '🔒 The study "' + live.name + '" is published, so its everyday posts are locked. To add or change posts, ',
        el('a', { href: '#study' }, 'open Study'), ' and press "' + (live.participants ? 'Stop (unpublish)' : 'Unpublish to edit') + '".'));
    }).catch(() => { /* the page below shows its own error */ });
    return box;
  }

  function shell() {
    const main = el('main', { class: 'main' });
    const link = (id, text) => el('a', { href: '#' + id, 'aria-current': page === id ? 'page' : false }, text);
    root.replaceChildren(el('div', { class: 'app' },
      el('aside', { class: 'side' },
        el('div', { class: 'brand' }, 'Mirror Feed Research'),
        el('div', {}, el('div', { class: 'nav-label' }, 'Researcher'), el('nav', { class: 'nav', 'aria-label': 'Main' },
          link('posts', '1. Posts'), link('study', '2. Study'), link('preview', '3. Preview'), link('results', '4. Results'))),
        el('div', { class: 'side-foot' }, el('button', { class: 'btn-ghost', type: 'button', onclick: () => signOut() }, 'Close researcher page'))),
      el('div', { class: 'content' }, helpBox(), main)));
    if (page === 'study') R.studyPage(main);
    else if (page === 'preview') R.previewPage(main);
    else if (page === 'results') R.resultsPage(main);
    else postsPage(main);
  }

  window.addEventListener('hashchange', () => {
    const next = pageOf();
    if (next === page || !key) return;
    page = next;
    load().then(shell).catch((e) => alert(e.message));
  });

  function postsPage(main) {
    const option = (value, text) => el('option', { value: value }, text);
    const search = el('input', { type: 'search', placeholder: 'Search account or text', 'aria-label': 'Search', oninput: (e) => { filter.text = e.target.value; draw(); } });
    const topic = el('select', { 'aria-label': 'Topic', onchange: (e) => { filter.topic = e.target.value; draw(); } }, option('', 'All topics'), topics.map((t) => option(t, cap(t))));
    const group = el('select', { 'aria-label': 'Collection', onchange: (e) => { filter.collection = e.target.value; draw(); } }, option('', 'All posts'), option('everyday', 'Everyday'), option('campaign', 'Campaign'));
    search.value = filter.text; topic.value = filter.topic; group.value = filter.collection;
    main.replaceChildren(
      el('div', { class: 'topbar' },
        el('div', { class: 'titles' }, el('div', { class: 'accent two-tone' }), el('h1', {}, 'Posts'), el('p', {}, 'The invented posts that can appear in the feed. Participants never see this page.')),
        el('div', { class: 'controls' }, el('button', { class: 'btn-ghost', type: 'button', onclick: () => R.writerDialog(() => load().then(() => { filter.text = ''; draw(); })) }, 'Write with AI'),
          el('button', { class: 'btn', type: 'button', onclick: () => edit(null) }, 'New post'))),
      el('div', { class: 'filters' }, search, topic, group, counter),
      grid);
    draw();
  }

  // ---------- Create or change one post ----------
  // Every picture is drawn again before it is sent: at most 1080 px wide, which also removes camera and location details.
  async function shrink(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height));
    const canvas = el('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  }

  function edit(existing) {
    const post = Object.assign({ handle: '', caption: '', headline: '', topic: topics[0], kind: 'photo', collection: 'everyday', likes: 250, comments: [], tricks: [], image: '', video: '', ai_made: false, link: '', link_text: '' },
      JSON.parse(JSON.stringify(existing || {})));
    const dialog = el('dialog', { class: 'editor', 'aria-label': existing ? 'Edit post' : 'New post' });
    const preview = el('div', { class: 'phone' });
    const error = el('p', { class: 'error', role: 'alert' });
    const comments = el('div');
    let pending = false;

    const show = () => preview.replaceChildren(
      el('div', { class: 'head' }, post.handle || 'account.name'),
      art(post),
      el('div', { class: 'foot' },
        post.link ? el('div', {}, el('b', {}, (post.link_text || 'Learn more') + ' ›')) : null,
        el('div', { class: 'react' }, '♡ ' + Number(post.likes || 0).toLocaleString('en-GB') + ' likes'),
        el('div', {}, el('b', {}, (post.handle || 'account.name') + ' '), post.caption),
        (post.comments || []).filter((c) => c.text).map((c) => el('div', {}, el('b', {}, (c.handle || 'name') + ' '), c.text))));
    const bind = (node, name) => {
      node.value = post[name];
      node.addEventListener('input', () => { post[name] = node.value; show(); });
      return node;
    };
    const select = (name, values) => bind(el('select', {}, values.map((v) => el('option', { value: v }, cap(v)))), name);

    const drawComments = () => {
      comments.replaceChildren(...post.comments.map((c, i) => {
        const who = el('input', { placeholder: 'account', maxlength: 30, 'aria-label': 'Comment account' });
        const what = el('input', { placeholder: 'comment text', maxlength: 200, 'aria-label': 'Comment text' });
        who.value = c.handle; what.value = c.text;
        who.addEventListener('input', () => { c.handle = who.value; show(); });
        what.addEventListener('input', () => { c.text = what.value; show(); });
        return el('div', { class: 'comment-row' }, who, what, el('button', { class: 'btn-ghost', type: 'button', 'aria-label': 'Remove comment', onclick: () => { post.comments.splice(i, 1); drawComments(); show(); } }, '✕'));
      }));
    };

    const file = el('input', { type: 'file', accept: 'image/*' });
    const noPicture = el('button', { class: 'btn-ghost', type: 'button', onclick: () => { post.image = ''; file.value = ''; noPicture.hidden = true; show(); } }, 'Remove picture');
    noPicture.hidden = !post.image;
    const save = el('button', { class: 'btn', type: 'submit' }, 'Save post');
    const clip = el('input', { type: 'file', accept: 'video/mp4' });
    const noVideo = el('button', { class: 'btn-ghost', type: 'button', onclick: () => { post.video = ''; clip.value = ''; noVideo.hidden = true; show(); } }, 'Remove video');
    noVideo.hidden = !post.video;
    clip.addEventListener('change', async () => {
      if (!clip.files[0]) return;
      error.textContent = 'Uploading the video…';
      pending = true; save.disabled = true;
      try {
        post.video = await uploadVideo(clip.files[0]);
        post.kind = 'video';
        kindList.value = 'video';
        noVideo.hidden = false;
        error.textContent = '';
        show();
      } catch (e) { error.textContent = e.message || 'The video could not be added.'; }
      pending = false; save.disabled = false;
    });
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      error.textContent = '';
      pending = true; save.disabled = true;
      try {
        post.image = (await api('images', { data: await shrink(file.files[0]) })).image;
        noPicture.hidden = false;
        show();
      } catch (e) { error.textContent = e.message || 'This file is not a picture.'; }
      pending = false; save.disabled = false;
    });
    const tricks = el('input', { maxlength: 200, placeholder: 'Loaded question, False urgency' });
    tricks.value = (post.tricks || []).join(', ');
    tricks.addEventListener('input', () => { post.tricks = tricks.value.split(',').map((t) => t.trim()).filter(Boolean); });
    const ai = el('input', { type: 'checkbox' });
    ai.checked = !!post.ai_made;
    ai.addEventListener('change', () => { post.ai_made = ai.checked; });

    const kindList = select('kind', ['photo', 'video']);
    const form = el('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (pending) return;
      error.textContent = '';
      try {
        await api('posts', post);
        await load();
        dialog.close();
        draw();
      } catch (err) { error.textContent = err.message; }
    } },
      el('div', { class: 'fields' },
        el('h2', {}, existing ? 'Edit post' : 'New post'),
        el('div', { class: 'two' }, el('label', {}, 'Account name', bind(el('input', { maxlength: 30, required: true, placeholder: 'maria.kitchen' }), 'handle')),
          el('label', {}, 'Likes shown', bind(el('input', { type: 'number', min: 0, max: 10000000 }), 'likes'))),
        el('label', {}, 'Caption', bind(el('textarea', { maxlength: 500 }), 'caption')),
        el('label', {}, 'Headline on the picture (optional)', bind(el('input', { maxlength: 120 }), 'headline')),
        el('div', { class: 'two' }, el('label', {}, 'Topic', select('topic', topics)), el('label', {}, 'Type', kindList)),
        el('label', {}, 'Collection', select('collection', ['everyday', 'campaign'])),
        el('label', {}, 'Tricks explained at the debriefing (campaign posts, comma between)', tricks),
        el('div', { class: 'two' }, el('label', {}, 'Link (optional)', bind(el('input', { maxlength: 300, placeholder: 'https://t.me/yourchannel' }), 'link')),
          el('label', {}, 'Text on the link', bind(el('input', { maxlength: 40, placeholder: 'Join our channel' }), 'link_text'))),
        el('label', {}, 'Picture (optional)', file, el('span', { class: 'hint' }, 'Only pictures you made yourself or made with AI. No real people, and nothing taken from Instagram or other websites.')),
        noPicture,
        el('label', {}, 'Video (optional, MP4, up to 40 MB)', clip),
        noVideo,
        el('label', { class: 'tick' }, ai, 'This picture or video was made with AI'),
        el('div', {}, el('label', {}, 'Comments under the post'), comments,
          el('button', { class: 'btn-ghost', type: 'button', onclick: () => { if (post.comments.length < 20) { post.comments.push({ handle: '', text: '' }); drawComments(); } } }, 'Add comment')),
        error,
        el('div', { class: 'buttons' }, save, el('button', { class: 'btn-ghost', type: 'button', onclick: () => dialog.close() }, 'Cancel'))),
      preview);

    dialog.append(form);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    drawComments();
    show();
    dialog.showModal();
  }

  Object.assign(R, { key: () => key, el: el, api: api, art: art, cap: cap, posts: () => posts, topics: () => topics });

  if (key) load().then(shell).catch((e) => signOut(e.message));
  else signOut();
})();
