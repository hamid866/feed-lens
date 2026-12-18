// A tiny wrapper around the browser's built-in database (IndexedDB).
// The background worker writes events here and the dashboard reads them. Same extension, same database.
// Nothing here ever leaves the browser.
(function (root) {
  const DB_NAME = 'feedlens';
  const STORE = 'events';

  function open() {
    return new Promise((resolve, reject) => {
      const request = root.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // Runs one transaction and resolves when it has fully finished.
  function run(mode, work) {
    return open().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request ? request.result : undefined); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    }));
  }

  root.FLDB = {
    add: (event) => run('readwrite', (store) => store.add(event)),
    all: () => run('readonly', (store) => store.getAll()),
    // Adds fields to one stored video (used for the check-in answer). Resolves true if the video was still there.
    patch: (id, fields) => {
      let found = false;
      return run('readwrite', (store) => {
        const get = store.get(id);
        get.onsuccess = () => { if (get.result) { found = true; store.put(Object.assign(get.result, fields)); } };
        return null;
      }).then(() => found);
    },
    clear: () => run('readwrite', (store) => store.clear()),
  };
})(typeof self !== 'undefined' ? self : window);
