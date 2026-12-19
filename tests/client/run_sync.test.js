// tests/client/run_sync.test.js — src/services/run_sync.js: mutation id
// generation (with non-secure-origin fallback) and the discovery /
// choice-selection mutation payloads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRunSync, newMutationId } from '../../src/services/run_sync.js';
import { SHARED_POSITION_POLL_MS } from '../../src/services/location_source.js';

test('newMutationId() with no arguments returns a non-empty string', () => {
  const id = newMutationId();
  assert.equal(typeof id, 'string');
  assert.ok(id.length > 0);
});

test('newMutationId falls back to a mut- id when randomUUID is unavailable', () => {
  for (const cryptoObj of [{}, { randomUUID: undefined }]) {
    const id = newMutationId(cryptoObj);
    assert.equal(typeof id, 'string');
    assert.ok(id.startsWith('mut-'), 'expected mut- prefix, got: ' + id);
  }
});

test('newMutationId uses crypto.randomUUID when available', () => {
  assert.equal(newMutationId({ randomUUID: () => 'fixed-uuid' }), 'fixed-uuid');
});

test('createRunSync sendDiscovery / sendChoiceSelection attach clientMutationId and URLs', async () => {
  const seen = [];
  const sync = createRunSync(1, {
    syncService: {
      executeOrQueue: async (item) => {
        seen.push(item);
        return item;
      },
    },
  });

  await sync.sendDiscovery(5);
  await sync.sendChoiceSelection(2, 3);

  assert.equal(seen.length, 2);
  assert.equal(seen[0].url, '/api/runs/1/discoveries');
  assert.equal(seen[1].url, '/api/runs/1/choice-groups/2/select');
  for (const item of seen) {
    assert.equal(typeof item.clientMutationId, 'string');
    assert.ok(item.clientMutationId.length > 0);
    assert.equal(item.body.client_mutation_id, item.clientMutationId);
  }
});

test('position polling fetches /api/runs/active/position and invokes onPositionUpdated', async () => {
  const calls = [];
  const updates = [];
  const sync = createRunSync(9, {
    apiGetFn: async (path) => {
      calls.push(path);
      return { run_id: 9, last_lat: 1.5, last_lng: 2.5, gps_source: 'shared' };
    },
    onPositionUpdated: (payload) => updates.push(payload),
  });

  sync.startPositionPolling();
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(calls, ['/api/runs/active/position']);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].run_id, 9);
  sync.stopPositionPolling();
});

test('startPositionPolling is idempotent and repeats on SHARED_POSITION_POLL_MS', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const calls = [];
  const sync = createRunSync(1, {
    apiGetFn: async (path) => {
      calls.push(path);
      return null;
    },
  });

  sync.startPositionPolling();
  sync.startPositionPolling(); // second call must not create another timer
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1);

  t.mock.timers.tick(SHARED_POSITION_POLL_MS);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 2);

  sync.stopPositionPolling();
  t.mock.timers.tick(SHARED_POSITION_POLL_MS);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 2, 'no requests after stopPositionPolling');
});

test('position polling stops after a 404 (run ended)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let calls = 0;
  const sync = createRunSync(1, {
    apiGetFn: async () => {
      calls += 1;
      const err = new Error('not_found');
      err.status = 404;
      throw err;
    },
  });

  sync.startPositionPolling();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);

  t.mock.timers.tick(SHARED_POSITION_POLL_MS);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1, 'interval stopped after 404');
});

test('position polling is visibility-gated', async () => {
  Object.defineProperty(globalThis, 'document', {
    value: { visibilityState: 'hidden' },
    configurable: true,
    writable: true,
  });
  try {
    let calls = 0;
    const sync = createRunSync(1, {
      apiGetFn: async () => {
        calls += 1;
        return null;
      },
    });
    sync.startPositionPolling();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls, 0, 'hidden document skips the position request');
    sync.stopPositionPolling();
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
  }
});
