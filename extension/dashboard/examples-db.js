// Labelled example frames, for training and testing the AI detector.
// Kept in a separate small database from the watch events. Every example is something the student tapped
// as "AI" or "Real" on purpose. Frames stay on this device until the student downloads them.
(function (root) {
  const DB_NAME = 'feedlens_examples';
  const STORE = 'examples';

  function open() {
    return new Promise((resolve, reject) => {
      const request = root.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function run(mode, work) {
    return open().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request ? request.result : undefined); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    }));
  }

  root.FLEX = {
    add: (example) => run('readwrite', (store) => store.add(example)),
    all: () => run('readonly', (store) => store.getAll()),
    clear: () => run('readwrite', (store) => store.clear()),
    counts: () => run('readonly', (store) => store.getAll()).then((list) => ({
      ai: list.filter((e) => e.label === 'ai').length,
      real: list.filter((e) => e.label === 'real').length,
      frames: list.reduce((s, e) => s + e.frames.length, 0),
    })),
  };
})(typeof self !== 'undefined' ? self : window);
