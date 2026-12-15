// tests/client/sync_service.test.js — src/services/sync_service.js against an
// in-memory outbox mock: offline enqueue, FIFO reconnect flush, 4xx permanent
// drop (no retry), and exponential-backoff retry scheduling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncService } from '../../src/services/sync_service.js';

// ---------------------------------------------------------------------------
// In-memory store mock (same contract as offline_store.js outbox methods)
// ---------------------------------------------------------------------------

function makeStore() {
  const records = [];
  let nextId = 1;
  return {
    records,
    async enqueueMutation(item) {
      const record = { ...structuredClone(item), id: nextId++ };
      records.push(record);
      return record.id;
    },
    async listMutations() {
      // Insertion order == FIFO order, mirroring IndexedDB key order.
      return records.map((r) => structuredClone(r));
    },
    async removeMutation(id) {
      const i = records.findIndex((r) => r.id === id);
      if (i !== -1) records.splice(i, 1);
    },
  };
}

const networkError = () => Object.assign(new Error('network unreachable'), { status: 0 });
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

function makeService(sendFn, store = makeStore()) {
  const statuses = [];
  const service = createSyncService({
    store,
    sendFn,
    onStatusChange: (s) => statuses.push(s),
  });
  return { service, store, statuses };
}

// Capture setTimeout/clearTimeout so backoff delays (1s..30s, unref'd) can be
// asserted — and timer callbacks fired manually — without real waiting.
function captureTimers() {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const calls = [];
  globalThis.setTimeout = (cb, delay, ...args) => {
    const handle = { cb, delay, args, cleared: false, unref() {} };
    calls.push(handle);
    return handle;
  };
  globalThis.clearTimeout = (handle) => { if (handle) handle.cleared = true; };
  return {
    calls,
    restore() {
      globalThis.setTimeout = realSetTimeout;
      globalThis.clearTimeout = realClearTimeout;
    },
  };
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

test('createSyncService requires a sendFn and a full outbox store', () => {
  assert.throws(() => createSyncService({ store: makeStore() }), TypeError);
  assert.throws(() => createSyncService({ sendFn: async () => {} }), TypeError);
  assert.throws(
    () => createSyncService({ store: { enqueueMutation: async () => {} }, sendFn: async () => {} }),
    TypeError,
  );

// ---------------------------------------------------------------------------
// Offline enqueue (executeOrQueue)
// ---------------------------------------------------------------------------

test('executeOrQueue sends immediately when online and queues nothing', async () => {
  const seen = [];
  const { service, store } = makeService(async (item) => { seen.push(item); return { status: 200, ok: true }; });

  const result = await service.executeOrQueue({ method: 'PUT', url: '/runs/1', body: { a: 1 }, clientMutationId: 'm1' });

  assert.deepEqual(result, { status: 200, ok: true });
  assert.deepEqual(seen, [{ method: 'PUT', url: '/runs/1', body: { a: 1 }, clientMutationId: 'm1' }]);
  assert.deepEqual(store.records, []);
});

test('executeOrQueue enqueues on network failure (offline)', async () => {
  const { service, store, statuses } = makeService(async () => { throw networkError(); });

  const result = await service.executeOrQueue(
    { method: 'POST', url: '/runs/1/choices', body: { choiceId: 'c1' }, clientMutationId: 'mut-1' },
  );

  assert.deepEqual(result, { queued: true });
  assert.equal(store.records.length, 1);
  assert.deepEqual(
    (({ id, ...rest }) => rest)(store.records[0]),
    { method: 'POST', url: '/runs/1/choices', body: { choiceId: 'c1' }, clientMutationId: 'mut-1' },
  );
  assert.ok(statuses.includes('queued'));
});

test('executeOrQueue enqueues on a resolved 5xx response', async () => {
  const { service, store } = makeService(async () => ({ status: 503 }));

  assert.deepEqual(await service.executeOrQueue({ url: '/runs/1/progress', body: { pct: 0.5 } }), { queued: true });
  assert.equal(store.records.length, 1);
  assert.equal(store.records[0].method, 'POST', 'method defaults to POST when omitted');
});


// ---------------------------------------------------------------------------
// FIFO reconnect flush (flushOutbox)
// ---------------------------------------------------------------------------

test('flushOutbox replays queued mutations FIFO when connectivity returns', async () => {
  let online = false;
  const sent = [];
  const { service, store, statuses } = makeService(async ({ url }) => {
    if (!online) throw networkError();
    sent.push(url);
    return { status: 200 };
  });

  await service.executeOrQueue({ url: '/first', body: { n: 1 } });
  await service.executeOrQueue({ url: '/second', body: { n: 2 } });
  await service.executeOrQueue({ url: '/third', body: { n: 3 } });
  assert.equal(store.records.length, 3, 'all three queued while offline');

  online = true; // reconnect
  const result = await service.flushOutbox();

  assert.deepEqual(result, { flushed: 3, remaining: 0 });
  assert.deepEqual(sent, ['/first', '/second', '/third'], 'replayed in enqueue (FIFO) order');
  assert.deepEqual(store.records, [], 'outbox drained after successful flush');
  assert.ok(statuses.includes('syncing'));
  assert.equal(statuses.at(-1), 'idle');
});

test('flushOutbox on an empty outbox is a no-op', async () => {
  const { service, statuses } = makeService(async () => { throw new Error('must not be called'); });

  assert.deepEqual(await service.flushOutbox(), { flushed: 0, remaining: 0 });
  assert.equal(statuses.at(-1), 'idle');
});


// ---------------------------------------------------------------------------
// 4xx: permanent — thrown by executeOrQueue, dropped (not retried) on flush
// ---------------------------------------------------------------------------

test('executeOrQueue throws on 4xx (rejected or resolved) and queues nothing', async () => {
  const rejected = makeService(async () => { throw httpError(400); });
  await assert.rejects(
    () => rejected.service.executeOrQueue({ url: '/bad', body: {} }),
    (err) => err.status === 400,
  );
  assert.deepEqual(rejected.store.records, [], '4xx must not be queued for retry');

  const resolved = makeService(async () => ({ status: 422 }));
  await assert.rejects(
    () => resolved.service.executeOrQueue({ url: '/bad', body: {} }),
    (err) => err.status === 422,
  );
  assert.deepEqual(resolved.store.records, []);
});

test('flushOutbox drops 4xx items permanently and continues with the rest', async () => {
  const store = makeStore();
  await store.enqueueMutation({ method: 'POST', url: '/reject-400', body: { n: 1 } });
  await store.enqueueMutation({ method: 'POST', url: '/resolve-409', body: { n: 2 } });
  await store.enqueueMutation({ method: 'POST', url: '/ok', body: { n: 3 } });

  const attempted = [];
  const { service, statuses } = makeService(async ({ url }) => {
    attempted.push(url);
    if (url === '/reject-400') throw httpError(400);
    if (url === '/resolve-409') return { status: 409 };
    return { status: 200 };
  }, store);

  const timers = captureTimers();
  try {
    const result = await service.flushOutbox();

    assert.deepEqual(result, { flushed: 3, remaining: 0 }, '4xx items count as flushed (dropped), not remaining');
    assert.deepEqual(attempted, ['/reject-400', '/resolve-409', '/ok'], 'a 4xx drop does not block later items');
    assert.deepEqual(store.records, [], 'dropped items are removed from the outbox');
    assert.deepEqual(timers.calls, [], 'no retry is scheduled for permanent 4xx failures');
    assert.ok(!statuses.includes('retrying'));
  } finally {
    timers.restore();
  }
});


// ---------------------------------------------------------------------------
// Backoff scheduling on retryable failures
// ---------------------------------------------------------------------------

test('flushOutbox stops at a retryable failure, keeps the remainder, and schedules backoff', async () => {
  const store = makeStore();
  await store.enqueueMutation({ method: 'POST', url: '/ok', body: {} });
  await store.enqueueMutation({ method: 'POST', url: '/down', body: {} });
  await store.enqueueMutation({ method: 'POST', url: '/never-reached', body: {} });

  const attempted = [];
  const { service, statuses } = makeService(async ({ url }) => {
    attempted.push(url);
    return url === '/down' ? { status: 503 } : { status: 200 };
  }, store);

  const timers = captureTimers();
  try {
    const result = await service.flushOutbox();

    assert.deepEqual(result, { flushed: 1, remaining: 2 });
    assert.deepEqual(attempted, ['/ok', '/down'], 'flush halts at the retryable failure (FIFO preserved)');
    assert.deepEqual(store.records.map((r) => r.url), ['/down', '/never-reached']);
    assert.equal(timers.calls.length, 1, 'exactly one retry timer scheduled');
    assert.equal(timers.calls[0].delay, 1000, 'first retry after BASE_DELAY_MS');
    assert.ok(statuses.includes('retrying'));
  } finally {
    timers.restore();
  }
});

test('backoff doubles per failed flush (1s, 2s, 4s, ...) and caps at 30s', async () => {
  const store = makeStore();
  await store.enqueueMutation({ method: 'POST', url: '/still-offline', body: {} });
  const { service } = makeService(async () => { throw networkError(); }, store);

  const timers = captureTimers();
  try {
    for (let i = 0; i < 6; i += 1) {
      assert.deepEqual(await service.flushOutbox(), { flushed: 0, remaining: 1 });
    }
    assert.deepEqual(
      timers.calls.map((c) => c.delay),
      [1000, 2000, 4000, 8000, 16000, 30000],
      'exponential backoff, capped at MAX_DELAY_MS',
    );
    assert.equal(store.records.length, 1, 'item retained across all failed attempts');
  } finally {
    timers.restore();
  }
});

test('the scheduled retry timer fires another flush attempt', async () => {
  const store = makeStore();
  await store.enqueueMutation({ method: 'POST', url: '/flaky', body: {} });

  let attempts = 0;
  const { service } = makeService(async () => {
    attempts += 1;
    if (attempts === 1) throw networkError();
    return { status: 200 };
  }, store);

  const timers = captureTimers();
  try {
    assert.deepEqual(await service.flushOutbox(), { flushed: 0, remaining: 1 });
    assert.equal(attempts, 1);
    assert.equal(timers.calls.length, 1);

    timers.calls[0].cb(); // simulate the backoff timer expiring
    const result = await service.flushOutbox(); // coalesces with the in-flight flush

    assert.deepEqual(result, { flushed: 1, remaining: 0 });
    assert.equal(attempts, 2, 'timer expiry re-attempted the send');
    assert.deepEqual(store.records, [], 'item removed once the retry succeeds');
  } finally {
    timers.restore();
  }
});

});
