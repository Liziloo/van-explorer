const DB_NAME = 'van_explorer_v2';
const DB_VERSION = 1;
const ACTIVE = 'active_run_cache';
const OUTBOX = 'mutation_outbox';
const ACTIVE_KEY = 1;
const resultOf = (req, ev) => ev?.target?.result ?? req?.result;
const toError = (err, fallback) => (err instanceof Error ? err
  : new Error(err?.message || fallback));
function requestPromise(request, tx = null, waitComplete = false) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const ok = (v) => { if (!settled) { settled = true; resolve(v); } };
    const fail = (e) => { if (!settled) { settled = true; reject(toError(e, 'IndexedDB request failed')); } };
    if (!request || typeof request !== 'object') return fail(new Error('IndexedDB request failed'));
    if (typeof request.then === 'function' && !('onsuccess' in request)) {
      return Promise.resolve(request).then((v) => ok(v ?? request.result), fail);
    }
    request.onsuccess = (ev) => ok(resultOf(request, ev));
    request.onerror = (ev) => fail(request.error || ev);
    if (tx && waitComplete && 'oncomplete' in tx) {
      tx.oncomplete = () => ok(request.result);
      tx.onerror = (ev) => fail(tx.error || ev);
      tx.onabort = () => fail(tx.error || new Error('IndexedDB transaction aborted'));
    } else if (request.result !== undefined && request.readyState === 'complete') {
      queueMicrotask(() => ok(request.result)); // already-finished synchronous fake
    }
  });
}
function ensureStores(db) {
  if (!db) return;
  for (const name of [ACTIVE, OUTBOX]) {
    const names = db.objectStoreNames;
    const exists = names?.contains ? names.contains(name) : names?.includes?.(name);
    if (!exists) db.createObjectStore(name, { autoIncrement: true, keyPath: 'id' });
  }
}
export function createOfflineStore(indexedDBImpl = globalThis.indexedDB) {
  let dbPromise = null;
  function openDatabase() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDBImpl?.open !== 'function') return reject(new Error('IndexedDB unavailable'));
      let request;
      try { request = indexedDBImpl.open(DB_NAME, DB_VERSION); } catch (err) { return reject(err); }
      if (!request || typeof request !== 'object') return reject(new Error('IndexedDB open failed'));
      if (typeof request.then === 'function' && !('onsuccess' in request)) {
        return Promise.resolve(request).then(resolve, reject);
      }
      request.onupgradeneeded = (ev) => { try { ensureStores(resultOf(request, ev)); } catch (e) { reject(e); } };
      request.onsuccess = (ev) => resolve(resultOf(request, ev));
      request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
      if (request.result !== undefined && request.readyState === 'complete') {
        queueMicrotask(() => resolve(request.result));
      }
    });
    return dbPromise;
  }
  async function withStore(name, mode, op, waitComplete = false) {
    const db = await openDatabase();
    const tx = db.transaction(name, mode);
    return requestPromise(op(tx.objectStore(name)), tx, waitComplete);
  }
  async function saveActiveRun(run) {
    if (run == null) throw new TypeError('saveActiveRun(run) requires a run');
    await withStore(ACTIVE, 'readwrite',
      (s) => s.put({ id: ACTIVE_KEY, run, savedAt: Date.now() }), true);
  }
  async function loadActiveRun() {
    let record;
    try { record = await withStore(ACTIVE, 'readonly', (s) => s.get(ACTIVE_KEY)); }
    catch { record = undefined; }
    if (record === undefined) {
      try {
        const all = await withStore(ACTIVE, 'readonly', (s) => s.getAll());
        record = Array.isArray(all) ? all[0] : undefined;
      } catch { record = undefined; }
    }
    if (record == null) return null;
    return (typeof record === 'object' && 'run' in record && 'savedAt' in record)
      ? (record.run ?? null) : record;
  }
  async function clearActiveRun() {
    await withStore(ACTIVE, 'readwrite',
      (s) => (s.clear ? s.clear() : s.delete(ACTIVE_KEY)), true);
  }
  async function enqueueMutation(item) {
    if (!item || typeof item !== 'object') throw new TypeError('enqueueMutation(item) requires an object');
    const record = { ...item };
    const id = await withStore(OUTBOX, 'readwrite',
      (s) => (s.put ? s.put(record) : s.add(record)), true);
    return id ?? record.id;
  }
  async function listMutations() {
    const all = await withStore(OUTBOX, 'readonly', (s) => s.getAll());
    return Array.isArray(all) ? all : [];
  }
  async function removeMutation(id) {
    await withStore(OUTBOX, 'readwrite', (s) => s.delete(id), true);
  }
  async function countMutations() {
    const c = await withStore(OUTBOX, 'readonly', (s) => (s.count ? s.count() : s.getAll()));
    return typeof c === 'number' ? c : Array.isArray(c) ? c.length : 0;
  }
  async function clearAll() {
    await clearActiveRun();
    await withStore(OUTBOX, 'readwrite', (s) => (s.clear ? s.clear() : s.delete(1)), true);
  }
  return { saveActiveRun, loadActiveRun, clearActiveRun, clearAll, enqueueMutation, listMutations, removeMutation, countMutations };
}
export default createOfflineStore;
