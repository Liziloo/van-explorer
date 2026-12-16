import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

process.env.NODE_ENV = 'test';
process.env.AUTH_MODE = 'local';

const { migrate } = await import('../../server/db/migrate.js');
const { createUser } = await import('../../server/repositories/user_repository.js');
const { ApiError } = await import('../../server/app.js');
const { createTrip, createLeg, createPoi, updatePoi } = await import('../../server/repositories/trip_repository.js');

let db;
let ownerId;
let tripId;
let legId;
let otherTripId;
let otherLegId;
let poiId;

before(() => {
  db = new Database(':memory:');
  migrate(db);
  ownerId = createUser(db, { username: 'parent', displayName: 'Parent', role: 'parent' }).id;

  tripId = createTrip(db, ownerId, { name: 'Trip A', description: '' }).id;
  legId = createLeg(db, tripId, ownerId, { name: 'Leg A', sort_order: 0 }).id;

  otherTripId = createTrip(db, ownerId, { name: 'Trip B', description: '' }).id;
  otherLegId = createLeg(db, otherTripId, ownerId, { name: 'Leg B', sort_order: 0 }).id;

  poiId = createPoi(db, tripId, ownerId, { name: 'Poi A', lat: 40.0, lng: -73.0, description: '' }).id;
});

after(() => {
  db?.close();
});

test('updatePoi accepts a leg_id that belongs to the POI trip and persists it', () => {
  const updated = updatePoi(db, poiId, ownerId, { leg_id: legId });
  assert.equal(updated.leg_id, legId);
  const persisted = db.prepare('SELECT leg_id FROM pois WHERE id = ?').get(poiId);
  assert.equal(persisted.leg_id, legId);
});

test('updatePoi rejects a leg_id that belongs to a different trip with ApiError 400 leg_id', () => {
  assert.throws(
    () => updatePoi(db, poiId, ownerId, { leg_id: otherLegId }),
    (err) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 400);
      assert.equal(err.field, 'leg_id');
      return true;
    }
  );
  const persisted = db.prepare('SELECT leg_id FROM pois WHERE id = ?').get(poiId);
  assert.equal(persisted.leg_id, legId);
});

test('updatePoi accepts leg_id: null and clears the leg', () => {
  const updated = updatePoi(db, poiId, ownerId, { leg_id: null });
  assert.equal(updated.leg_id, null);
  const persisted = db.prepare('SELECT leg_id FROM pois WHERE id = ?').get(poiId);
  assert.equal(persisted.leg_id, null);
});
