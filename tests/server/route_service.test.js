/**
 * route_service.test.js
 *
 * node:test + node:assert/strict tests for the route_service module
 * (createRouteService.computeRoute / decodePolyline). Each test opens a
 * fresh :memory: DB, applies migrations, and injects a mock fetchFn so no
 * real Google Routes API calls are made.
 *
 * Run:  npm test  (or  node --test tests/server/route_service.test.js)
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import openDb from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { ApiError } from '../../server/app.js';
import { createRouteService, decodePolyline } from '../../server/services/route_service.js';

let db;

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
});

afterEach(() => {
  db.close();
});

// --- Fixtures ----------------------------------------------------------------

const ORIGIN = { lat: 40.7128, lng: -74.006 };
const STOP_A = { lat: 41.8781, lng: -87.6298 };
const STOP_B = { lat: 34.0522, lng: -118.2437 };
// Encoded polyline for [40.7128,-74.006] -> [34.0522,-118.2437].
const POLYLINE = '_vnwFnhubMv{sg@rd_mG';

function seedRun({ extraStops = [] } = {}) {
  const ts = '2026-01-01T00:00:00.000Z';
  const uid = Number(
    db.prepare(
      "INSERT INTO users (username, display_name, role, created_at) VALUES (?, 'Tester', 'parent', ?)"
    ).run(`user_${Math.random().toString(36).slice(2)}`, ts).lastInsertRowid
  );
  const tripId = Number(
    db.prepare(
      'INSERT INTO trips (owner, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(uid, 'Test Trip', 'desc', ts, ts).lastInsertRowid
  );
  const runId = Number(
    db.prepare(
      "INSERT INTO trip_runs (trip_id, user_id, status, title, started_at, progress, route_ver) VALUES (?, ?, 'active', 'Test Run', ?, 0, 0)"
    ).run(tripId, uid, ts).lastInsertRowid
  );
  const legId = Number(
    db.prepare(
      'INSERT INTO run_legs (run_id, name, sort_order) VALUES (?, ?, 0)'
    ).run(runId, 'Leg One').lastInsertRowid
  );
  const stops = [STOP_A, ...extraStops];
  const insertStop = db.prepare(
    "INSERT INTO run_stops (description, run_id, leg_id, name, lat, lng, sort_order, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'planned')"
  );
  stops.forEach(({ lat, lng }, i) => insertStop.run('stop', runId, legId, `Stop ${i + 1}`, lat, lng, i));
  return { runId, legId, userId: uid };
}

function okRoutesResponse() {
  return {
    ok: true,
    json: async () => ({
      routes: [
        {
          polyline: { encodedPolyline: POLYLINE },
          distanceMeters: 3910123.4,
          duration: '56100s',
        },
      ],
    }),
  };
}

function expectApiError(status, extra = {}) {
  return (err) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, status);
    for (const [key, value] of Object.entries(extra)) assert.equal(err[key], value);
    return true;
  };
}

// --- decodePolyline ------------------------------------------------------------

describe('decodePolyline', () => {
  it('decodes an encoded polyline into [lng, lat] points', () => {
    assert.deepEqual(decodePolyline(POLYLINE), [
      [-74.006, 40.7128],
      [-118.2437, 34.0522],
    ]);
  });

  it('throws ApiError 400 for non-string or empty input', () => {
    for (const bad of ['', 42, null, undefined]) {
      assert.throws(() => decodePolyline(bad), expectApiError(400));
    }
  });
});

// --- computeRoute ---------------------------------------------------------------

describe('computeRoute', () => {
  it('sends TRAFFIC_UNAWARE, DRIVE and a strict X-Goog-FieldMask, and decodes the route', async () => {
    const { runId, legId, userId } = seedRun({ extraStops: [STOP_B] });
    const calls = [];
    const fetchFn = async (url, options) => {
      calls.push({ url, options });
      return okRoutesResponse();
    };
    const { computeRoute } = createRouteService(db, { apiKey: 'test-key-123', fetchFn });

    const result = await computeRoute(runId, legId, 7, String(userId), ORIGIN);

    assert.equal(result.cached, false);
    assert.equal(result.geom, POLYLINE);
    assert.equal(result.dist_m, 3910123);
    assert.equal(result.dur_s, 56100);
    assert.deepEqual(result.points, [
      [-74.006, 40.7128],
      [-118.2437, 34.0522],
    ]);

    // Exactly one call, server-side URL with the key in the query string.
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://routes.googleapis.com/directions/v2:computeRoutes?key=test-key-123');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.headers['X-Goog-FieldMask'],
      'routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration');

    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.routingPreference, 'TRAFFIC_UNAWARE');
    assert.equal(body.travelMode, 'DRIVE');
    assert.deepEqual(body.origin.location.latLng, { latitude: 40.7128, longitude: -74.006 });
    assert.deepEqual(body.destination.location.latLng, { latitude: STOP_B.lat, longitude: STOP_B.lng });
    assert.deepEqual(body.intermediates, [
      { location: { latLng: { latitude: STOP_A.lat, longitude: STOP_A.lng } } },
    ]);

    // The result was stored in route_cache.
    const cached = db.prepare('SELECT * FROM route_cache').all();
    assert.equal(cached.length, 1);
    assert.match(cached[0].cache_key, /^route:\d+:\d+:7:[0-9a-f]{32}$/);
    assert.equal(cached[0].geom, POLYLINE);
    assert.equal(cached[0].dist_m, 3910123);
    assert.equal(cached[0].dur_s, 56100);
  });

  it('serves a cache hit without calling fetchFn a second time', async () => {
    const { runId, legId, userId } = seedRun();
    let calls = 0;
    const fetchFn = async () => {
      calls += 1;
      return okRoutesResponse();
    };
    const { computeRoute } = createRouteService(db, { apiKey: 'test-key-123', fetchFn });
    const origin = { ...ORIGIN };

    const first = await computeRoute(runId, legId, 7, String(userId), origin);
    assert.equal(calls, 1);
    assert.equal(first.cached, false);

    const second = await computeRoute(runId, legId, 7, String(userId), origin);
    assert.equal(calls, 1, 'second call must be served from route_cache');
    assert.equal(second.cached, true);
    assert.equal(second.geom, first.geom);
    assert.equal(second.dist_m, first.dist_m);
    assert.equal(second.dur_s, first.dur_s);
    assert.deepEqual(second.points, first.points);

    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM route_cache').get().n, 1);
  });

  it('throws ApiError 503 routing_unavailable when no API key is configured, without calling fetchFn', async () => {
    const { runId, legId, userId } = seedRun();
    let called = false;
    const fetchFn = async () => {
      called = true;
      return okRoutesResponse();
    };
    const { computeRoute } = createRouteService(db, { apiKey: '', fetchFn });

    await assert.rejects(
      computeRoute(runId, legId, 7, String(userId), ORIGIN),
      expectApiError(503, { error: 'routing_unavailable' })
    );
    assert.equal(called, false);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM route_cache').get().n, 0);
  });

  it('maps an HTTP error response to ApiError 502 routing_provider_error', async () => {
    const { runId, legId, userId } = seedRun();
    const fetchFn = async () => ({ ok: false, status: 429, json: async () => ({}) });
    const { computeRoute } = createRouteService(db, { apiKey: 'test-key-123', fetchFn });

    await assert.rejects(
      computeRoute(runId, legId, 7, String(userId), ORIGIN),
      expectApiError(502, { error: 'routing_provider_error' })
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM route_cache').get().n, 0);
  });

  it('maps a fetch network error to ApiError 502 routing_provider_error', async () => {
    const { runId, legId, userId } = seedRun();
    const fetchFn = async () => {
      throw new Error('ECONNREFUSED');
    };
    const { computeRoute } = createRouteService(db, { apiKey: 'test-key-123', fetchFn });

    await assert.rejects(
      computeRoute(runId, legId, 7, String(userId), ORIGIN),
      expectApiError(502, { error: 'routing_provider_error' })
    );
  });

  it('maps a malformed upstream payload (missing fields / no routes) to an ApiError', async () => {
    const badBodies = [
      { routes: [] },
      { routes: [{ distanceMeters: 100, duration: '100s' }] },  // missing polyline
    ];
    for (const body of badBodies) {
      const { runId, legId, userId } = seedRun(); // fresh run per body so no stale cache
      const fetchFn = async () => ({ ok: true, json: async () => body });
      const { computeRoute } = createRouteService(db, { apiKey: 'test-key-123', fetchFn });
      await assert.rejects(
        computeRoute(runId, legId, 7, String(userId), ORIGIN),
        (err) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 502);
          assert.equal(err.error, 'routing_provider_error');
          return true;
        }
      );
    }
  });

  it('allows any family member and enforces coordinate validation', async () => {
    const { runId, legId, userId } = seedRun();
    const fetchFn = async () => okRoutesResponse();
    const { computeRoute } = createRouteService(db, { apiKey: 'test-key-123', fetchFn });

    // Any authenticated family member may request a route for the run.
    await assert.doesNotReject(
      computeRoute(runId, legId, 7, '999999', ORIGIN),
      (err) => err instanceof ApiError
    );

    await assert.rejects(
      computeRoute(runId, legId, 7, String(userId), { lat: 'nope', lng: -74 }),
      expectApiError(400, { field: 'origin' })
    );

    // Unknown run -> 404.
    await assert.rejects(
      computeRoute(999999, legId, 7, String(userId), ORIGIN),
      expectApiError(404)
    );

    // No stops in the run -> 400.
    const empty = seedRun({ extraStops: [] }); db.prepare('DELETE FROM run_stops').run();
    await assert.rejects(
      computeRoute(empty.runId, empty.legId, 7, String(empty.userId), { lat: 40.0, lng: -74.0 }, ),
      expectApiError(400, { field: 'stops' })
    );
  });

  it('uses the 6th argument (remainingStops) instead of querying the DB', async () => {
    // Seed only STOP_A so the DB fallback could never produce STOP_B.
    const { runId, legId, userId } = seedRun({ extraStops: [] });
    const calls = [];
    const fetchFn = async (url, options) => {
      calls.push({ url, options });
      return okRoutesResponse();
    };
    const { computeRoute } = createRouteService(db, { apiKey: 'test-key-123', fetchFn });

    await computeRoute(runId, legId, 7, String(userId), ORIGIN, [
      { lat: STOP_A.lat, lng: STOP_A.lng },
      { lat: STOP_B.lat, lng: STOP_B.lng },
    ]);

    assert.equal(calls.length, 1);
    const body = JSON.parse(calls[0].options.body);
    assert.deepEqual(body.destination.location.latLng, { latitude: STOP_B.lat, longitude: STOP_B.lng });
    assert.deepEqual(body.intermediates, [
      { location: { latLng: { latitude: STOP_A.lat, longitude: STOP_A.lng } } },
    ]);
  });

  it('DB fallback excludes skipped stops', async () => {
    const { runId, legId, userId } = seedRun({ extraStops: [STOP_B] });
    db.prepare('UPDATE run_stops SET status = ? WHERE lat = ? AND lng = ?').run('skipped', STOP_B.lat, STOP_B.lng);
    const calls = [];
    const fetchFn = async (url, options) => {
      calls.push({ url, options });
      return okRoutesResponse();
    };
    const { computeRoute } = createRouteService(db, { apiKey: 'test-key-123', fetchFn });

    await computeRoute(runId, legId, 7, String(userId), ORIGIN);

    assert.equal(calls.length, 1);
    const body = JSON.parse(calls[0].options.body);
    assert.deepEqual(body.destination.location.latLng, { latitude: STOP_A.lat, longitude: STOP_A.lng });
    assert.deepEqual(body.intermediates, []);
  });
});
