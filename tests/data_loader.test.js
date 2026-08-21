import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const sample = require('../data/sample-trip.json');

import { loadTripData } from '../src/data_loader.js';

test('loads valid sample trip', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => sample
  });
  try {
    const data = await loadTripData('data/sample-trip.json');
    assert.deepStrictEqual(data, sample);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('throws error when stop missing id', async () => {
  const invalid = {
    version: 1,
    trip: {
      id: 't1',
      name: 'Trip',
      start: 's1',
      destination: 's2',
      legs: []
    },
    stops: [
      {
        name: 'Stop A',
        type: 'destination',
        location: { latitude: 1, longitude: 2 }
      }
    ],
    pois: [],
    timeReferences: []
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => invalid
  });
  try {
    await assert.rejects(
      () => loadTripData('data/sample-trip.json'),
      /Stop must have a non-empty string id/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
