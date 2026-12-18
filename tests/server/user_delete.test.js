/**
 * user_delete.test.js
 *
 * HTTP + repository tests for DELETE /api/users/:id:
 *   - parent-only (401/403), id validation (400), missing user (404)
 *   - self-deletion refused (409 cannot_delete_self)
 *   - deleting a child revokes sessions and keeps choices/discoveries
 *     (user link -> NULL, run_pois stays discovered)
 *   - deleting a parent transfers owned trips/images/runs to the acting parent
 *
 * Run:  node --test tests/server/user_delete.test.js
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createApp } from '../../server/app.js';
import { createUser, login } from '../../server/services/auth_service.js';
import { createTrip, createLeg, createStop, createPoi } from '../../server/repositories/trip_repository.js';
import { createRunFromTrip } from '../../server/repositories/run_repository.js';
import { recordDiscovery } from '../../server/repositories/run_state_repository.js';

let db;
let app;

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
  app = createApp({ db });
});

afterEach(() => {
  db.close();
});

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

function seedFamily() {
  const parentA = createUser(db, {
    username: 'parenta', displayName: 'Parent A', role: 'parent', password: 'parentpw-a',
  });
  const parentB = createUser(db, {
    username: 'parentb', displayName: 'Parent B', role: 'parent', password: 'parentpw-b',
  });
  const kid = createUser(db, {
    username: 'kid', displayName: 'Kid', role: 'child', password: 'kidpw-123',
  });
  return {
    parentA,
    parentB,
    kid,
    parentAToken: login(db, 'parenta', 'parentpw-a').token,
    parentBToken: login(db, 'parentb', 'parentpw-b').token,
    kidToken: login(db, 'kid', 'kidpw-123').token,
  };
}

function seedTripTree(owner) {
  const trip = createTrip(db, owner.id, { name: 'Family Trip' });
  const leg = createLeg(db, trip.id, owner.id, { name: 'Leg A', sort_order: 0 });
  const stop = createStop(db, leg.id, owner.id, { name: 'Stop A', lat: 40.0, lng: -74.0 });
  const poi = createPoi(db, trip.id, owner.id, {
    name: 'POI A', lat: 40.1, lng: -74.1, description: 'A lighthouse', unlock_radius_m: 100,
  });
  return { trip, leg, stop, poi };
}

describe('DELETE /api/users/:id — authorization and validation', () => {
  it('returns 401 when unauthenticated', async () => {
    const { kid } = seedFamily();
    const res = await request(app).delete(`/api/users/${kid.id}`);
    assert.equal(res.status, 401);
  });

  it('returns 403 for a child', async () => {
    const { parentB, kid, kidToken } = seedFamily();
    const res = await request(app).delete(`/api/users/${parentB.id}`).set(auth(kidToken));
    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'forbidden');
    assert.equal(res.body.reason, 'role');
    assert.ok(db.prepare('SELECT id FROM users WHERE id = ?').get(parentB.id), 'target still exists');
    assert.ok(db.prepare('SELECT id FROM users WHERE id = ?').get(kid.id), 'caller still exists');
  });

  it('returns 400 for a non-numeric id', async () => {
    const { parentAToken } = seedFamily();
    const res = await request(app).delete('/api/users/not-an-id').set(auth(parentAToken));
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'invalid');
    assert.equal(res.body.field, 'id');
  });

  it('returns 404 for an unknown user', async () => {
    const { parentAToken } = seedFamily();
    const res = await request(app).delete('/api/users/999999').set(auth(parentAToken));
    assert.equal(res.status, 404);
    assert.equal(res.body.error, 'not_found');
  });

  it('refuses self-deletion with 409 cannot_delete_self', async () => {
    const { parentA, parentAToken } = seedFamily();
    const res = await request(app).delete(`/api/users/${parentA.id}`).set(auth(parentAToken));
    assert.equal(res.status, 409);
    assert.equal(res.body.error, 'cannot_delete_self');

    assert.ok(db.prepare('SELECT id FROM users WHERE id = ?').get(parentA.id), 'account kept');
    const me = await request(app).get('/api/auth/me').set(auth(parentAToken));
    assert.equal(me.status, 200, 'session still valid');
  });
});

describe('DELETE /api/users/:id — child with run history', () => {
  it('revokes sessions and preserves choices/discoveries with user_id null', async () => {
    const { parentA, kid, parentAToken, kidToken } = seedFamily();
    const { trip, poi } = seedTripTree(parentA);
    const runId = createRunFromTrip(db, trip.id, parentA.id, 'Run One');

    // Kid discovers a POI and selects a choice in the active run.
    const runPoiId = db.prepare('SELECT id FROM run_pois WHERE def_id = ?').get(poi.id).id;
    const discovery = recordDiscovery(db, runId, kid.id, {
      run_poi_id: runPoiId,
      client_mutation_id: 'cm-kid-discovery',
      note: 'spotted it',
    });
    assert.ok(discovery.id);

    const runStopId = db.prepare('SELECT id FROM run_stops WHERE run_id = ?').get(runId).id;
    const groupId = db.prepare(
      "INSERT INTO run_choice_groups (run_id, stop_id, name, is_active) VALUES (?, ?, 'Snack', 1)"
    ).run(runId, runStopId).lastInsertRowid;
    const stateId = db.prepare(
      "INSERT INTO run_choice_states (run_id, group_id, user_id, status) VALUES (?, ?, ?, 'selected')"
    ).run(runId, groupId, kid.id).lastInsertRowid;

    const res = await request(app).delete(`/api/users/${kid.id}`).set(auth(parentAToken));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { success: true });

    assert.equal(db.prepare('SELECT id FROM users WHERE id = ?').get(kid.id), undefined);
    assert.equal(
      db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(kid.id).n,
      0,
      'sessions cascaded away'
    );

    const meKid = await request(app).get('/api/auth/me').set(auth(kidToken));
    assert.equal(meKid.status, 401, 'deleted user session is invalid');

    const discoveryRow = db.prepare('SELECT * FROM run_discoveries WHERE id = ?').get(discovery.id);
    assert.ok(discoveryRow, 'discovery row kept');
    assert.equal(discoveryRow.user_id, null, 'discovery attribution nulled');
    assert.equal(discoveryRow.note, 'spotted it');
    assert.equal(db.prepare('SELECT status FROM run_pois WHERE id = ?').get(runPoiId).status, 'discovered');

    const stateRow = db.prepare('SELECT * FROM run_choice_states WHERE id = ?').get(stateId);
    assert.ok(stateRow, 'choice state row kept');
    assert.equal(stateRow.user_id, null, 'choice attribution nulled');
    assert.equal(stateRow.status, 'selected');
  });
});

describe('DELETE /api/users/:id — parent with owned data', () => {
  it('transfers trips, images, and runs to the acting parent', async () => {
    const { parentA, parentB, parentAToken, parentBToken } = seedFamily();
    const { trip, stop } = seedTripTree(parentB);
    const imageId = db.prepare(
      `INSERT INTO images (owner, stop_id, file, content_type, width, height, created_at)
       VALUES (?, ?, 'photo.jpg', 'image/jpeg', 800, 600, '2026-01-01T00:00:00.000Z')`
    ).run(parentB.id, stop.id).lastInsertRowid;
    const runId = createRunFromTrip(db, trip.id, parentB.id, 'Parent B Run');

    const res = await request(app).delete(`/api/users/${parentB.id}`).set(auth(parentAToken));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { success: true });

    assert.equal(db.prepare('SELECT id FROM users WHERE id = ?').get(parentB.id), undefined);

    assert.equal(
      db.prepare('SELECT owner FROM trips WHERE id = ?').get(trip.id).owner,
      parentA.id,
      'trip ownership transferred'
    );
    assert.equal(
      db.prepare('SELECT owner FROM images WHERE id = ?').get(imageId).owner,
      parentA.id,
      'image ownership transferred'
    );
    assert.equal(
      db.prepare('SELECT user_id FROM trip_runs WHERE id = ?').get(runId).user_id,
      parentA.id,
      'run ownership transferred'
    );

    const meParentB = await request(app).get('/api/auth/me').set(auth(parentBToken));
    assert.equal(meParentB.status, 401, 'deleted parent session is invalid');

    // The acting parent owns the transferred trip and can edit it.
    const patch = await request(app)
      .patch(`/api/trips/${trip.id}`)
      .set(auth(parentAToken))
      .send({ name: 'Renamed By Parent A', description: '', sort_order: 0 });
    assert.equal(patch.status, 200, 'acting parent can edit the transferred trip');
  });
});
