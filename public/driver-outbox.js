'use strict';

const driverOutbox = (() => {
  let database;
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open('driver-routes-outbox', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('actions', { keyPath: 'key' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => { database = null; throw error; });
    return database;
  }

  async function run(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('actions', mode);
      const request = action(tx.objectStore('actions'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || request.error);
    });
  }

  return {
    async list(driverId) {
      const items = await run('readonly', store => store.getAll());
      return items.filter(item => item.driverId === driverId).sort((a, b) => a.queuedAt - b.queuedAt);
    },
    add: action => run('readwrite', store => store.add(action)),
    update: action => run('readwrite', store => store.put(action)),
    remove: key => run('readwrite', store => store.delete(key)),
  };
})();
