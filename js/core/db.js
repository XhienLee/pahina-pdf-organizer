// A tiny key-value store in the browser's IndexedDB. Data stays on this
// device; it is never uploaded.

let opening = null;

function open() {
  if (!opening)
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open("pahina", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return opening;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction("kv", mode),
      store = t.objectStore("kv"),
      req = fn(store);
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const dbGet = (key) => tx("readonly", (s) => s.get(key));
export const dbSet = (key, value) => tx("readwrite", (s) => s.put(value, key));
export const dbDelete = (key) => tx("readwrite", (s) => s.delete(key));
export const dbClear = () => tx("readwrite", (s) => s.clear());
