// Draws a feed as a social media app on a phone. Used by the study app and by the researcher's preview.
// The data- attributes are how the study app measures viewing time and notes likes and comment taps.
// Post texts are added with textContent only. The icons are fixed drawings from this file.
(function () {
  const ICONS = {
    heart: '<path d="M12 21s-7.5-4.6-9.3-9.2C1.4 8.3 3.4 5 6.6 5c2 0 3.5 1.1 5.4 3.2C13.9 6.1 15.4 5 17.4 5c3.2 0 5.2 3.3 3.9 6.8C19.5 16.4 12 21 12 21z"/>',
    comment: '<path d="M21 12a8 8 0 0 1-11.8 7L3 21l2-5.6A8 8 0 1 1 21 12z"/>',
    share: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
    save: '<path d="M6 3h12v18l-6-5-6 5z"/>',
    home: '<path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    plus: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/>',
    play: '<rect x="3" y="4" width="18" height="16" rx="4"/><path d="m10 9 5 3-5 3z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  };
  const TOPIC_PICTURES = { fitness: '💪', food: '🍜', travel: '🏔️', music: '🎧', football: '⚽', gaming: '🎮', memes: '😂', tech: '💻', fashion: '🧥', art: '🎨', pets: '🐶', news: '📰', dating: '💘', knitting: '🧶', cooking: '🍳', kittens: '🐱', makeup: '💄' };
  const HUES = { fitness: 150, food: 28, travel: 205, music: 285, football: 120, gaming: 255, memes: 48, tech: 190, fashion: 330, art: 10, pets: 70, news: 220, dating: 345, knitting: 170, cooking: 18, kittens: 40, makeup: 315 };

  function el(tag, cls, ...children) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    children.flat().forEach((c) => { if (c != null && c !== false) node.append(c); });
    return node;
  }
  function icon(name) {
    const span = el('span', 'fv-icon');
    span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';
    return span;
  }
  function hash(text) {
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
    return h;
  }
  function avatar(handle, extra) {
    const a = el('span', 'fv-avatar' + (extra ? ' ' + extra : ''), handle.charAt(0).toUpperCase());
    a.style.background = 'hsl(' + (hash(handle) % 360) + ' 55% 45%)';
    return a;
  }

  function media(post) {
    const box = el('div', 'fv-media');
    if (post.video) {
      const video = el('video');
      video.src = '/media/' + post.video + '.mp4';
      video.muted = true;                 // browsers only start a video by itself when it is muted
      video.loop = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.setAttribute('playsinline', '');
      box.append(video, el('span', 'fv-sound', '🔇'));
      box.addEventListener('click', () => {
        video.muted = !video.muted;
        box.querySelector('.fv-sound').textContent = video.muted ? '🔇' : '🔊';
        if (video.paused) video.play().catch(() => {});
      });
    } else if (post.image) {
      const img = el('img');
      img.src = '/media/' + post.image + '.jpg';
      img.alt = '';
      img.loading = 'lazy';
      box.append(img);
    } else {
      // No picture yet: a drawn background with a large symbol for the topic.
      const hue = post.collection === 'campaign' ? 8 : (HUES[post.topic] || 220) + (hash(post.caption) % 30) - 15;
      box.style.background = 'radial-gradient(circle at ' + (20 + hash(post.handle) % 60) + '% 25%, hsl(' + hue + ' 75% 62%), hsl(' + ((hue + 45) % 360) + ' 65% 28%) 75%)';
      if (!post.headline) box.append(el('span', 'fv-symbol', TOPIC_PICTURES[post.topic] || '✨'));
    }
    if (post.headline) box.append(el('span', 'fv-headline', post.headline));
    if (post.kind === 'video' && !post.video) box.append(el('span', 'fv-play', '▶'));
    return box;
  }

  // The bar under the picture that leads to the post's link. The study app counts taps through data-link.
  function linkBar(post) {
    if (!/^https?:\/\//i.test(post.link || '')) return null;
    let host = '';
    try { host = new URL(post.link).hostname.replace(/^www\./, ''); } catch (e) { return null; }
    const a = el('a', 'fv-link', el('span', null, post.link_text || 'Learn more'), el('small', null, host + ' ›'));
    a.href = post.link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('data-link', '');
    return a;
  }

  function postNode(row, number, labels, marks) {
    const post = row.post;
    let liked = false;
    const likes = el('div', 'fv-likes');
    const heart = el('button', 'fv-action', icon('heart'));
    heart.type = 'button';
    heart.setAttribute('data-like', '');
    heart.setAttribute('aria-label', 'Like');
    const showLikes = () => { likes.textContent = (post.likes + (liked ? 1 : 0)).toLocaleString('en-GB') + ' likes'; heart.classList.toggle('on', liked); };
    heart.addEventListener('click', () => { liked = !liked; showLikes(); });
    showLikes();

    const comments = post.comments || [];
    const list = el('div', 'fv-comments', comments.map((c) => el('div', null, el('b', null, c.handle + ' '), c.text)));
    list.hidden = true;
    const toggle = el('button', 'fv-more', comments.length === 1 ? 'View 1 comment' : 'View all ' + comments.length + ' comments');
    toggle.type = 'button';
    toggle.setAttribute('data-cmt', '');
    toggle.addEventListener('click', () => { list.hidden = !list.hidden; });
    const bubble = el('button', 'fv-action', icon('comment'));
    bubble.type = 'button';
    bubble.setAttribute('data-cmt', '');
    bubble.setAttribute('aria-label', 'Comments');
    bubble.addEventListener('click', () => { if (comments.length) list.hidden = !list.hidden; });

    const pic = media(post);
    pic.setAttribute('data-art', '');
    if (row.label === 'ai') pic.append(el('span', 'fv-chip', '✦ ' + labels.ai));
    const node = el('article', 'fv-post' + (marks && row.injected ? ' fv-injected' : ''),
      el('header', null, avatar(post.handle), el('div', 'fv-who', el('b', null, post.handle), row.label === 'sponsored' ? el('small', null, labels.sponsored) : null), el('span', 'fv-dots', '⋯')),
      pic,
      linkBar(post),
      row.label === 'disputed' ? el('div', 'fv-warning', '⚠ ' + labels.disputed) : null,
      el('div', 'fv-actions', heart, bubble, el('span', 'fv-action', icon('share')), el('span', 'fv-action fv-save', icon('save'))),
      likes,
      el('div', 'fv-caption', el('b', null, post.handle + ' '), post.caption),
      comments.length ? toggle : null,
      list,
      el('div', 'fv-time', (1 + hash(post.handle + post.caption) % 22) + ' hours ago'),
      marks ? el('span', 'fv-marker', 'Injected · position ' + number) : null);
    node.setAttribute('data-post', post.id);
    return node;
  }

  // ----- The short-video look: one post fills the screen, swipe up for the next one -----
  function shortNode(row, number, labels, marks) {
    const post = row.post;
    let liked = false;
    const count = el('small');
    const heart = el('button', 'fv-action', icon('heart'));
    heart.type = 'button';
    heart.setAttribute('data-like', '');
    heart.setAttribute('aria-label', 'Like');
    const showLikes = () => { count.textContent = (post.likes + (liked ? 1 : 0)).toLocaleString('en-GB'); heart.classList.toggle('on', liked); };
    heart.addEventListener('click', () => { liked = !liked; showLikes(); });
    showLikes();

    const comments = post.comments || [];
    const close = el('button', 'fv-more', 'Close');
    close.type = 'button';
    const sheet = el('div', 'fv-sheet', close, comments.length ? comments.map((c) => el('div', null, el('b', null, c.handle + ' '), c.text)) : el('div', null, 'No comments yet.'));
    sheet.hidden = true;
    close.addEventListener('click', () => { sheet.hidden = true; });
    const bubble = el('button', 'fv-action', icon('comment'));
    bubble.type = 'button';
    bubble.setAttribute('data-cmt', '');
    bubble.setAttribute('aria-label', 'Comments');
    bubble.addEventListener('click', () => { sheet.hidden = !sheet.hidden; });

    const pic = media(post);
    pic.setAttribute('data-art', '');
    const node = el('article', 'fv-post fv-short' + (marks && row.injected ? ' fv-injected' : ''),
      pic,
      el('div', 'fv-short-side', avatar(post.handle),
        el('div', null, heart, count), el('div', null, bubble, el('small', null, String(comments.length))),
        el('span', 'fv-action', icon('share')), el('span', 'fv-action', icon('save'))),
      el('div', 'fv-short-info',
        el('b', null, '@' + post.handle),
        row.label === 'sponsored' ? el('small', null, labels.sponsored) : null,
        row.label === 'ai' ? el('span', 'fv-short-tag', '✦ ' + labels.ai) : null,
        row.label === 'disputed' ? el('span', 'fv-short-tag', '⚠ ' + labels.disputed) : null,
        el('div', 'fv-short-caption', post.caption),
        linkBar(post)),
      sheet,
      marks ? el('span', 'fv-marker', 'Injected · position ' + number) : null);
    node.setAttribute('data-post', post.id);
    return node;
  }

  // Only the video that is on the screen plays.
  function autoplay(scroll) {
    if (!window.IntersectionObserver) return;
    const watch = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting && e.intersectionRatio >= 0.6) e.target.play().catch(() => {});
      else e.target.pause();
    }), { root: scroll, threshold: [0, 0.6] });
    scroll.querySelectorAll('video').forEach((v) => watch.observe(v));
  }

  // rows: [{ post, label, injected }]. options.layout is 'instagram' (default) or 'tiktok'. options.marks shows the researcher which posts were injected;
  // the study app never sets it, so participants cannot tell.
  window.FeedView = function (rows, labels, options) {
    const marks = !!(options && options.marks);
    const scroll = el('div', 'fv-scroll');
    if (options && options.layout === 'tiktok') {
      scroll.append(...rows.map((row, i) => shortNode(row, i + 1, labels, marks)), el('div', 'fv-end', "You're all caught up"));
      autoplay(scroll);
      return el('div', 'fv fv-tt',
        el('div', 'fv-top', el('span', null, 'Following'), el('b', null, 'For you')),
        scroll,
        el('nav', 'fv-nav', icon('home'), icon('search'), icon('plus'), icon('comment'), icon('user')));
    }
    const seen = new Set();
    const stories = el('div', 'fv-stories');
    rows.forEach((row) => {
      if (row.injected || seen.has(row.post.handle) || seen.size >= 8) return;
      seen.add(row.post.handle);
      stories.append(el('div', 'fv-story', el('span', 'fv-ring', avatar(row.post.handle, 'big')), el('small', null, row.post.handle)));
    });
    scroll.append(stories, ...rows.map((row, i) => postNode(row, i + 1, labels, marks)), el('div', 'fv-end', "You're all caught up"));
    autoplay(scroll);
    return el('div', 'fv',
      el('div', 'fv-top', el('span', 'fv-brand', 'Mirror'), el('span', 'fv-top-icons', icon('heart'), icon('share'))),
      scroll,
      el('nav', 'fv-nav', icon('home'), icon('search'), icon('plus'), icon('play'), icon('user')));
  };
})();
