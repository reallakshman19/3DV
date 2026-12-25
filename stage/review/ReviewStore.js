import { copyFormerReviews } from '../files/FormerName.js';
import { mergeReviewItems } from './ReviewItems.js';

/**
 * Functionality: keeps reviews in this browser (IndexedDB), so a reload does not lose them. Nothing is sent anywhere.
 * Parameters: a record { hash, fileName, units, items }. hash is that of the model file, so it is found again for exactly that file.
 * Outputs: stored records with rev, a mark that changes with every save.
 * Fallback: rejects when the browser keeps no data, for example in a private window. The caller says so.
 */

const DATABASE = 'plant-viewer-reviews', STORE = 'reviews';
let opening = null;

export async function loadStoredReview(hash) {
  const store = await reviewStore('readonly');
  return (await done(store.get(hash))) || null;
}

// The newest review of a file with the same name but other contents: most likely the revision before.
export async function latestReviewOf(fileName, exceptHash) {
  const store = await reviewStore('readonly'), records = await done(store.index('fileName').getAll(fileName));
  return records.filter((record) => record.hash !== exceptHash && record.items.length).sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0] || null;
}

// knownRev is the mark this window last saw. When another window has saved since, both reviews are brought together, and
// others holds what the other window had.
export async function storeReview(record, knownRev) {
  const store = await reviewStore('readwrite'), stored = await done(store.get(record.hash));
  const others = stored && stored.rev !== knownRev ? stored.items : null, items = others ? mergeReviewItems(record.items, others).items : record.items;
  const rev = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  if (items.length) await done(store.put({ ...record, items, rev, savedAt: new Date().toISOString() }));
  else await done(store.delete(record.hash));
  return { rev: items.length ? rev : '', others };
}

async function reviewStore(mode) {
  opening ||= openDatabase().catch((error) => { opening = null; throw error; });
  return (await opening).transaction(STORE, mode).objectStore(STORE);
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) throw new Error('no IndexedDB');
    const request = globalThis.indexedDB.open(DATABASE, 1); let made = false;
    request.onupgradeneeded = () => { made = true; request.result.createObjectStore(STORE, { keyPath: 'hash' }).createIndex('fileName', 'fileName'); };
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); opening = null; }; if (made) copyFormerReviews(request.result, STORE).then(() => resolve(request.result), (error) => { request.result.close(); globalThis.indexedDB.deleteDatabase(DATABASE); reject(error); }); else resolve(request.result); }; // Without the copy it is made anew next time.
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('blocked by another window'));
  });
}

function done(request) {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}
