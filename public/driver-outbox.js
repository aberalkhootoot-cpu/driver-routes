'use strict';

const driverOutbox = (() => {
  let database;
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open('driver-routes-outbox', 2);
      request.onupgradeneeded = event => {
        if (!event.oldVersion) request.result.createObjectStore('actions', { keyPath: 'key' });
        if (event.oldVersion < 2) request.result.createObjectStore('routes', { keyPath: 'driverId' });
      };
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Another tab is using the previous local database version'));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); database = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { database = null; throw error; });
    return database;
  }

  async function run(mode, action, name = 'actions') {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const request = action(tx.objectStore(name));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || request.error);
    });
  }

  return {
    async list(driverId) {
      const items = await run('readonly', store => store.getAll());
      return items.filter(item => item.driverId === driverId).sort((a, b) => a.queuedAt - b.queuedAt);
    },
    saveRoute: (driverId, route) => run('readwrite', store => store.put({ driverId, route }), 'routes'),
    loadRoute: async driverId => (await run('readonly', store => store.get(driverId), 'routes'))?.route,
    removeRoute: driverId => run('readwrite', store => store.delete(driverId), 'routes'),
    add: action => run('readwrite', store => store.add(action)),
    update: action => run('readwrite', store => store.put(action)),
    remove: key => run('readwrite', store => store.delete(key)),
  };
})();
