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

test('loads valid trip with choiceGroups and rich POI', async () => {
  const richData = {
    version: 1,
    trip: {
      id: 't2',
      name: 'Rich Trip',
      start: 's1',
      destination: 's2',
      legs: [
        {
          id: 'l1',
          startStopId: 's1',
          endStopId: 's2',
          poiIds: ['p1']
        }
      ]
    },
    stops: [
      {
        id: 's1',
        name: 'Stop A',
        type: 'destination',
        location: { latitude: 1, longitude: 2 },
        choiceGroups: [
          {
            id: 'cg1',
            title: 'Dinner',
            choices: [
              { id: 'c1', name: 'Pizza', location: { latitude: 1, longitude: 2 } },
              { id: 'c2', name: 'Burger', location: { latitude: 3, longitude: 4 } }
            ]
          }
        ]
      },
      {
        id: 's2',
        name: 'Stop B',
        type: 'break',
        location: { latitude: 5, longitude: 6 }
      }
    ],
    pois: [
      {
        id: 'p1',
        name: 'Bridge',
        category: 'historical_site',
        importance: 'major',
        location: { latitude: 10, longitude: 20 },
        funFacts: ['It is old'],
        photos: ['pic1.jpg'],
        historicalInformation: 'Built in 1900'
      }
    ],
    timeReferences: []
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => richData
  });
  try {
    const data = await loadTripData('data/rich-trip.json');
    assert.deepStrictEqual(data, richData);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
