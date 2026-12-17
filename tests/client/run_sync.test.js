// tests/client/run_sync.test.js — src/services/run_sync.js: mutation id
// generation (with non-secure-origin fallback) and the discovery /
// choice-selection mutation payloads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRunSync, newMutationId } from '../../src/services/run_sync.js';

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
