import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createApp } from '../../server/app.js';

/**
 * Each test file gets its own :memory: database.
 * We open one shared instance for all tests in this file and close it at the end.
 */
let db;

before(() => {
  db = openDb(':memory:');
});

after(() => {
  db.close();
});

describe('migrations', () => {
  it('apply cleanly on a fresh database', () => {
    const applied = migrate(db);
    assert.ok(applied.length >= 1, 'expected at least one migration to be applied');
  });

  it('are idempotent (second run applies nothing)', () => {
    const applied = migrate(db);
    assert.deepEqual(applied, [], 'second migrate() call should apply no migrations');
  });

  it('creates the expected core tables', () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name)
      .sort();

    for (const expected of ['users', 'sessions', 'trips', 'legs', 'stops', 'pois', 'images']) {
      assert.ok(tables.includes(expected), `expected table "${expected}" to exist`);
    }
  });
});

describe('foreign keys', () => {
  it('PRAGMA foreign_keys is ON', () => {
    const fk = db.pragma('foreign_keys', { simple: true });
    assert.equal(fk, 1, 'expected PRAGMA foreign_keys to be ON (1)');
  });

  it('enforces FK constraints on insert', () => {
    assert.throws(() => {
      db.prepare('INSERT INTO trips (owner, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(99999, 'orphan trip', 'test', '2025-01-01T00:00:00Z', '2025-01-01T00:00:00Z');
    }, /FOREIGN KEY constraint failed/);
  });

  it('restores PRAGMA foreign_keys after migrate() on a fresh database', () => {
    // Use a dedicated :memory: DB so the shared `db` is not disturbed.
    const fresh = openDb(':memory:');
    try {
      migrate(fresh);
      const fk = fresh.pragma('foreign_keys', { simple: true });
      assert.equal(fk, 1, 'expected PRAGMA foreign_keys to be restored to ON (1) after migrate()');
    } finally {
      fresh.close();
    }
  });
});

describe('images CHECK constraint', () => {
  it('rejects a row with more than one location FK', () => {
    // Create a valid user first.
    const { lastInsertRowid: userId } = db
      .prepare('INSERT INTO users (username, display_name, role, created_at) VALUES (?, ?, ?, ?)')
      .run('check_test_user', 'Check Test User', 'parent', '2025-01-01T00:00:00Z');

    // Create a trip → leg → stop and a poi for FK targets.
    const { lastInsertRowid: tripId } = db
      .prepare('INSERT INTO trips (owner, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, 'Trip', 'desc', '2025-01-01T00:00:00Z', '2025-01-01T00:00:00Z');

    const { lastInsertRowid: legId } = db
      .prepare('INSERT INTO legs (trip_id, name) VALUES (?, ?)')
      .run(tripId, 'Leg 1');

    const { lastInsertRowid: stopId } = db
      .prepare('INSERT INTO stops (leg_id, name, lat, lng, description) VALUES (?, ?, ?, ?, ?)')
      .run(legId, 'Stop A', 40.0, -73.0, 'A stop');

    const { lastInsertRowid: poiId } = db
      .prepare('INSERT INTO pois (trip_id, name, lat, lng, description, category, unlock_radius_m) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(tripId, 'POI A', 40.1, -73.1, 'A poi', 'food', 100);

    // Valid: single location FK (stop_id only).
    db.prepare(`
      INSERT INTO images (owner, stop_id, file, content_type, width, height, created_at)
      VALUES (?, ?, 'test.jpg', 'image/jpeg', 800, 600, '2025-01-01T00:00:00Z')
    `).run(userId, stopId);

    // Invalid: both stop_id AND poi_id set → CHECK violation.
    assert.throws(() => {
      db.prepare(`
        INSERT INTO images (owner, stop_id, poi_id, file, content_type, width, height, created_at)
        VALUES (?, ?, ?, 'test2.jpg', 'image/jpeg', 800, 600, '2025-01-01T00:00:00Z')
      `).run(userId, stopId, poiId);
    }, /CHECK constraint failed/);
  });

  it('rejects a row with no location FK (stop_id, poi_id and choice_id all NULL)', () => {
    const { lastInsertRowid: userId } = db
      .prepare('INSERT INTO users (username, display_name, role, created_at) VALUES (?, ?, ?, ?)')
      .run('check_test_user_null', 'Check Test User Null', 'parent', '2025-01-01T00:00:00Z');

    assert.throws(() => {
      db.prepare(`
        INSERT INTO images (owner, file, content_type, width, height, created_at)
        VALUES (?, 'no_target.jpg', 'image/jpeg', 800, 600, '2025-01-01T00:00:00Z')
      `).run(userId);
    }, /CHECK constraint failed/);
  });

  it('deletes the image row when its target stop is deleted', () => {
    const { lastInsertRowid: userId } = db
      .prepare('INSERT INTO users (username, display_name, role, created_at) VALUES (?, ?, ?, ?)')
      .run('cascade_test_user', 'Cascade Test User', 'parent', '2025-01-01T00:00:00Z');

    const { lastInsertRowid: tripId } = db
      .prepare('INSERT INTO trips (owner, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, 'Cascade Trip', 'desc', '2025-01-01T00:00:00Z', '2025-01-01T00:00:00Z');

    const { lastInsertRowid: legId } = db
      .prepare('INSERT INTO legs (trip_id, name) VALUES (?, ?)')
      .run(tripId, 'Cascade Leg');

    const { lastInsertRowid: stopId } = db
      .prepare('INSERT INTO stops (leg_id, name, lat, lng, description) VALUES (?, ?, ?, ?, ?)')
      .run(legId, 'Cascade Stop', 40.0, -73.0, 'A stop');

    const { lastInsertRowid: imageId } = db
      .prepare(`
        INSERT INTO images (owner, stop_id, file, content_type, width, height, created_at)
        VALUES (?, ?, 'cascade.jpg', 'image/jpeg', 800, 600, '2025-01-01T00:00:00Z')
      `).run(userId, stopId);

    db.prepare('DELETE FROM stops WHERE id = ?').run(stopId);

    const row = db.prepare('SELECT id FROM images WHERE id = ?').get(imageId);
    assert.equal(row, undefined, 'expected the image row to be deleted with its stop');
  });
});

describe('run_pois status CHECK constraint', () => {
  function seedUserTripRun(username) {
    const { lastInsertRowid: userId } = db
      .prepare('INSERT INTO users (username, display_name, role, created_at) VALUES (?, ?, ?, ?)')
      .run(username, 'Run Poi Test User', 'parent', '2025-01-01T00:00:00Z');

    const { lastInsertRowid: tripId } = db
      .prepare('INSERT INTO trips (owner, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, 'Run Poi Trip', 'desc', '2025-01-01T00:00:00Z', '2025-01-01T00:00:00Z');

    const { lastInsertRowid: runId } = db
      .prepare(
        "INSERT INTO trip_runs (trip_id, user_id, status, title, started_at, progress, route_ver) VALUES (?, ?, 'active', ?, ?, 0, 0)"
      )
      .run(tripId, userId, 'Run Poi Run', '2025-01-01T00:00:00Z');

    return { userId, tripId, runId };
  }

  it("rejects a run_pois row with status 'revealed'", () => {
    const { runId } = seedUserTripRun('run_poi_revealed_user');

    assert.throws(() => {
      db.prepare(
        "INSERT INTO run_pois (description, category, run_id, name, lat, lng, unlock_radius_m, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'revealed')"
      ).run('A hidden POI', 'food', runId, 'POI A', 40.1, -73.1, 100);
    }, /CHECK constraint failed/);
  });

  it("accepts a run_pois row with status 'hidden'", () => {
    const { runId } = seedUserTripRun('run_poi_hidden_user');

    const info = db
      .prepare(
        "INSERT INTO run_pois (description, category, run_id, name, lat, lng, unlock_radius_m, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'hidden')"
      )
      .run('A hidden POI', 'food', runId, 'POI A', 40.1, -73.1, 100);

    const row = db.prepare('SELECT status FROM run_pois WHERE id = ?').get(info.lastInsertRowid);
    assert.equal(row.status, 'hidden');
  });
});

describe('GET /api/health', () => {
  it('returns 200 with db ok when the database is healthy', async () => {
    const app = createApp({ db });
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok', db: 'ok' });
  });

  it('returns 503 when no db instance is provided', async () => {
    const app = createApp({});
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { status: 'error', db: 'unavailable' });
  });
});