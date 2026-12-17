// tests/client/offline_store.test.js — src/services/offline_store.js against
// a minimal in-memory IndexedDB mock: saveActiveRun/loadActiveRun round-trip
// and the FIFO mutation outbox (enqueueMutation/listMutations/removeMutation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOfflineStore } from '../../src/services/offline_store.js';

// ---------------------------------------------------------------------------
// Minimal in-memory IndexedDB mock
//
// Only what offline_store.js uses: indexedDB.open (with onupgradeneeded),
// db.createObjectStore / objectStoreNames.contains, db.transaction ->
// tx.objectStore(name) with put/get/getAll/delete/clear/count, request
// onsuccess/onerror/result, and tx oncomplete/onerror/onabort.
//
// Requests complete asynchronously (queueMicrotask): the store assigns
// request/transaction handlers *after* calling the store method, so a
// synchronous fake would fire before any handler exists. Completion order
// per request is: result/readyState set -> request.onsuccess -> tx.oncomplete.
// ---------------------------------------------------------------------------

class FakeRequest {
  constructor() {
    this.result = undefined;
    this.error = null;
    this.readyState = 'pending';
    this.onsuccess = null;
    this.onerror = null;
  }
}

function createInMemoryIndexedDB() {
  // name -> { keyPath, autoIncrement, nextKey, records: Map<key, value> }
  const stores = new Map();
  let upgraded = false;

  const clone = (value) => (value === undefined ? undefined : structuredClone(value));

  function makeStoreFacade(state, tx) {
    // Run `produce()` (the actual read/write) on a microtask, then fire
    // request.onsuccess, then the transaction's oncomplete when drained.
    function asyncRequest(produce) {
      const request = new FakeRequest();
      tx._pending += 1;
      queueMicrotask(() => {
        try {
          request.result = produce();
        } catch (err) {
          request.error = err;
          request.readyState = 'complete';
          tx._pending -= 1;
          request.onerror?.({ target: request });
          return;
        }
        request.readyState = 'complete';
        tx._pending -= 1;
        request.onsuccess?.({ target: request });
        tx._completeIfDrained();
      });
      return request;
    }

    const keyOf = (value) =>
      (state.keyPath && value?.[state.keyPath] !== undefined ? value[state.keyPath] : undefined);

    return {
      put(value) {
        return asyncRequest(() => {
          let key = keyOf(value);
          if (key === undefined) key = state.nextKey++;
          else if (typeof key === 'number' && key >= state.nextKey) state.nextKey = key + 1;
          const record = clone(value) ?? {};
          if (state.keyPath) record[state.keyPath] = key;
          state.records.set(key, record);
          return key;
        });
      },
      get(key) {
        return asyncRequest(() => clone(state.records.get(key)));
      },
      getAll() {
        // IndexedDB returns records in key order; with auto-increment ids
        // that is insertion (FIFO) order for the outbox.
        return asyncRequest(() =>
          [...state.records.entries()]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([, value]) => clone(value)));
      },
      delete(key) {
        return asyncRequest(() => { state.records.delete(key); return undefined; });
      },
      clear() {
        return asyncRequest(() => { state.records.clear(); return undefined; });
      },
      count() {
        return asyncRequest(() => state.records.size);
      },
    };
  }

  const db = {
    objectStoreNames: {
      contains: (name) => stores.has(name),
      includes: (name) => stores.has(name),
    },
    createObjectStore(name, options = {}) {
      const state = {
        keyPath: options.keyPath ?? null,
        autoIncrement: Boolean(options.autoIncrement),
        nextKey: 1,
        records: new Map(),
      };
      stores.set(name, state);
      return {};
    },
    transaction(storeName) {
      const state = stores.get(storeName);
      if (!state) throw new Error(`object store not found: ${storeName}`);
      const tx = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        error: null,
        _pending: 0,
        _completeIfDrained() {
          if (tx._pending === 0) queueMicrotask(() => tx.oncomplete?.({ target: tx }));
        },
        objectStore: () => makeStoreFacade(state, tx),
      };
      return tx;
    },
  };

  return {
    open() {
      const request = new FakeRequest();
      request.onupgradeneeded = null;
      queueMicrotask(() => {
        request.result = db;
        request.readyState = 'complete';
        if (!upgraded) {
          upgraded = true;
          request.onupgradeneeded?.({ target: request });
        }
        request.onsuccess?.({ target: request });
      });
      return request;
    },
  };
}

function makeStore() {
  return createOfflineStore(createInMemoryIndexedDB());
}

// ---------------------------------------------------------------------------
// saveActiveRun / loadActiveRun
// ---------------------------------------------------------------------------

test('loadActiveRun returns null when nothing has been saved', async () => {
  const store = makeStore();
  assert.equal(await store.loadActiveRun(), null);
});

test('saveActiveRun then loadActiveRun round-trips the run', async () => {
  const store = makeStore();
  const run = { id: 'run-1', route: [{ lat: 1, lng: 2 }], progress: 0.5 };

  await store.saveActiveRun(run);

  assert.deepEqual(await store.loadActiveRun(), run);
});

test('saveActiveRun overwrites the previously saved run (single active slot)', async () => {
  const store = makeStore();
  await store.saveActiveRun({ id: 'run-1' });
  await store.saveActiveRun({ id: 'run-2' });

  assert.deepEqual(await store.loadActiveRun(), { id: 'run-2' });
});

test('saveActiveRun rejects null/undefined with a TypeError', async () => {
  const store = makeStore();
  await assert.rejects(() => store.saveActiveRun(null), TypeError);
  await assert.rejects(() => store.saveActiveRun(undefined), TypeError);
  assert.equal(await store.loadActiveRun(), null, 'rejected saves store nothing');
});

test('clearAll clears the active run and all queued mutations', async () => {
  const store = makeStore();
  await store.saveActiveRun({ id: 'run-1' });
  await store.enqueueMutation({ type: 'choice', choiceId: 'a' });
  await store.enqueueMutation({ type: 'choice', choiceId: 'b' });

  await store.clearAll();

  assert.equal(await store.loadActiveRun(), null);
  assert.deepEqual(await store.listMutations(), []);
  assert.equal(await store.countMutations(), 0);
});

test('clearActiveRun removes the saved run', async () => {
  const store = makeStore();
  await store.saveActiveRun({ id: 'run-1' });
  await store.clearActiveRun();
  assert.equal(await store.loadActiveRun(), null);
});

// ---------------------------------------------------------------------------
// enqueueMutation / listMutations / removeMutation (FIFO outbox)
// ---------------------------------------------------------------------------

test('listMutations returns [] for an empty outbox', async () => {
  const store = makeStore();
  assert.deepEqual(await store.listMutations(), []);
});

test('enqueueMutation assigns increasing ids and listMutations preserves FIFO order', async () => {
  const store = makeStore();

  const ids = [];
  ids.push(await store.enqueueMutation({ type: 'choice', choiceId: 'a' }));
  ids.push(await store.enqueueMutation({ type: 'choice', choiceId: 'b' }));
  ids.push(await store.enqueueMutation({ type: 'note', text: 'hi' }));

  assert.deepEqual(ids, [1, 2, 3]);
  const listed = await store.listMutations();
  assert.deepEqual(listed.map((m) => m.id), [1, 2, 3]);
  assert.deepEqual(listed.map((m) => m.choiceId ?? m.text), ['a', 'b', 'hi']);
  assert.deepEqual(listed[0], { id: 1, type: 'choice', choiceId: 'a' });
});

test('enqueueMutation does not mutate the caller\u2019s object', async () => {
  const store = makeStore();
  const item = { type: 'choice', choiceId: 'a' };

  await store.enqueueMutation(item);

  assert.deepEqual(item, { type: 'choice', choiceId: 'a' }, 'no id is injected into the input');
});

test('enqueueMutation rejects non-objects with a TypeError and stores nothing', async () => {
  const store = makeStore();
  for (const bad of [null, undefined, 'choice', 42]) {
    await assert.rejects(() => store.enqueueMutation(bad), TypeError);
  }
  assert.deepEqual(await store.listMutations(), []);
});

test('removeMutation dequeues by id, preserving the order of the remaining mutations', async () => {
  const store = makeStore();
  const first = await store.enqueueMutation({ type: 'choice', choiceId: 'a' });
  const second = await store.enqueueMutation({ type: 'choice', choiceId: 'b' });
  const third = await store.enqueueMutation({ type: 'choice', choiceId: 'c' });

  // Simulate FIFO replay: process and remove from the head.
  await store.removeMutation(first);
  assert.deepEqual((await store.listMutations()).map((m) => m.id), [second, third]);

  // Removing a back entry and a nonexistent id.
  await store.removeMutation(third);
  assert.deepEqual((await store.listMutations()).map((m) => m.id), [second]);
  await store.removeMutation(999);
  assert.deepEqual((await store.listMutations()).map((m) => m.id), [second]);

  await store.removeMutation(second);
  assert.deepEqual(await store.listMutations(), []);
});

test('countMutations tracks enqueue/remove', async () => {
  const store = makeStore();
  assert.equal(await store.countMutations(), 0);

  const id = await store.enqueueMutation({ type: 'choice', choiceId: 'a' });
  await store.enqueueMutation({ type: 'choice', choiceId: 'b' });
  assert.equal(await store.countMutations(), 2);

  await store.removeMutation(id);
  assert.equal(await store.countMutations(), 1);
});


