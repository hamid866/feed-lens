// Dashboard side of "collect examples": the on/off switch, the counts, the download and the delete.
// The tap panel itself lives in content/tracker.js and the storage in examples-db.js.
(function () {
  const FL = (window.FL = window.FL || {});

  const available = () => FL.env.isExtension && typeof FLEX !== 'undefined';

  function bytes(dataUrl) {
    const binary = atob(dataUrl.split(',')[1]);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  // The on-device detector switch. Off by default. The model runs in this browser; no frame is sent anywhere.
  FL.detector = {
    available: () => FL.env.isExtension,
    isOn: () => (FL.env.isExtension ? chrome.storage.local.get('fl_detector').then((r) => !!(r.fl_detector && r.fl_detector.enabled)) : Promise.resolve(false)),
    setOn: (on) => (FL.env.isExtension ? chrome.storage.local.set({ fl_detector: { enabled: !!on }, fl_diag: null }) : Promise.resolve()),
    // Did the last check work? { ok, error, at } or null.
    lastResult: () => (FL.env.isExtension ? chrome.storage.local.get('fl_diag').then((r) => r.fl_diag || null) : Promise.resolve(null)),
  };

  // The check-in questions switch. Off by default.
  FL.checkins = {
    available: () => FL.env.isExtension,
    isOn: () => (FL.env.isExtension ? chrome.storage.local.get('fl_checkins').then((r) => !!(r.fl_checkins && r.fl_checkins.enabled)) : Promise.resolve(false)),
    setOn: (on) => (FL.env.isExtension ? chrome.storage.local.set({ fl_checkins: { enabled: !!on } }) : Promise.resolve()),
  };

  FL.examples = {
    available: available,
    isOn: () => (available() ? chrome.storage.local.get('fl_examples').then((r) => !!(r.fl_examples && r.fl_examples.collect)) : Promise.resolve(false)),
    setOn: (on) => (available() ? chrome.storage.local.set({ fl_examples: { collect: !!on } }) : Promise.resolve()),
    counts: () => (available() ? FLEX.counts() : Promise.resolve({ ai: 0, real: 0, frames: 0 })),
    clear: () => (available() ? FLEX.clear() : Promise.resolve()),
    // A zip with folders ai/ and real/ (the JPEG frames) and a manifest.json. Frames only, nothing about the page.
    download: function () {
      return FLEX.all().then((list) => {
        const files = [];
        const manifest = [];
        list.forEach((ex, i) => {
          const id = 'ex' + String(i + 1).padStart(4, '0');
          const frames = ex.frames.map((f, k) => {
            const name = ex.label + '/' + id + '_' + k + '.jpg';
            files.push({ name: name, data: bytes(f) });
            return name;
          });
          manifest.push({ id: id, label: ex.label, taken: new Date(ex.ts).toISOString().slice(0, 10), frames: frames });
        });
        files.push({ name: 'manifest.json', data: JSON.stringify({ source: 'feed-lens tap examples', items: manifest }, null, 1) });
        FL.exporter.save(FL.exporter.zip(files, 'application/zip'), 'feed-lens-examples-' + new Date().toISOString().slice(0, 10) + '.zip');
        return list.length;
      });
    },
  };
})();
