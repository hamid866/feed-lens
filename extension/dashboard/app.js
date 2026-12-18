// App logic: which screen to show, and what each button does.
(function () {
  const FL = window.FL;
  const root = document.getElementById('root');
  const ROUTES = ['overview', 'compare', 'timeline', 'checkins', 'privacy'];

  const state = {
    route: 'overview',
    range: '30d',
    live: false,
    session: null,
    consent: null,
    confirmDelete: false,
  };
  let shellBuilt = false;
  let liveTimer = null;
  let changeTimer = null;

  // ---- Small browser-storage helpers. Only the sign-in, consent, pause setting and theme are kept here.
  // The watched videos live in the database (extension) or in memory (demo).
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } };
  const drop = (k) => { try { localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } };

  // ---- Tell the Instagram tracker whether it may record ----
  // It may record only while the student is signed in, has given consent and tracking is switched on.
  function syncTracker() {
    if (!FL.env.isExtension) return;
    try {
      chrome.storage.local.set({ fl_state: { active: !!(state.session && state.consent && FL.store.tracking) } });
    } catch (e) { /* storage unavailable */ }
  }

  // ---- Theme ----
  function applyTheme(t) {
    if (t) document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  }
  function toggleTheme() {
    const next = FL.charts.isDark() ? 'light' : 'dark';
    applyTheme(next);
    save('fl.theme', next);
    refresh();
  }

  // ---- Live demo: adds a new example video every few seconds (demo only) ----
  function tick() {
    FL.store.add(FL.demo.liveEvent());
    if (shellBuilt && state.route !== 'privacy') FL.views.render(root, state, false);
  }
  function stopLive() {
    state.live = false;
    clearInterval(liveTimer);
    liveTimer = null;
  }
  function toggleLive() {
    if (state.live) { stopLive(); }
    else {
      state.live = true;
      tick();
      liveTimer = setInterval(tick, 4000);
    }
    refresh();
  }

  // ---- Screens ----
  function routeFromHash() {
    const r = location.hash.replace('#/', '');
    state.route = ROUTES.indexOf(r) >= 0 ? r : 'overview';
  }
  // animate = true when a page opens or the period changes; false for small updates like theme or live data
  function refresh(animate) {
    if (!shellBuilt) return;
    FL.views.update(root, state);
    FL.views.render(root, state, animate === true);
  }
  function show() {
    if (!state.session) {
      shellBuilt = false;
      FL.views.login(root, { onLogin: onLogin, onSkip: onSkip });
      return;
    }
    if (!state.consent) {
      shellBuilt = false;
      FL.views.consent(root, { onAccept: onAccept, onCancel: logout });
      return;
    }
    if (!shellBuilt) {
      FL.views.shell(root);
      shellBuilt = true;
    }
    refresh(true);
  }

  // ---- Account actions ----
  function onLogin(email) {
    state.session = { email: email };
    save('fl.session', state.session);
    show();
  }
  function onSkip() {
    state.session = { email: 'demo@student.example' };
    state.consent = { date: new Date().toISOString(), age: '', gender: '' };
    save('fl.session', state.session);
    save('fl.consent', state.consent);
    FL.store.load().then(() => { syncTracker(); show(); });
  }
  function onAccept(consent) {
    state.consent = consent;
    save('fl.consent', consent);
    FL.store.load().then(() => { syncTracker(); show(); });
  }
  function logout() {
    stopLive();
    FL.store.clear();               // deletes the recorded videos (memory and database)
    FL.examples.setOn(false);       // and switches example collection off and deletes the examples
    FL.detector.setOn(false);       // and the on-device detector
    FL.checkins.setOn(false);       // and the check-in questions
    FL.examples.clear();
    FL.store.tracking = true;
    state.session = null;
    state.consent = null;
    state.confirmDelete = false;
    drop('fl.session');
    drop('fl.consent');
    drop('fl.tracking');
    drop('fl.mirror_handoff');
    syncTracker();                  // tells the Instagram tracker to stop
    location.hash = '';
    show();
  }

  // ---- Button clicks (every button in the app uses data-action) ----
  function closeExportMenu() {
    const menu = document.getElementById('export-menu');
    const button = document.getElementById('export-btn');
    if (menu) menu.hidden = true;
    if (button) button.setAttribute('aria-expanded', 'false');
  }

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-mirror]')) FL.exporter.handoff();   // the link then opens Mirror with this summary
    if (!e.target.closest('.menu-wrap')) closeExportMenu();   // a click anywhere else closes the menu
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const value = el.dataset.value;
    switch (el.dataset.action) {
      case 'export-menu': {
        const menu = document.getElementById('export-menu');
        menu.hidden = !menu.hidden;
        el.setAttribute('aria-expanded', String(!menu.hidden));
        break;
      }
      case 'export-pdf': closeExportMenu(); FL.exporter.pdf(state.range); break;
      case 'export-xlsx': closeExportMenu(); FL.exporter.xlsx(state.range); break;
      case 'export-json': closeExportMenu(); FL.exporter.json(state.range); break;
      case 'export-html': closeExportMenu(); FL.exporter.html(state.range); break;
      case 'export-mirror': closeExportMenu(); FL.exporter.mirror(); break;
      case 'range': state.range = value; refresh(true); break;
      case 'live': toggleLive(); break;
      case 'theme': toggleTheme(); break;
      case 'logout': logout(); break;
      case 'tracking':
        FL.store.tracking = !FL.store.tracking;
        save('fl.tracking', FL.store.tracking);
        syncTracker();
        refresh();
        break;
      case 'detector-on': FL.detector.setOn(true).then(() => refresh()); break;
      case 'detector-toggle': {
        const on = el.getAttribute('aria-checked') !== 'true';
        el.setAttribute('aria-checked', String(on));
        FL.detector.setOn(on);
        break;
      }
      case 'checkins-toggle': {
        const on = el.getAttribute('aria-checked') !== 'true';
        el.setAttribute('aria-checked', String(on));
        FL.checkins.setOn(on);
        break;
      }
      case 'examples-toggle': {
        const on = el.getAttribute('aria-checked') !== 'true';
        el.setAttribute('aria-checked', String(on));
        FL.examples.setOn(on);
        break;
      }
      case 'examples-download': FL.examples.download().then((n) => { if (!n) alert('No examples saved yet.'); }); break;
      case 'examples-delete': FL.examples.clear().then(refresh); break;
      case 'delete-ask': state.confirmDelete = true; refresh(); break;
      case 'delete-cancel': state.confirmDelete = false; refresh(); break;
      case 'delete-now': FL.store.clear(); state.confirmDelete = false; refresh(); break;
      case 'reload-demo': FL.store.init(); refresh(true); break;
      case 'table': {
        const chart = document.getElementById(value + '-chart');
        const table = document.getElementById(value + '-table');
        const showTable = table.hidden;
        table.hidden = !showTable;
        chart.hidden = showTable;
        el.textContent = showTable ? 'Chart' : 'Table';
        el.setAttribute('aria-pressed', String(showTable));
        FL.charts.hideTip();
        break;
      }
    }
  });

  window.addEventListener('hashchange', () => {
    routeFromHash();
    state.confirmDelete = false;
    refresh(true);
  });
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (shellBuilt) FL.views.render(root, state, false); }, 150);
  });

  // ---- New videos arrive from the Instagram tracker while the dashboard is open (extension only) ----
  if (FL.env.isExtension) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!message || message.type !== 'fl:changed' || !shellBuilt || changeTimer) return;
      changeTimer = setTimeout(() => {   // at most one refresh every two seconds
        changeTimer = null;
        FL.store.load().then(() => refresh());
      }, 2000);
    });
  }

  // ---- Start ----
  applyTheme(load('fl.theme'));
  state.session = load('fl.session');
  state.consent = load('fl.consent');
  FL.store.tracking = load('fl.tracking') !== false;
  routeFromHash();
  const ready = state.session && state.consent ? FL.store.load() : Promise.resolve();
  ready.then(() => { syncTracker(); show(); });
})();
