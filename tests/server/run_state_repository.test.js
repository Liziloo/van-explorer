/**
 * run_state_repository.test.js
 *
 * node:test + node:assert/strict tests for the run_state_repository module:
 *   - updateRunLifecycle  (mid-run stop 'add' / 'skip')
 *   - updateRunState      (coordinates, progress, stale GPS guard)
 *   - recordDiscovery     (idempotent POI discovery)
 *
 * Run:  npm test  (or  node --test tests/server/run_state_repository.test.js)
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import openDb from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createUser } from '../../server/repositories/user_repository.js';
import { createTrip, createLeg, createStop, createPoi } from '../../server/repositories/trip_repository.js';
import { createRunFromTrip } from '../../server/repositories/run_repository.js';
import { updateRunLifecycle, updateRunState, recordDiscovery } from '../../server/repositories/run_state_repository.js';
import { ApiError } from '../../server/app.js';

let db;

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
});

afterEach(() => {
  db.close();
});

function seed() {
  const parent = createUser(db, { username: 'parent', displayName: 'Parent', role: 'parent', passwordHash: null });
  const trip = createTrip(db, parent.id, { name: 'Coast Run' });
  const leg = createLeg(db, trip.id, parent.id, { name: 'Leg A', sort_order: 0 });
  const stop = createStop(db, leg.id, parent.id, { name: 'Stop A', lat: 40.0, lng: -74.0 });
  const poi = createPoi(db, trip.id, parent.id, {
    name: 'Poi A', lat: 40.1, lng: -74.1,
    description: 'A lighthouse', unlock_radius_m: 100,
  });
  const runId = createRunFromTrip(db, trip.id, parent.id, 'Run One');
  return { parent, trip, leg, stop, poi, runId };
}

function runStops(runId) {
  return db.prepare('SELECT * FROM run_stops WHERE run_id = ? ORDER BY id').all(runId);
}

describe('updateRunLifecycle — mid-run stop edits', () => {
  it("'add' (def_id = null) inserts a run_stops row without touching trips/stops", () => {
    const { parent, runId, leg, stop } = seed();
    const runLegId = db.prepare('SELECT id FROM run_legs WHERE def_id = ?').get(leg.id).id;

    updateRunLifecycle(db, runId, parent.id, {
      stops: [{ action: 'add', leg_id: runLegId, name: 'Impromptu Diner', lat: 40.5, lng: -74.5 }],
    });

    const stops = runStops(runId);
    assert.equal(stops.length, 2, 'run has original + added stop');
    const added = stops.find((s) => s.name === 'Impromptu Diner');
    assert.ok(added);
    assert.equal(added.def_id, null, 'mid-run added stop has def_id = null');
    assert.equal(added.status, 'planned');

    // trips / trips_stops definitions are untouched
    assert.equal(db.prepare('SELECT COUNT(*) c FROM stops').get().c, 1);
    assert.equal(db.prepare('SELECT name FROM stops WHERE id = ?').get(stop.id).name, 'Stop A');
  });

  it("'skip' marks the run stop 'skipped' without touching trips/stops", () => {
    const { parent, runId, stop } = seed();
    const runStopId = db.prepare('SELECT id FROM run_stops WHERE def_id = ?').get(stop.id).id;

    updateRunLifecycle(db, runId, parent.id, { stops: [{ action: 'skip', stop_id: runStopId }] });

    assert.equal(db.prepare('SELECT status FROM run_stops WHERE id = ?').get(runStopId).status, 'skipped');
    // trips-side stops row is untouched (name/lat/lng unchanged, count unchanged)
    assert.equal(db.prepare('SELECT COUNT(*) c FROM stops').get().c, 1);
    assert.equal(db.prepare('SELECT name FROM stops WHERE id = ?').get(stop.id).name, 'Stop A');
    assert.equal(db.prepare('SELECT lat FROM stops WHERE id = ?').get(stop.id).lat, 40.0);
  });

  it("'add' with a leg_id from another run rejects with 400 leg_id and inserts no row", () => {
    const { parent, trip, leg, runId } = seed();
    const otherRunId = createRunFromTrip(db, trip.id, parent.id, 'Run Two');
    const otherRunLegId = db.prepare('SELECT id FROM run_legs WHERE run_id = ? AND def_id = ?').get(otherRunId, leg.id).id;
    const before = runStops(runId).length;

    assert.throws(
      () => updateRunLifecycle(db, runId, parent.id, {
        stops: [{ action: 'add', leg_id: otherRunLegId, name: 'Wrong Run Stop', lat: 40.5, lng: -74.5 }],
      }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.field, 'leg_id');
        return true;
      }
    );
    assert.equal(runStops(runId).length, before, 'no run_stops row inserted');
  });

  it("'add' with lat: 'abc' rejects with 400 lat and inserts no row", () => {
    const { parent, runId, leg } = seed();
    const runLegId = db.prepare('SELECT id FROM run_legs WHERE run_id = ? AND def_id = ?').get(runId, leg.id).id;
    const before = runStops(runId).length;

    assert.throws(
      () => updateRunLifecycle(db, runId, parent.id, {
        stops: [{ action: 'add', leg_id: runLegId, name: 'Bad Lat Stop', lat: 'abc', lng: -74.5 }],
      }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.field, 'lat');
        return true;
      }
    );
    assert.equal(runStops(runId).length, before, 'no run_stops row inserted');
  });

  it("'update' with lat: 999 rejects with 400 lat without changing the row", () => {
    const { parent, runId, stop } = seed();
    const runStopId = db.prepare('SELECT id FROM run_stops WHERE run_id = ? AND def_id = ?').get(runId, stop.id).id;

    assert.throws(
      () => updateRunLifecycle(db, runId, parent.id, {
        stops: [{ action: 'update', stop_id: runStopId, lat: 999 }],
      }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.field, 'lat');
        return true;
      }
    );
    assert.equal(db.prepare('SELECT lat FROM run_stops WHERE id = ?').get(runStopId).lat, 40.0, 'row unchanged');
  });
});

describe('updateRunState', () => {
  it('updates coordinates, progress, and ignores stale last_gps_at', () => {
    const { parent, runId } = seed();

    // Fresh GPS update succeeds.
    let res = updateRunState(db, runId, {
      last_lat: 40.1, last_lng: -74.1, progress: 0.25, last_gps_at: '2026-01-01T00:00:00.000Z',
    });
    assert.equal(res.gps_ignored, false);
    assert.equal(res.last_lat, 40.1);
    assert.equal(res.last_lng, -74.1);
    assert.equal(res.progress, 0.25);

    // A stale (older) last_gps_at is ignored; coordinates are NOT overwritten.
    res = updateRunState(db, runId, {
      last_lat: 99.9, last_lng: 99.9, last_gps_at: '2025-12-31T23:59:59.000Z',
    });
    assert.equal(res.gps_ignored, true);
    assert.equal(res.last_lat, 40.1, 'stale coordinate update ignored');
    assert.equal(res.last_lng, -74.1);
    assert.equal(res.last_gps_at, '2026-01-01T00:00:00.000Z');
  });

  it('rejects unknown cur_leg / cur_stop with 400 (no 500) and accepts null', () => {
    const { runId } = seed();

    assert.throws(
      () => updateRunState(db, runId, { cur_leg: 999999 }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.field, 'cur_leg');
        return true;
      }
    );

    assert.throws(
      () => updateRunState(db, runId, { cur_stop: 999999 }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.field, 'cur_stop');
        return true;
      }
    );

    const runLegId = db.prepare('SELECT id FROM run_legs WHERE run_id = ?').get(runId).id;
    const runStopId = db.prepare('SELECT id FROM run_stops WHERE run_id = ?').get(runId).id;

    let res = updateRunState(db, runId, { cur_leg: runLegId, cur_stop: runStopId });
    assert.equal(res.cur_leg, runLegId);
    assert.equal(res.cur_stop, runStopId);

    res = updateRunState(db, runId, { cur_leg: null, cur_stop: null });
    assert.equal(res.cur_leg, null);
    assert.equal(res.cur_stop, null);
  });
});

describe('recordDiscovery', () => {
  it('marks POI discovered and is idempotent by client_mutation_id', () => {
    const { parent, runId, poi } = seed();
    const runPoiId = db.prepare('SELECT id FROM run_pois WHERE def_id = ?').get(poi.id).id;
    assert.equal(db.prepare('SELECT status FROM run_pois WHERE id = ?').get(runPoiId).status, 'hidden');

    const first = recordDiscovery(db, runId, parent.id, {
      run_poi_id: runPoiId, client_mutation_id: 'cm-1', note: 'found it',
    });
    assert.ok(first.id);
    assert.equal(first.poi_id, runPoiId);
    assert.equal(first.client_mutation_id, 'cm-1');
    assert.equal(db.prepare('SELECT status FROM run_pois WHERE id = ?').get(runPoiId).status, 'discovered');

    // Second call with the same client_mutation_id returns the existing row.
    const second = recordDiscovery(db, runId, parent.id, {
      run_poi_id: runPoiId, client_mutation_id: 'cm-1',
    });
    assert.equal(second.id, first.id, 'returns the same row idempotently');
    assert.equal(db.prepare('SELECT COUNT(*) c FROM run_discoveries WHERE client_mutation_id = ?').get('cm-1').c, 1);
  });
});
