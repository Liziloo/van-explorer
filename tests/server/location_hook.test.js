/**
 * location_hook.test.js
 *
 * node:test + supertest tests for POST /api/hooks/owntracks/:token
 * (server/routes/location_hook_routes.js + gps_source_service). Each test
 * starts from a fresh :memory: DB with one active run so webhook state and
 * the rate limiter do not leak between cases.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createUser } from '../../server/services/auth_service.js';
import { createTrip, createLeg, createStop } from '../../server/repositories/trip_repository.js';
import { createRunFromTrip } from '../../server/repositories/run_repository.js';
import { getGpsSourceSettings } from '../../server/services/gps_source_service.js';

// Encode [lat, lng] points as a Google encoded polyline.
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
let app;
let runId;
let token;
let runStopId;
let runLegId;

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
  app = createApp({ db });

  const parent = createUser(db, {
    username: 'parent1', displayName: 'Parent One', role: 'parent', password: 'parentpw123',
  });
  const trip = createTrip(db, parent.id, { name: 'Hook Trip' });
  const leg = createLeg(db, trip.id, parent.id, { name: 'Leg A', sort_order: 0 });
  createStop(db, leg.id, parent.id, { name: 'Stop A', lat: 40.0, lng: -74.0 });
  createStop(db, leg.id, parent.id, { name: 'Stop B', lat: 34.0522, lng: -118.2437 });

  // Geometry with 3 points: (40,-74) -> (37,-96) -> (34.0522,-118.2437).
  const geom = encodePolyline([[40.0, -74.0], [37.0, -96.0], [34.0522, -118.2437]]);
  runId = createRunFromTrip(db, trip.id, parent.id, 'Hook Run');
  db.prepare('UPDATE trip_runs SET route_geom = ? WHERE id = ?').run(geom, runId);
  runLegId = db.prepare('SELECT id FROM run_legs WHERE run_id = ?').get(runId).id;
  runStopId = db.prepare('SELECT id FROM run_stops WHERE run_id = ? ORDER BY id DESC LIMIT 1').get(runId).id;

  token = getGpsSourceSettings(db).token;
});

afterEach(() => {
  db.close();
});

const hookUrl = (t = token) => `/api/hooks/owntracks/${t}`;

function locationPayload(overrides = {}) {
  return {
    _type: 'location',
    lat: 40.5,
    lon: -74.5,
    tst: Math.floor(Date.now() / 1000),
    acc: 20,
    ...overrides,
  };
}

function storedRun() {
  return db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
}

describe('OwnTracks location webhook', () => {
  it('rejects a missing/invalid token with 401 and changes nothing', async () => {
    const before = storedRun();

    const missing = await request(app).post('/api/hooks/owntracks/');
    assert.equal(missing.status, 404);

    const bad = await request(app).post(hookUrl('not-the-token')).send(locationPayload());
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error, 'unauthorized');

    assert.deepEqual(storedRun(), before);
  });

  it('applies a valid location payload and responds 200 []', async () => {
    const tst = 1_800_000_000;
    const res = await request(app)
      .post(hookUrl())
      .send(locationPayload({ lat: 40.5, lon: -74.5, tst }));

    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, []);

    const run = storedRun();
    assert.equal(run.last_lat, 40.5);
    assert.equal(run.last_lng, -74.5);
    assert.equal(run.last_gps_at, new Date(tst * 1000).toISOString());
    // Nearest route point is the first (40,-74): progress 0, first leg/stop.
    assert.equal(run.progress, 0);
    assert.equal(run.cur_leg_id, runLegId);
    assert.equal(run.cur_stop_id, runStopId);
  });

  it('derives progress/leg/stop from route geometry at the end of the route', async () => {
    const res = await request(app)
      .post(hookUrl())
      .send(locationPayload({ lat: 34.0522, lon: -118.2437, tst: 1_800_000_060 }));
    assert.equal(res.status, 200, res.text);

    const run = storedRun();
    assert.equal(run.progress, 1);
    assert.equal(run.cur_leg_id, runLegId);
    assert.equal(run.cur_stop_id, runStopId);
  });

  it('ignores non-location _type messages', async () => {
    const before = storedRun();
    const res = await request(app).post(hookUrl()).send({ _type: 'cmd', tid: 'abc' });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, []);
    assert.deepEqual(storedRun(), before);
  });

  it('ignores invalid coordinates, missing tst, and bad accuracy', async () => {
    const before = storedRun();

    const cases = [
      locationPayload({ lat: 200, lon: 0 }),
      locationPayload({ lat: 0, lon: 500 }),
      locationPayload({ lat: 'abc' }),
      locationPayload({ tst: undefined }),
      locationPayload({ acc: 20000 }),
      locationPayload({ acc: -1 }),
    ];
    for (const body of cases) {
      const res = await request(app).post(hookUrl()).send(body);
      assert.equal(res.status, 200, `payload ${JSON.stringify(body)}: ${res.text}`);
      assert.deepEqual(res.body, []);
    }
    assert.deepEqual(storedRun(), before);
  });

  it('ignores a stale tst and never rolls the position back', async () => {
    const newer = '2026-06-01T12:00:00.000Z';
    const newerLat = 40.75;
    await request(app)
      .post(hookUrl())
      .send(locationPayload({ lat: newerLat, lon: -74.75, tst: Date.parse(newer) / 1000 }));

    const olderTst = (Date.parse(newer) - 600_000) / 1000;
    const res = await request(app)
      .post(hookUrl())
      .send(locationPayload({ lat: 39.0, lon: -73.0, tst: olderTst }));
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, []);

    const run = storedRun();
    assert.equal(run.last_lat, newerLat, 'older fix did not overwrite newer position');
    assert.equal(run.last_gps_at, newer);
  });

  it('returns 200 [] when there is no active/paused run', async () => {
    db.prepare("UPDATE trip_runs SET status = 'ended' WHERE id = ?").run(runId);
    const res = await request(app).post(hookUrl()).send(locationPayload());
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, []);
  });

  it('returns 400 for a malformed JSON body', async () => {
    const res = await request(app)
      .post(hookUrl())
      .set('Content-Type', 'application/json')
      .send('{"lat":');
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'invalid');
    assert.equal(res.body.field, 'body');
  });

  it('rate limits an IP+token burst with 429', async () => {
    const burstToken = 'rate-limit-test-token';
    let saw429 = false;
    for (let i = 0; i < 31; i++) {
      const res = await request(app).post(hookUrl(burstToken)).send(locationPayload());
      if (res.status === 429) {
        assert.equal(res.body.error, 'rate_limited');
        saw429 = true;
        break;
      }
      assert.equal(res.status, 401, res.text);
    }
    assert.equal(saw429, true, 'expected a 429 after exceeding the burst limit');
  });
});
