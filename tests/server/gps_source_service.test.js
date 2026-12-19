/**
 * gps_source_service.test.js
 *
 * Direct unit tests for server/services/gps_source_service.js: settings/token
 * helpers, computeRunProgress route/leg selection, and webhook payload rules.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createUser } from '../../server/services/auth_service.js';
import { createTrip, createLeg, createStop } from '../../server/repositories/trip_repository.js';
import { createRunFromTrip } from '../../server/repositories/run_repository.js';
import {
  getGpsSourceSettings,
  getGpsSourceMode,
  setGpsSourceMode,
  rotateGpsSourceToken,
  verifyGpsSourceToken,
  webhookPathFor,
  computeRunProgress,
  applyOwnTracksLocation,
} from '../../server/services/gps_source_service.js';

function encodeSigned(value) {
  let v = value < 0 ? ~(value << 1) : (value << 1);
  let out = '';
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  out += String.fromCharCode(v + 63);
  return out;
}

function encodePolyline(points) {
  let out = '';
  let prevLat = 0;
  let prevLng = 0;
  for (const [lat, lng] of points) {
    const latE = Math.round(lat * 1e5);
    const lngE = Math.round(lng * 1e5);
    out += encodeSigned(latE - prevLat) + encodeSigned(lngE - prevLng);
    prevLat = latE;
    prevLng = lngE;
  }
  return out;
}

let db;
let parent;
let runId;
let leg1Id;
let leg2Id;
let stopEnd1Id;
let stopEnd2Id;

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
  parent = createUser(db, {
    username: 'parent1', displayName: 'Parent One', role: 'parent', password: 'parentpw123',
  });
  const trip = createTrip(db, parent.id, { name: 'Calc Trip' });
  const leg1 = createLeg(db, trip.id, parent.id, { name: 'Leg 1', sort_order: 0 });
  createStop(db, leg1.id, parent.id, { name: 'Start', lat: 40.0, lng: -74.0 });
  createStop(db, leg1.id, parent.id, { name: 'Mid', lat: 37.0, lng: -96.0 });
  const leg2 = createLeg(db, trip.id, parent.id, { name: 'Leg 2', sort_order: 1 });
  createStop(db, leg2.id, parent.id, { name: 'End', lat: 34.0522, lng: -118.2437 });

  runId = createRunFromTrip(db, trip.id, parent.id, 'Calc Run');
  leg1Id = db.prepare('SELECT id FROM run_legs WHERE run_id = ? ORDER BY sort_order, id').all(runId)[0].id;
  leg2Id = db.prepare('SELECT id FROM run_legs WHERE run_id = ? ORDER BY sort_order, id').all(runId)[1].id;
  const leg1Stops = db.prepare('SELECT id FROM run_stops WHERE leg_id = ? ORDER BY sort_order, id').all(leg1Id);
  stopEnd1Id = leg1Stops[leg1Stops.length - 1].id;
  const leg2Stops = db.prepare('SELECT id FROM run_stops WHERE leg_id = ? ORDER BY sort_order, id').all(leg2Id);
  stopEnd2Id = leg2Stops[leg2Stops.length - 1].id;

  const geom = encodePolyline([[40.0, -74.0], [37.0, -96.0], [34.0522, -118.2437]]);
  db.prepare('UPDATE trip_runs SET route_geom = ? WHERE id = ?').run(geom, runId);
});

afterEach(() => {
  db.close();
});

describe('gps_source_service settings + tokens', () => {
  it('defaults to device mode and lazily creates a 64-hex token', () => {
    assert.equal(getGpsSourceMode(db), 'device');
    const settings = getGpsSourceSettings(db);
    assert.equal(settings.mode, 'device');
    assert.match(settings.token, /^[0-9a-f]{64}$/);
    assert.equal(webhookPathFor(settings.token), `/api/hooks/owntracks/${settings.token}`);
    assert.equal(verifyGpsSourceToken(db, settings.token), true);
    assert.equal(verifyGpsSourceToken(db, 'nope'), false);
    assert.equal(verifyGpsSourceToken(db, null), false);
  });

  it('validates mode and preserves the token when switching modes', () => {
    const initial = getGpsSourceSettings(db);
    assert.throws(() => setGpsSourceMode(db, 'bogus'), (err) => err.status === 400 && err.field === 'mode');

    const shared = setGpsSourceMode(db, 'shared');
    assert.equal(shared.mode, 'shared');
    assert.equal(shared.token, initial.token);
    assert.equal(getGpsSourceMode(db), 'shared');
  });

  it('rotates the token and invalidates the previous one', () => {
    const initial = getGpsSourceSettings(db);
    const rotated = rotateGpsSourceToken(db);
    assert.match(rotated.token, /^[0-9a-f]{64}$/);
    assert.notEqual(rotated.token, initial.token);
    assert.equal(verifyGpsSourceToken(db, rotated.token), true);
    assert.equal(verifyGpsSourceToken(db, initial.token), false);
  });
});

describe('computeRunProgress', () => {
  it('returns null when route_geom is empty or invalid', () => {
    const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
    assert.equal(computeRunProgress(db, { ...run, route_geom: null }, 40, -74), null);
    assert.equal(computeRunProgress(db, { ...run, route_geom: '' }, 40, -74), null);
  });

  it('picks the first leg and its end stop near the start of the route', () => {
    const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
    const derived = computeRunProgress(db, run, 40.0, -74.0);
    assert.equal(derived.progress, 0);
    assert.equal(derived.cur_leg, leg1Id);
    assert.equal(derived.cur_stop, stopEnd1Id);
  });

  it('picks the second leg at the middle/end boundary and end of route', () => {
    const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
    const mid = computeRunProgress(db, run, 37.0, -96.0);
    assert.equal(mid.cur_leg, leg2Id, 'boundary index belongs to the next leg (mirrors legIndexForProgress)');
    assert.equal(mid.cur_stop, stopEnd2Id);

    const end = computeRunProgress(db, run, 34.0522, -118.2437);
    assert.equal(end.progress, 1);
    assert.equal(end.cur_leg, leg2Id);
    assert.equal(end.cur_stop, stopEnd2Id);
  });
});

describe('applyOwnTracksLocation', () => {
  it('converts epoch seconds to ISO and applies the fix', () => {
    const result = applyOwnTracksLocation(db, { _type: 'location', lat: 40.5, lon: -74.5, tst: 1_800_000_000 });
    assert.deepEqual(result, { accepted: true, runId, gps_ignored: false });
    const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
    assert.equal(run.last_lat, 40.5);
    assert.equal(run.last_lng, -74.5);
    assert.equal(run.last_gps_at, new Date(1_800_000_000 * 1000).toISOString());
  });

  it('reports gps_ignored for an older timestamp without rolling back', () => {
    applyOwnTracksLocation(db, { _type: 'location', lat: 40.5, lon: -74.5, tst: 1_800_000_000 });
    const result = applyOwnTracksLocation(db, { _type: 'location', lat: 39.0, lon: -73.0, tst: 1_700_000_000 });
    assert.equal(result.accepted, true);
    assert.equal(result.gps_ignored, true);
    const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
    assert.equal(run.last_lat, 40.5);
  });
});
