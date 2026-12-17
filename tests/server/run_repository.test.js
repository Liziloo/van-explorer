/**
 * run_repository.test.js
 *
 * node:test + node:assert/strict tests for the run_repository module
 * (createRunFromTrip / getActiveRunHydrated). Each test opens a fresh
 * :memory: DB, applies migrations, and tears the handle down afterwards.
 *
 * Run:  npm test  (or  node --test tests/server/run_repository.test.js)
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import openDb from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createUser } from '../../server/repositories/user_repository.js';
import { createTrip, createLeg, createStop, createPoi } from '../../server/repositories/trip_repository.js';
import { createChoiceGroup, createChoice } from '../../server/repositories/trip_content_repository.js';
import { createRunFromTrip, getActiveRunHydrated } from '../../server/repositories/run_repository.js';

let db;

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
});

afterEach(() => {
  db.close();
});

function seedTrip() {
  const parent = createUser(db, { username: 'parent', displayName: 'Parent', role: 'parent', passwordHash: null });
  const trip = createTrip(db, parent.id, { name: 'Coast Run' });
  const leg = createLeg(db, trip.id, parent.id, { name: 'Leg A', sort_order: 0 });
  const stop = createStop(db, leg.id, parent.id, { name: 'Stop A', lat: 40.0, lng: -74.0 });
  const poi = createPoi(db, trip.id, parent.id, {
    name: 'Poi A', lat: 40.1, lng: -74.1,
    description: 'A lighthouse', trivia: 'Built in 1890', unlock_radius_m: 100,
  });
  const group = createChoiceGroup(db, stop.id, parent.id, { name: 'Snack?' });
  createChoice(db, group.id, parent.id, { label: 'Pizza' });
  createChoice(db, group.id, parent.id, { label: 'Bacon' });
  return { parent, trip, leg, stop, poi, group };
}

describe('createRunFromTrip', () => {
  it('clones legs, stops, POIs, groups, choices and seeds available choice states', () => {
    const { parent, trip, leg, stop, poi, group } = seedTrip();
    const runId = createRunFromTrip(db, trip.id, parent.id, 'Run One');

    const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
    assert.equal(run.status, 'active');
    assert.equal(run.title, 'Run One');

    const runLegs = db.prepare('SELECT * FROM run_legs WHERE run_id = ?').all(runId);
    assert.equal(runLegs.length, 1);
    assert.equal(runLegs[0].name, leg.name);

    const runStops = db.prepare('SELECT * FROM run_stops WHERE run_id = ?').all(runId);
    assert.equal(runStops.length, 1);
    assert.equal(runStops[0].def_id, stop.id);

    const runPois = db.prepare('SELECT * FROM run_pois WHERE run_id = ?').all(runId);
    assert.equal(runPois.length, 1);
    assert.equal(runPois[0].def_id, poi.id);
    assert.equal(runPois[0].status, 'hidden');

    const runGroups = db.prepare('SELECT * FROM run_choice_groups WHERE run_id = ?').all(runId);
    assert.equal(runGroups.length, 1);
    assert.equal(runGroups[0].def_id, group.id);

    const runChoices = db.prepare('SELECT * FROM run_choices WHERE run_id = ?').all(runId);
    assert.deepEqual(runChoices.map((c) => c.label).sort(), ['Bacon', 'Pizza']);

    const states = db.prepare('SELECT * FROM run_choice_states WHERE run_id = ?').all(runId);
    assert.equal(states.length, 1);
    assert.equal(states[0].group_id, runGroups[0].id);
    assert.equal(states[0].status, 'available');
  });

  it('ends any prior active run before starting a new one', () => {
    const { parent, trip } = seedTrip();
    const firstRunId = createRunFromTrip(db, trip.id, parent.id);

    const secondRunId = createRunFromTrip(db, trip.id, parent.id, 'Second');
    assert.notEqual(secondRunId, firstRunId);

    const first = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(firstRunId);
    assert.equal(first.status, 'ended');
    assert.ok(first.ended_at);
    assert.equal(db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(secondRunId).status, 'active');
  });

  it('ends a prior active run that belongs to a different trip', () => {
    const { parent, trip } = seedTrip();
    const otherTrip = createTrip(db, parent.id, { name: 'Mountain Run' });

    const firstRunId = createRunFromTrip(db, trip.id, parent.id, 'Coast Run');
    const secondRunId = createRunFromTrip(db, otherTrip.id, parent.id, 'Mountain Run');
    assert.notEqual(secondRunId, firstRunId);

    const first = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(firstRunId);
    assert.equal(first.status, 'ended');
    assert.ok(first.ended_at);

    const second = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(secondRunId);
    assert.equal(second.status, 'active');

    const hydrated = getActiveRunHydrated(db);
    assert.ok(hydrated);
    assert.equal(hydrated.id, secondRunId);
    assert.equal(hydrated.trip_id, otherTrip.id);
  });
});

describe('getActiveRunHydrated', () => {
  it('returns description/trivia on hidden POIs in full and still presents them once discovered', () => {
    const { parent, trip, poi } = seedTrip();
    const runId = createRunFromTrip(db, trip.id, parent.id);
    const runPoiId = db.prepare('SELECT id FROM run_pois WHERE def_id = ?').get(poi.id).id;

    let hydrated = getActiveRunHydrated(db);
    assert.ok(hydrated);
    assert.equal(hydrated.id, runId);
    assert.equal(hydrated.pois.length, 1);
    assert.equal(hydrated.pois[0].description, 'A lighthouse');
    assert.equal(hydrated.pois[0].trivia, 'Built in 1890');

    db.prepare("UPDATE run_pois SET status = 'discovered' WHERE id = ?").run(runPoiId);

    hydrated = getActiveRunHydrated(db);
    assert.equal(hydrated.pois[0].description, 'A lighthouse');
    assert.equal(hydrated.pois[0].trivia, 'Built in 1890');
  });
});
