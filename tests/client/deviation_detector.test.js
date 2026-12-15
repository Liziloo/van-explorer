// tests/client/deviation_detector.test.js — sustained off-route detection.
// Defaults under test: thresholdMeters=1000, sustainedMs=120000, minSpeedMps=3.
// Route runs east along the equator; 0.02° latitude ≈ 2224 m north of it
// (off-route), 0.0001° ≈ 11 m (on-route). 0.01° longitude ≈ 1112 m east.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeviationDetector } from '../../src/services/deviation_detector.js';

const ROUTE = [
  { latitude: 0, longitude: 0 },
  { latitude: 0, longitude: 0.1 },
];
const T0 = 1_700_000_000_000;
const MIN = 60_000;

const onRoute = (timestamp, speedMps = 25, longitude = 0.05) =>
  ({ latitude: 0, longitude, timestamp, speedMps });
const offRoute = (timestamp, speedMps = 25, longitude = 0.05) =>
  ({ latitude: 0.02, longitude, timestamp, speedMps });

test('brief off-route blip does not trigger', () => {
  const d = createDeviationDetector();
  assert.equal(d.evaluate(onRoute(T0), ROUTE), false);
  // Single moving sample ~2.2 km off-route, then back on-route.
  assert.equal(d.evaluate(offRoute(T0 + 10_000), ROUTE), false);
  assert.equal(d.evaluate(onRoute(T0 + 20_000), ROUTE), false);
});

test('brief sustained blip under sustainedMs while moving does not trigger', () => {
  const d = createDeviationDetector();
  assert.equal(d.evaluate(offRoute(T0), ROUTE), false);
  assert.equal(d.evaluate(offRoute(T0 + 60_000), ROUTE), false); // 60 s < 120 s
  assert.equal(d.evaluate(onRoute(T0 + 70_000), ROUTE), false); // returned in time
  // Timer was reset by the on-route sample: a fresh off-route streak restarts.
  assert.equal(d.evaluate(offRoute(T0 + 80_000), ROUTE), false);
  assert.equal(d.evaluate(offRoute(T0 + 80_000 + 60_000), ROUTE), false);
});

test('stationary gas stop off-route does not trigger', () => {
  const d = createDeviationDetector();
  // ~2.2 km off-route but stopped for well over sustainedMs.
  assert.equal(d.evaluate(offRoute(T0, 0), ROUTE), false);
  assert.equal(d.evaluate(offRoute(T0 + 5 * MIN, 0), ROUTE), false);
  assert.equal(d.evaluate(offRoute(T0 + 10 * MIN, 1), ROUTE), false); // crawling < 3 m/s
  // Once moving, the timer starts from that sample, not from the stop.
  assert.equal(d.evaluate(offRoute(T0 + 10 * MIN + 1_000, 25), ROUTE), false);
  assert.equal(d.evaluate(offRoute(T0 + 10 * MIN + 61_000, 25), ROUTE), false);
});

test('return-to-route reset: false, and a later excursion must re-sustain', () => {
  const d = createDeviationDetector();
  assert.equal(d.evaluate(offRoute(T0), ROUTE), false);
  assert.equal(d.evaluate(offRoute(T0 + 60_000), ROUTE), false);
  // Back on route (within threshold) resets the streak.
  assert.equal(d.evaluate(onRoute(T0 + 90_000), ROUTE), false);
  // Off-route again only 60 s ago from this sample: must not inherit old timer
  // (if not reset, T0+150s - T0 = 150 s >= 120 s would wrongly trigger).
  assert.equal(d.evaluate(offRoute(T0 + 150_000), ROUTE), false);
  assert.equal(d.evaluate(offRoute(T0 + 210_000), ROUTE), false); // 60 s into new streak
});

test('sustained moving highway diversion triggers', () => {
  const d = createDeviationDetector();
  assert.equal(d.evaluate(onRoute(T0), ROUTE), false);
  // Moving east along a parallel road ~2.2 km north of the route at 25 m/s.
  assert.equal(d.evaluate(offRoute(T0 + 5_000, 25, 0.05), ROUTE), false);
  assert.equal(d.evaluate(offRoute(T0 + 65_000, 25, 0.0635), ROUTE), false); // 60 s in
  assert.equal(d.evaluate(offRoute(T0 + 124_000, 25, 0.0767), ROUTE), false); // 119 s in
  assert.equal(d.evaluate(offRoute(T0 + 125_000, 25, 0.077), ROUTE), true); // 120 s: sustained
  assert.equal(d.evaluate(offRoute(T0 + 180_000, 25, 0.089), ROUTE), true); // stays triggered
  // Returning to the route clears it again.
  assert.equal(d.evaluate(onRoute(T0 + 190_000, 25, 0.09), ROUTE), false);
});
