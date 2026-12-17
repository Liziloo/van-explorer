/**
 * run_route_refresh.test.js
 *
 * node:test + node:assert/strict + supertest tests for the route-refresh
 * behaviour of POST /api/runs/:id/route (server/routes/run_routes.js),
 * exercised exclusively through HTTP with a stubbed routeService — no
 * real routing provider is contacted.
 *
 * Covers, in sequence against one active run:
 *   - initial route fetch                 -> route_ver 1, frozen: false
 *   - second automatic refresh within the
 *     5-minute cooldown                   -> frozen: true, version unchanged,
 *                                            provider not called again
 *   - parent force: true inside cooldown  -> route_ver 2, frozen: false
 *   - child force: true                   -> 403, provider not called
 *   - routing provider failure (forced)   -> existing route_geom preserved,
 *                                            frozen: true, version unchanged
 *
 * Run:  npm test  (or  node --test tests/server/run_route_refresh.test.js)
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.AUTH_MODE = 'local';

const { migrate } = await import('../../server/db/migrate.js');
const { createUser, login } = await import('../../server/services/auth_service.js');
const { createTrip, createLeg, createStop } = await import('../../server/repositories/trip_repository.js');
const { createApp } = await import('../../server/app.js');

let db;
let app;
let parentToken;
let childToken;
let runId;

// Stub routing provider: counts attempts, returns distinct geometry per
// successful compute, and can be switched to failing mode.
let computeAttempts = 0;
let successfulComputes = 0;
let providerFails = false;
const routeService = {
  async computeRoute() {
    computeAttempts += 1;
    if (providerFails) throw new Error('routing provider unavailable');
    successfulComputes += 1;
    return {
      geom: `geom-${successfulComputes}`,
      dist_m: successfulComputes * 1000,
      dur_s: successfulComputes * 100,
    };
  },
};

const GPS = { lat: 40.5, lng: -74.5 };

function postRoute(token, body) {
  return request(app)
    .post(`/api/runs/${runId}/route`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

before(async () => {
  db = new Database(':memory:');
  migrate(db);
  app = createApp({ db, routeService });

  createUser(db, { username: 'parent1', displayName: 'Parent One', role: 'parent', password: 'pw-p1' });
  createUser(db, { username: 'child1', displayName: 'Child One', role: 'child', password: 'pw-c1' });

  parentToken = login(db, 'parent1', 'pw-p1').token;
  childToken = login(db, 'child1', 'pw-c1').token;

  const owner = db.prepare("SELECT id FROM users WHERE username = 'parent1'").get();
  const trip = createTrip(db, owner.id, { name: 'Refresh Run' });
  const leg = createLeg(db, trip.id, owner.id, { name: 'Leg A', sort_order: 0 });
  createStop(db, leg.id, owner.id, { name: 'Stop A', lat: 40.0, lng: -74.0 });

  const res = await request(app)
    .post(`/api/trips/${trip.id}/runs`)
    .set('Authorization', `Bearer ${parentToken}`)
    .send({ title: 'Refresh Run' });
  assert.equal(res.status, 201, res.text);
  runId = res.body.run_id;
});

after(() => {
  db?.close();
});

describe('run route refresh (POST /api/runs/:id/route)', () => {
  let firstGeom;

  it('initial route fetch computes the route and sets route_ver to 1', async () => {
    const res = await postRoute(childToken, { ...GPS });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.route_ver, 1);
    assert.equal(res.body.frozen, false);
    assert.equal(res.body.route_geom, 'geom-1');
    assert.equal(res.body.route_dist_m, 1000);
    assert.equal(res.body.route_dur_s, 100);
    assert.equal(computeAttempts, 1);
    firstGeom = res.body.route_geom;
  });

  it('second automatic refresh within 5 minutes is blocked by the cooldown', async () => {
    const res = await postRoute(childToken, { ...GPS });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.frozen, true);
    assert.equal(res.body.route_ver, 1);
    assert.equal(res.body.route_geom, firstGeom);
    assert.equal(computeAttempts, 1, 'provider must not be called during cooldown');
  });

  it('parent force: true bypasses the cooldown and increments route_ver to 2', async () => {
    const res = await postRoute(parentToken, { ...GPS, force: true });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.route_ver, 2);
    assert.equal(res.body.frozen, false);
    assert.equal(res.body.route_geom, 'geom-2');
    assert.notEqual(res.body.route_geom, firstGeom);
    assert.equal(computeAttempts, 2);
  });

  it('child force: true is forbidden (403) and does not call the provider', async () => {
    const res = await postRoute(childToken, { ...GPS, force: true });
    assert.equal(res.status, 403, res.text);
    assert.equal(computeAttempts, 2, 'provider must not be called for a forbidden force');
  });

  it('routing provider failure preserves the existing route_geom with frozen: true', async () => {
    providerFails = true;
    try {
      // Parent force is needed to reach the provider inside the cooldown.
      const res = await postRoute(parentToken, { ...GPS, force: true });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.frozen, true);
      assert.equal(res.body.route_ver, 2);
      assert.equal(res.body.route_geom, 'geom-2');
      assert.equal(res.body.route_dist_m, 2000);
      assert.equal(res.body.route_dur_s, 200);
      assert.equal(computeAttempts, 3, 'forced refresh should have attempted the provider');
    } finally {
      providerFails = false;
    }

    const stored = db.prepare('SELECT route_geom, route_ver FROM trip_runs WHERE id = ?').get(runId);
    assert.equal(stored.route_geom, 'geom-2', 'stored geometry untouched after provider failure');
    assert.equal(stored.route_ver, 2, 'stored version untouched after provider failure');
  });

  it('out-of-range coordinates are rejected (400) without calling the provider', async () => {
    const attemptsBefore = computeAttempts;

    const resLat = await postRoute(parentToken, { lat: 999, lng: -74 });
    assert.equal(resLat.status, 400, resLat.text);
    assert.equal(resLat.body.field, 'lat');

    const resLng = await postRoute(parentToken, { lat: 40, lng: 181 });
    assert.equal(resLng.status, 400, resLng.text);
    assert.equal(resLng.body.field, 'lng');

    assert.equal(computeAttempts, attemptsBefore, 'provider must not be called for invalid coordinates');
  });
});

