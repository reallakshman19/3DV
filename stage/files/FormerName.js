/**
 * Functionality: finds again what this viewer kept in the browser, and what it saved in files, before it was called 3D Plant Viewer.
 * Parameters: the name of a stored value without its prefix; for reviews, the new database and the name of its store.
 * Outputs: stored values, taken over under the new name when they are first read; reviews, copied when the new database is made.
 * Fallback: what cannot be read is left where it is. The old data is never deleted.
 */

const NAME = 'plant-viewer', FORMER = '3dv';

export function readKept(key) {
  const own = localStorage.getItem(`${NAME}.${key}`), former = own === null ? localStorage.getItem(`${FORMER}.${key}`) : null;
  if (former !== null) keep(key, former);
  return own ?? former;
}
export function keep(key, value) { localStorage.setItem(`${NAME}.${key}`, value); }

export function isFormerSchema(schema, own) { return typeof schema === 'string' && schema.replace(new RegExp(`^${FORMER}-`), `${NAME}-`) === own; }

// Copies the reviews of the former database into a new one. Without a former one nothing is made or copied.
export async function copyFormerReviews(database, store) {
  const former = await openFormer(`${FORMER}-reviews`);
  if (!former) return;
  try {
    if (!former.objectStoreNames.contains(store)) return;
    const records = await finished(former.transaction(store).objectStore(store).getAll()), target = database.transaction(store, 'readwrite').objectStore(store);
    await Promise.all(records.map((record) => finished(target.put(record))));
  } finally { former.close(); }
}

function openFormer(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name); let absent = false;
    request.onupgradeneeded = () => { absent = true; request.transaction.abort(); }; // There is none, so none is made.
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => (absent ? resolve(null) : reject(request.error));
  });
}
function finished(request) { return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
