import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRunToTripView } from '../../src/services/run_adapter.js';

test('normalizeRunToTripView includes trip-wide (leg_id: null) POIs in every leg', () => {
  const run = {
    id: 1,
    legs: [
      {
        id: 10,
        name: 'Leg 1',
        run_stops: [{ id: 1001, lat: 40.0, lng: -73.0 }],
      },
      {
        id: 20,
        name: 'Leg 2',
        run_stops: [{ id: 2001, lat: 41.0, lng: -74.0 }],
      },
    ],
    pois: [
      { id: 101, leg_id: 10, lat: 40.1, lng: -73.1 },
      { id: 102, leg_id: null, lat: 40.2, lng: -73.2 },
    ],
  };

  const view = normalizeRunToTripView(run);

  assert.equal(view.stops[0].kind, 'stop');
  assert.equal(view.pois[0].kind, 'poi');
  assert.deepEqual(view.legs[0].poiIds, [101, 102]);
  assert.deepEqual(view.legs[1].poiIds, [102]);
});

test('normalizeRunToTripView maps gpsSource (default device, shared, fallback)', () => {
  const base = { id: 1, legs: [], pois: [] };
  assert.equal(normalizeRunToTripView({ ...base }).gpsSource, 'device');
  assert.equal(normalizeRunToTripView({ ...base, gps_source: 'shared' }).gpsSource, 'shared');
  assert.equal(normalizeRunToTripView({ ...base, gps_source: 'unexpected' }).gpsSource, 'device');
});
