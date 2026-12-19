/**
 * gps_source_routes.test.js
 *
 * node:test + supertest tests for the shared GPS settings API and the
 * lightweight active-position endpoint (server/routes/gps_source_routes.js).
 * Uses a fresh :memory: DB and the auth patterns from theme_routes.test.js.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createUser } from '../../server/services/auth_service.js';
import { createTrip, createLeg, createStop } from '../../server/repositories/trip_repository.js';
import { verifyGpsSourceToken, getGpsSourceSettings } from '../../server/services/gps_source_service.js';

let db;
let app;
let parentToken;
let childToken;
let tripId;

const TOKEN_RE = /^[0-9a-f]{64}$/;

async function login(username, password) {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  assert.equal(res.status, 200, `login for ${username}: ${res.text}`);
  return res.body.token;
}

describe('gps_source_routes', () => {
  before(async () => {
    db = openDb(':memory:');
    migrate(db);
    createUser(db, { username: 'parent1', displayName: 'Parent One', role: 'parent', password: 'parentpw123' });
    createUser(db, { username: 'child1', displayName: 'Child One', role: 'child', password: 'childpw123' });
    app = createApp({ db });
    parentToken = await login('parent1', 'parentpw123');
    childToken = await login('child1', 'childpw123');

    const owner = db.prepare("SELECT id FROM users WHERE username = 'parent1'").get();
    const trip = createTrip(db, owner.id, { name: 'GPS Trip' });
    tripId = trip.id;
    const leg = createLeg(db, tripId, owner.id, { name: 'Leg A', sort_order: 0 });
    createStop(db, leg.id, owner.id, { name: 'Stop A', lat: 40.0, lng: -74.0 });
  });

  after(() => {
    db.close();
  });

  // ----------------------------------------- GET /api/settings/gps-source
  describe('GET /api/settings/gps-source', () => {
    it('returns default device mode and lazily creates a webhook token', async () => {
      const res = await request(app)
        .get('/api/settings/gps-source')
        .set('Authorization', `Bearer ${parentToken}`);

      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.mode, 'device');
      assert.match(res.body.token, TOKEN_RE);
      assert.equal(res.body.webhook_path, `/api/hooks/owntracks/${res.body.token}`);
      assert.equal(typeof res.body.updated_at, 'string');

      const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'gps_source'").get();
      assert.ok(row, 'gps_source row persisted in app_settings');
      assert.equal(JSON.parse(row.value_json).token, res.body.token);
    });

    it('rejects a child with 403', async () => {
      const res = await request(app)
        .get('/api/settings/gps-source')
        .set('Authorization', `Bearer ${childToken}`);
      assert.equal(res.status, 403);
      assert.equal(res.body.error, 'forbidden');
      assert.equal(res.body.reason, 'role');
    });

    it('rejects an unauthenticated request with 401', async () => {
      const res = await request(app).get('/api/settings/gps-source');
      assert.equal(res.status, 401);
    });
  });

  // --------------------------------------- PATCH /api/settings/gps-source
  describe('PATCH /api/settings/gps-source', () => {
    it('rejects a child with 403', async () => {
      const res = await request(app)
        .patch('/api/settings/gps-source')
        .set('Authorization', `Bearer ${childToken}`)
        .send({ mode: 'shared' });
      assert.equal(res.status, 403);
      assert.equal(res.body.reason, 'role');
    });

    it('rejects an invalid mode with 400 field mode', async () => {
      const res = await request(app)
        .patch('/api/settings/gps-source')
        .set('Authorization', `Bearer ${parentToken}`)
        .send({ mode: 'something' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid');
      assert.equal(res.body.field, 'mode');
    });

    it('persists shared mode and leaves trip_runs untouched', async () => {
      const before = db.prepare('SELECT COUNT(*) AS c FROM trip_runs').get().c;

      const res = await request(app)
        .patch('/api/settings/gps-source')
        .set('Authorization', `Bearer ${parentToken}`)
        .send({ mode: 'shared' });

      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.mode, 'shared');
      assert.match(res.body.token, TOKEN_RE);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM trip_runs').get().c, before);

      const after = await request(app)
        .get('/api/settings/gps-source')
        .set('Authorization', `Bearer ${parentToken}`);
      assert.equal(after.status, 200);
      assert.equal(after.body.mode, 'shared');
      assert.equal(after.body.token, res.body.token);
    });
  });

  // ------------------------------- POST /api/settings/gps-source/rotate-token
  describe('POST /api/settings/gps-source/rotate-token', () => {
    it('rejects a child with 403', async () => {
      const res = await request(app)
        .post('/api/settings/gps-source/rotate-token')
        .set('Authorization', `Bearer ${childToken}`)
        .send({});
      assert.equal(res.status, 403);
      assert.equal(res.body.reason, 'role');
    });

    it('returns a new token and invalidates the old one', async () => {
      const before = getGpsSourceSettings(db);

      const res = await request(app)
        .post('/api/settings/gps-source/rotate-token')
        .set('Authorization', `Bearer ${parentToken}`)
        .send({});

      assert.equal(res.status, 200, res.text);
      assert.match(res.body.token, TOKEN_RE);
      assert.notEqual(res.body.token, before.token);
      assert.equal(res.body.webhook_path, `/api/hooks/owntracks/${res.body.token}`);
      assert.equal(res.body.mode, before.mode, 'rotation preserves the mode');

      assert.equal(verifyGpsSourceToken(db, res.body.token), true);
      assert.equal(verifyGpsSourceToken(db, before.token), false);
    });
  });

  // ------------------------------------------ GET /api/runs/active/position
  describe('GET /api/runs/active/position', () => {
    it('rejects an unauthenticated request with 401', async () => {
      const res = await request(app).get('/api/runs/active/position');
      assert.equal(res.status, 401);
    });

    it('returns 404 when there is no active/paused run', async () => {
      const res = await request(app)
        .get('/api/runs/active/position')
        .set('Authorization', `Bearer ${childToken}`);
      assert.equal(res.status, 404);
      assert.equal(res.body.error, 'not_found');
    });

    it('returns the lightweight position shape and reflects state updates', async () => {
      const start = await request(app)
        .post(`/api/trips/${tripId}/runs`)
        .set('Authorization', `Bearer ${parentToken}`)
        .send({ title: 'Position Run' });
      assert.equal(start.status, 201, start.text);
      const runId = start.body.run_id;

      const nowIso = new Date().toISOString();
      const patch = await request(app)
        .patch(`/api/runs/${runId}/state`)
        .set('Authorization', `Bearer ${parentToken}`)
        .send({ last_lat: 40.25, last_lng: -74.25, last_gps_at: nowIso, progress: 0.4 });
      assert.equal(patch.status, 200, patch.text);

      const res = await request(app)
        .get('/api/runs/active/position')
        .set('Authorization', `Bearer ${childToken}`);

      assert.equal(res.status, 200, res.text);
      assert.deepEqual(
        Object.keys(res.body).sort(),
        ['cur_leg', 'cur_stop', 'gps_source', 'last_gps_at', 'last_lat', 'last_lng', 'progress', 'run_id', 'status'],
      );
      assert.equal(res.body.run_id, runId);
      assert.equal(res.body.status, 'active');
      assert.equal(res.body.gps_source, 'shared');
      assert.equal(res.body.last_lat, 40.25);
      assert.equal(res.body.last_lng, -74.25);
      assert.equal(res.body.last_gps_at, nowIso);
      assert.equal(res.body.progress, 0.4);
      assert.equal(res.body.cur_leg, null);
      assert.equal(res.body.cur_stop, null);
    });
  });
});
