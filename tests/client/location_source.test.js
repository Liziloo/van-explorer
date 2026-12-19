// tests/client/location_source.test.js — pure helpers for shared GPS
// following: normalizeSharedFix + resolveActiveSource precedence matrix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SHARED_POSITION_POLL_MS,
  MAX_SHARED_FIX_AGE_MS,
  normalizeSharedFix,
  resolveActiveSource,
} from '../../src/services/location_source.js';

const NOW = 1_800_000_000_000;
const iso = (ms) => new Date(ms).toISOString();

test('constants are exported with the agreed values', () => {
  assert.equal(SHARED_POSITION_POLL_MS, 5000);
  assert.equal(MAX_SHARED_FIX_AGE_MS, 120000);
});

test('normalizeSharedFix accepts a fresh position payload', () => {
  const fix = normalizeSharedFix(
    { run_id: 3, last_lat: 40.5, last_lng: -74.5, last_gps_at: iso(NOW - 1000) },
    NOW,
  );
  assert.deepEqual(fix, {
    latitude: 40.5,
    longitude: -74.5,
    timestamp: NOW - 1000,
    source: 'shared',
  });
});

test('normalizeSharedFix rejects missing/invalid coordinates', () => {
  assert.equal(normalizeSharedFix(null, NOW), null);
  assert.equal(normalizeSharedFix({}, NOW), null);
  assert.equal(normalizeSharedFix({ last_lat: 40.5 }, NOW), null);
  assert.equal(normalizeSharedFix({ last_lng: -74.5 }, NOW), null);
  assert.equal(normalizeSharedFix({ last_lat: 'x', last_lng: -74.5, last_gps_at: iso(NOW) }, NOW), null);
  assert.equal(normalizeSharedFix({ last_lat: 91, last_lng: 0, last_gps_at: iso(NOW) }, NOW), null);
  assert.equal(normalizeSharedFix({ last_lat: 0, last_lng: 181, last_gps_at: iso(NOW) }, NOW), null);
});

test('normalizeSharedFix rejects stale (> 120 s) and future-skewed (> 60 s) timestamps', () => {
  assert.equal(
    normalizeSharedFix({ last_lat: 1, last_lng: 2, last_gps_at: iso(NOW - MAX_SHARED_FIX_AGE_MS - 1) }, NOW),
    null,
  );
  assert.equal(
    normalizeSharedFix({ last_lat: 1, last_lng: 2, last_gps_at: iso(NOW + 61_000) }, NOW),
    null,
  );
  // Boundary values are still accepted.
  assert.ok(normalizeSharedFix({ last_lat: 1, last_lng: 2, last_gps_at: iso(NOW - MAX_SHARED_FIX_AGE_MS) }, NOW));
  assert.ok(normalizeSharedFix({ last_lat: 1, last_lng: 2, last_gps_at: iso(NOW + 60_000) }, NOW));
});

test('normalizeSharedFix rejects unparseable timestamps', () => {
  assert.equal(normalizeSharedFix({ last_lat: 1, last_lng: 2 }, NOW), null);
  assert.equal(normalizeSharedFix({ last_lat: 1, last_lng: 2, last_gps_at: 'not-a-date' }, NOW), null);
});

const localFresh = { latitude: 10, longitude: 20, timestamp: NOW - 1000 };
const localStale = { latitude: 10, longitude: 20, timestamp: NOW - MAX_SHARED_FIX_AGE_MS - 1000 };
const sharedFresh = { latitude: 30, longitude: 40, timestamp: NOW - 1000 };
const sharedStale = { latitude: 30, longitude: 40, timestamp: NOW - MAX_SHARED_FIX_AGE_MS - 1000 };

test('resolveActiveSource: device mode follows local fixes and ignores shared', () => {
  assert.equal(resolveActiveSource({ gpsSource: 'device', sharedFix: sharedFresh, localFix: localFresh, now: NOW }), 'local');
  assert.equal(resolveActiveSource({ gpsSource: 'device', sharedFix: sharedFresh, localFix: localStale, now: NOW }), 'none');
  // No gpsSource defaults to device behaviour.
  assert.equal(resolveActiveSource({ sharedFix: sharedFresh, localFix: localFresh, now: NOW }), 'local');
});

test('resolveActiveSource: shared mode follower uses fresh shared, falls back to local then none', () => {
  assert.equal(resolveActiveSource({ gpsSource: 'shared', sharedFix: sharedFresh, localFix: null, now: NOW }), 'shared');
  // Child with both fixes fresh still follows shared.
  assert.equal(resolveActiveSource({ gpsSource: 'shared', sharedFix: sharedFresh, localFix: localFresh, now: NOW }), 'shared');
  // Stale shared fix falls back to a fresh local fix.
  assert.equal(resolveActiveSource({ gpsSource: 'shared', sharedFix: sharedStale, localFix: localFresh, now: NOW }), 'local');
  // Neither fresh -> none.
  assert.equal(resolveActiveSource({ gpsSource: 'shared', sharedFix: sharedStale, localFix: localStale, now: NOW }), 'none');
  assert.equal(resolveActiveSource({ gpsSource: 'shared', sharedFix: null, localFix: null, now: NOW }), 'none');
});

test('resolveActiveSource: parent beacon keeps its own local GPS in shared mode', () => {
  assert.equal(
    resolveActiveSource({ gpsSource: 'shared', sharedFix: sharedFresh, localFix: localFresh, isParent: true, now: NOW }),
    'local',
  );
  // A parent without a fresh local fix follows shared like a child.
  assert.equal(
    resolveActiveSource({ gpsSource: 'shared', sharedFix: sharedFresh, localFix: localStale, isParent: true, now: NOW }),
    'shared',
  );
});

test('resolveActiveSource: demo mode yields no source', () => {
  assert.equal(
    resolveActiveSource({ gpsSource: 'shared', sharedFix: sharedFresh, localFix: localFresh, isDemo: true, now: NOW }),
    'none',
  );
});
