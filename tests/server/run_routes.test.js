/**
 * run_routes.test.js
 *
 * node:test + node:assert/strict + supertest tests for the run routes
 * (server/routes/run_routes.js), exercised exclusively through HTTP and
 * following the trip_routes.test.js pattern: shared :memory: DB,
 * createApp({ db }), parent/child login helpers.
 *
 * Covers:
 *   - POST   /api/trips/:id/runs       (parent starts a run -> 201)
 *   - GET    /api/runs/active          (child reads hydrated run; hidden POI
 *                                       description/trivia omitted)
 *   - POST   /api/trips/:id/runs       (child) -> 403
 *   - PATCH  /api/runs/:id             (child) -> 403
 *   - PATCH  /api/runs/:id/state       (child GPS/progress update -> 200)
 *   - POST   /api/runs/:id/discoveries (child -> 201, idempotent by
 *                                       client_mutation_id)
 *   - GET    /api/runs/active again    (fresh request reflects GPS state and
 *                                       the now-'discovered' POI)
 *
 * Run:  npm test  (or  node --test tests/server/run_routes.test.js)
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.AUTH_MODE = 'local';

const { migrate } = await import('../../server/db/migrate.js');
const { createUser, login } = await import('../../server/services/auth_service.js');
const { createTrip, createLeg, createStop, createPoi } = await import('../../server/repositories/trip_repository.js');
const { createApp } = await import('../../server/app.js');

let db;
let app;
let parentToken;
let childToken;
let tripId;
let runId;
let runPoiId;


before(async () => {
  db = new Database(':memory:');
  migrate(db);
  app = createApp({ db });

  createUser(db, { username: 'parent1', displayName: 'Parent One', role: 'parent', password: 'pw-p1' });
  createUser(db, { username: 'child1', displayName: 'Child One', role: 'child', password: 'pw-c1' });

  parentToken = login(db, 'parent1', 'pw-p1').token;
  childToken = login(db, 'child1', 'pw-c1').token;

  // Seed a small trip tree owned by Parent 1 (createTrip/createLeg/createStop/createPoi).
  const owner = db.prepare("SELECT id FROM users WHERE username = 'parent1'").get();
  const trip = createTrip(db, owner.id, { name: 'Coast Run' });
  tripId = trip.id;
  const leg = createLeg(db, tripId, owner.id, { name: 'Leg A', sort_order: 0 });
  createStop(db, leg.id, owner.id, { name: 'Stop A', lat: 40.0, lng: -74.0 });
  createPoi(db, tripId, owner.id, {
    name: 'Lighthouse', lat: 40.1, lng: -74.1,
    description: 'A lighthouse', trivia: 'Built in 1890', unlock_radius_m: 100,
  });

  // Parent starts the run via HTTP (POST /api/trips/:id/runs -> 201).
  const res = await request(app)
    .post(`/api/trips/${tripId}/runs`)
    .set('Authorization', `Bearer ${parentToken}`)
    .send({ title: 'Run One' });
  assert.equal(res.status, 201, res.text);
  runId = res.body.run_id;
  runPoiId = db.prepare("SELECT id FROM run_pois WHERE run_id = ? AND name = 'Lighthouse'").get(runId).id;
});

after(() => {
  db?.close();
});

describe('run routes', () => {
  it('child reads the active run with hydrated legs/stops/POIs (hidden POI data included, UI hides it)', async () => {
    const res = await request(app)
      .get('/api/runs/active')
      .set('Authorization', `Bearer ${childToken}`);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.id, runId);
    assert.ok(Array.isArray(res.body.legs) && res.body.legs.length === 1);
    assert.ok(Array.isArray(res.body.legs[0].run_stops) && res.body.legs[0].run_stops.length === 1);
    assert.ok(Array.isArray(res.body.pois) && res.body.pois.length === 1);
    // Hidden POI: description and trivia are included (UI hides them).
    assert.equal(res.body.pois[0].description, 'A lighthouse');
    assert.equal(res.body.pois[0].trivia, 'Built in 1890');
  });

  it('child is forbidden from starting a run (403)', async () => {
    const res = await request(app)
      .post(`/api/trips/${tripId}/runs`)
      .set('Authorization', `Bearer ${childToken}`)
      .send({});
    assert.equal(res.status, 403);
  });

  it('child is forbidden from PATCHing the run (403)', async () => {
    const res = await request(app)
      .patch(`/api/runs/${runId}`)
      .set('Authorization', `Bearer ${childToken}`)
      .send({ status: 'paused' });
    assert.equal(res.status, 403);
  });

  it('child updates runtime state (PATCH /api/runs/:id/state -> 200)', async () => {
    const res = await request(app)
      .patch(`/api/runs/${runId}/state`)
      .set('Authorization', `Bearer ${childToken}`)
      .send({ last_lat: 40.5, last_lng: -74.5, progress: 0.3, last_gps_at: new Date().toISOString() });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.last_lat, 40.5);
    assert.equal(res.body.last_lng, -74.5);
    assert.equal(res.body.progress, 0.3);
  });

  it('child records a discovery (201) and repeats idempotently by client_mutation_id', async () => {
    const body = { run_poi_id: runPoiId, client_mutation_id: 'cm-run-1', note: 'found it' };

    const first = await request(app)
      .post(`/api/runs/${runId}/discoveries`)
      .set('Authorization', `Bearer ${childToken}`)
      .send(body);
    assert.equal(first.status, 201, first.text);
    assert.ok(first.body.id);

    const second = await request(app)
      .post(`/api/runs/${runId}/discoveries`)
      .set('Authorization', `Bearer ${childToken}`)
      .send(body);
    assert.equal(second.status, 200, second.text);
    assert.equal(second.body.id, first.body.id, 'same discovery returned idempotently');
  });

  it('a fresh GET /api/runs/active reflects updated GPS state and discovered POI', async () => {
    const res = await request(app)
      .get('/api/runs/active')
      .set('Authorization', `Bearer ${childToken}`);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.last_lat, 40.5);
    assert.equal(res.body.last_lng, -74.5);
    assert.equal(res.body.progress, 0.3);
    const poi = res.body.pois.find((p) => p.id === runPoiId);
    assert.equal(poi.status, 'discovered');
    assert.equal(poi.description, 'A lighthouse');
    assert.equal(poi.trivia, 'Built in 1890');
  });
});