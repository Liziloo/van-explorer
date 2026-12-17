import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.AUTH_MODE = 'local';

const { migrate } = await import('../../server/db/migrate.js');
const { createUser, login } = await import('../../server/services/auth_service.js');
const { createApp } = await import('../../server/app.js');

let db;
let app;

let parent1Token;
let parent2Token;
let child1Token;

// Shared trip tree created by the owner (Parent 1) during `before`.
let tripId;
let legId;
let stopId;
let poiId;
let groupId;
let choiceId;
let timeRefId;

before(() => {
  db = new Database(':memory:');
  migrate(db);
  app = createApp({ db });

  createUser(db, { username: 'parent1', displayName: 'Parent One', role: 'parent', password: 'pw-p1' });
  createUser(db, { username: 'parent2', displayName: 'Parent Two', role: 'parent', password: 'pw-p2' });
  createUser(db, { username: 'child1', displayName: 'Child One', role: 'child', password: 'pw-c1' });

  parent1Token = login(db, 'parent1', 'pw-p1').token;
  parent2Token = login(db, 'parent2', 'pw-p2').token;
  child1Token = login(db, 'child1', 'pw-c1').token;
});

after(() => {
  db?.close();
});

before(async function () {
  // Seed a full trip tree owned by Parent 1 after users/tokens exist.
  tripId = db.prepare(
    "INSERT INTO trips (owner, name, description, sort_order, created_at, updated_at) VALUES (?, 'Owner Trip', '', 0, '', '')"
  ).run(1).lastInsertRowid;

  legId = db.prepare("INSERT INTO legs (trip_id, name, sort_order) VALUES (?, 'Leg A', 0)").run(tripId).lastInsertRowid;
  stopId = db.prepare(
    "INSERT INTO stops (leg_id, name, lat, lng, description, sort_order) VALUES (?, 'Stop A', 40.0, -73.0, '', 0)"
  ).run(legId).lastInsertRowid;

  poiId = db.prepare(
    "INSERT INTO pois (trip_id, leg_id, name, lat, lng, description, category, unlock_radius_m, sort_order) VALUES (?, ?, 'Poi A', 41.0, -74.0, '', 'other', 500, 0)"
  ).run(tripId, legId).lastInsertRowid;

  groupId = db.prepare(
    "INSERT INTO choice_groups (stop_id, name, is_active, sort_order) VALUES (?, 'Group A', 1, 0)"
  ).run(stopId).lastInsertRowid;
  choiceId = db.prepare(
    "INSERT INTO choices (group_id, label, value, sort_order) VALUES (?, 'Choice A', 'v', 0)"
  ).run(groupId).lastInsertRowid;

  timeRefId = db.prepare(
    "INSERT INTO time_references (trip_id, name, minutes, icon) VALUES (?, 'Bath break', 10, 'clock')"
  ).run(tripId).lastInsertRowid;
});

const auth1 = (req) => req.set('Authorization', `Bearer ${parent1Token}`);
const authC = (req) => req.set('Authorization', `Bearer ${child1Token}`);

test('POST /api/trips creates a trip (201)', async () => {
  const res = await request(app).post('/api/trips').set('Authorization', 'Bearer ' + parent1Token).send({ name: 'New Trip', description: 'a fresh trip' });
  assert.equal(res.status, 201);
  assert.ok(res.body.trip_id);
});

test('GET /api/trips lists trips for any authenticated user (single-family mode)', async () => {
  const res = await request(app).get('/api/trips').set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body));
  assert.ok(res.body.some((t) => t.id === tripId));

  const childRes = await request(app).get('/api/trips').set('Authorization', 'Bearer ' + child1Token);
  assert.equal(childRes.status, 200);
  assert.ok(childRes.body.some((t) => t.id === tripId));
});

test('GET /api/trips/:id returns fully hydrated structure', async () => {
  const res = await request(app).get(`/api/trips/${tripId}`).set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(res.status, 200);
  assert.equal(res.body.id, tripId);
  assert.ok(Array.isArray(res.body.legs));
  const leg = res.body.legs.find((l) => l.id === legId);
  assert.ok(leg);
  const stop = leg.stops.find((s) => s.id === stopId);
  assert.ok(stop);
  const group = stop.choice_groups.find((g) => g.id === groupId);
  assert.ok(group);
  const choice = group.choices.find((c) => c.id === choiceId);
  assert.ok(choice);
  assert.ok(Array.isArray(res.body.pois));
  assert.ok(res.body.pois.some((p) => p.id === poiId));
  assert.ok(Array.isArray(res.body.time_references));
  assert.ok(res.body.time_references.some((r) => r.id === timeRefId));
});

test('PATCH /api/trips/:id updates the trip', async () => {
  const res = await request(app).patch(`/api/trips/${tripId}`).set('Authorization', 'Bearer ' + parent1Token).send({ name: 'Renamed Trip' });
  assert.equal(res.status, 200);
  assert.equal(res.body.name, 'Renamed Trip');
});

test('PATCH reorders legs via sort_order', async () => {
  const other = db.prepare("INSERT INTO legs (trip_id, name, sort_order) VALUES (?, 'Leg B', 5)").run(tripId).lastInsertRowid;
  const res = await request(app).patch(`/api/legs/${other}`).set('Authorization', 'Bearer ' + parent1Token).send({ sort_order: -1 });
  assert.equal(res.status, 200);

  const detail = await request(app).get(`/api/trips/${tripId}`).set('Authorization', 'Bearer ' + parent1Token);
  const order = detail.body.legs.map((l) => l.id);
  assert.ok(order.indexOf(other) < order.indexOf(legId));
});

test('POST /api/trips/:id/duplicate returns 201 deep copy', async () => {
  const res = await request(app)
    .post(`/api/trips/${tripId}/duplicate`)
    .set('Authorization', 'Bearer ' + parent1Token)
    .send({ name: 'Copy of Owner Trip' });
  assert.equal(res.status, 201);
  const copyId = res.body.trip_id;
  assert.ok(copyId);
  assert.notEqual(copyId, tripId);

  const copy = await request(app).get(`/api/trips/${copyId}`).set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(copy.body.name, 'Copy of Owner Trip');
  const copyLeg = copy.body.legs.find((l) => l.name === 'Leg A');
  assert.ok(copyLeg);
  assert.equal(copyLeg.stops.length, 1);
  assert.equal(copyLeg.stops[0].choice_groups.length, 1);
  assert.equal(copyLeg.stops[0].choice_groups[0].choices.length, 1);
  assert.equal(copy.body.pois.length, 1);
  assert.ok(copy.body.pois[0].id !== poiId);
  assert.equal(copy.body.time_references.length, 1);
  assert.ok(copy.body.time_references[0].id !== timeRefId);
});

test('DELETE /api/trips/:id cascades', async () => {
  const fresh = await request(app).post('/api/trips').set('Authorization', 'Bearer ' + parent1Token).send({ name: 'Cascade Trip' });
  const freshId = fresh.body.trip_id;
  const freshLeg = await request(app).post(`/api/trips/${freshId}/legs`).set('Authorization', 'Bearer ' + parent1Token).send({ name: 'L' });
  const freshStop = await request(app)
    .post(`/api/legs/${freshLeg.body.leg_id}/stops`)
    .set('Authorization', 'Bearer ' + parent1Token)
    .send({ name: 'S', lat: 10, lng: 10 });

  const del = await request(app).delete(`/api/trips/${freshId}`).set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(del.status, 200);

  const gone = await request(app).get(`/api/trips/${freshId}`).set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(gone.status, 404);

  const legCount = db.prepare('SELECT COUNT(*) AS n FROM legs WHERE id = ?').get(freshLeg.body.leg_id).n;
  assert.equal(legCount, 0);
  const stopCount = db.prepare('SELECT COUNT(*) AS n FROM stops WHERE id = ?').get(freshStop.body.stop_id).n;
  assert.equal(stopCount, 0);
});

test('POST child mutations are rejected (403 role)', async () => {
  const res = await request(app).post('/api/trips').set('Authorization', 'Bearer ' + child1Token).send({ name: 'nope' });
  assert.equal(res.status, 403);
});

test('child cannot mutate an existing trip', async () => {
  const res = await request(app)
    .patch(`/api/trips/${tripId}`)
    .set('Authorization', 'Bearer ' + child1Token)
    .send({ name: 'hax' });
  assert.equal(res.status, 403);
});

test('Parent 2 cannot mutate Parent 1 resources (403 owner)', async () => {
  const patch = await request(app).patch(`/api/trips/${tripId}`).set('Authorization', 'Bearer ' + parent2Token).send({ name: 'stolen' });
  assert.equal(patch.status, 403);
  assert.equal(patch.body.reason, 'owner');

  const del = await request(app).delete(`/api/trips/${tripId}`).set('Authorization', 'Bearer ' + parent2Token);
  assert.equal(del.status, 403);

  const legPatch = await request(app).patch(`/api/legs/${legId}`).set('Authorization', 'Bearer ' + parent2Token).send({ name: 'stolen' });
  assert.equal(legPatch.status, 403);

  const dup = await request(app)
    .post(`/api/trips/${tripId}/duplicate`)
    .set('Authorization', 'Bearer ' + parent2Token)
    .send({ name: 'stolen copy' });
  assert.equal(dup.status, 403);
});

test('invalid ids return 404 / 400 as appropriate', async () => {
  const missing = await request(app).get('/api/trips/999999').set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(missing.status, 404);

  const badLeg = await request(app).post('/api/trips/999999/legs').set('Authorization', 'Bearer ' + parent1Token).send({ name: 'x' });
  assert.equal(badLeg.status, 404);
});

test('invalid coordinates return 400 with field', async () => {
  const res = await request(app)
    .post(`/api/legs/${legId}/stops`)
    .set('Authorization', 'Bearer ' + parent1Token)
    .send({ name: 'bad stop', lat: 999, lng: 0 });
  assert.equal(res.status, 400);
  assert.equal(res.body.field, 'lat');
});

test('missing required field returns 400 with field', async () => {
  const res = await request(app)
    .post(`/api/trips/${tripId}/legs`)
    .set('Authorization', 'Bearer ' + parent1Token)
    .send({ sort_order: 0 });
  assert.equal(res.status, 400);
  assert.equal(res.body.field, 'name');
});

test('unauthenticated requests are rejected (401)', async () => {
  const res = await request(app).get('/api/trips');
  assert.equal(res.status, 401);
});

test('GET /api/geocode rejects child role (403)', async () => {
  const res = await request(app).get('/api/geocode?q=Chicago').set('Authorization', 'Bearer ' + child1Token);
  assert.equal(res.status, 403);
});

test('GET /api/geocode with missing/empty q returns 400', async () => {
  const missing = await request(app).get('/api/geocode').set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(missing.status, 400);

  const empty = await request(app).get('/api/geocode?q=').set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(empty.status, 400);

  const blank = await request(app).get('/api/geocode?q=%20%20').set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(blank.status, 400);
});

test('GET /api/geocode/suggest rejects child role (403)', async () => {
  const res = await request(app).get('/api/geocode/suggest?q=Chicago').set('Authorization', 'Bearer ' + child1Token);
  assert.equal(res.status, 403);
});

test('GET /api/geocode/suggest with no q returns 400', async () => {
  const missing = await request(app).get('/api/geocode/suggest').set('Authorization', 'Bearer ' + parent1Token);
  assert.equal(missing.status, 400);
});

