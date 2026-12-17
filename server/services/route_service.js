// server/services/route_service.js
// Route service — computes driving routes via the Google Routes API
// (server-side only: the key and Google URLs never reach the client) and
// caches results in `route_cache` keyed by quantized origin/stop coordinates.

import crypto from 'node:crypto';

import { ApiError } from '../app.js';
import { getRunById } from '../repositories/run_repository.js';
import config from '../config.js';

const ROUTES_FIELD_MASK =
  'routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration';

/**
 * Decode a Google encoded polyline string into an array of [lng, lat] points.
 *
 * @param {string} encoded
 * @returns {Array<[number, number]>}
 * @throws {ApiError} if the string is not a valid polyline
 */
export function decodePolyline(encoded) {
  if (typeof encoded !== 'string' || encoded.length === 0) {
    throw ApiError.badRequest('encodedPolyline', 'not a valid encoded polyline');
  }

  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let value = 0;
    let shift = 0;
    let component;

    // First component encodes the latitude delta.
    do {
      component = encoded.charCodeAt(index++) - 63;
      value += (component & 0x1f) << shift;
      shift += 5;
    } while (component >= 0x20);
    lat += value & 1 ? (value + 1) / -2 : value / 2;

    // Second component encodes the longitude delta.
    value = 0;
    shift = 0;
    do {
      component = encoded.charCodeAt(index++) - 63;
      value += (component & 0x1f) << shift;
      shift += 5;
    } while (component >= 0x20);
    lng += value & 1 ? (value + 1) / -2 : value / 2;

    points.push([lng / 1e5, lat / 1e5]);
  }

  return points;
}

/** Parse Google's duration format, e.g. "123s" -> 123. */
function parseDurationSeconds(value) {
  const match = /^(\d+(?:\.\d+)?)s$/.exec(String(value ?? ''));
  if (!match) throw new Error(`invalid duration: ${String(value)}`);
  return Number(match[1]);
}

/** Quantize a coordinate to 4 decimals (≈11 m) for a stable cache key. */
function q(value) {
  return Number(Number(value).toFixed(4));
}

function buildCacheKey(runId, legId, segmentId, origin, stops) {
  const parts = [String(runId), String(legId), String(segmentId)];
  for (const [lat, lng] of [[origin.lat, origin.lng], ...stops]) {
    parts.push(`${q(lat)},${q(lng)}`);
  }
  const digest = crypto
    .createHash('sha256')
    .update(parts.join('|'))
    .digest('hex')
    .slice(0, 32);
  return `route:${runId}:${legId}:${segmentId}:${digest}`;
}

/**
 * Factory for the route service.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {{ apiKey?: string, fetchFn?: typeof fetch }} [options]
 */
export function createRouteService(
  db,
  { apiKey = config.googleRoutesApiKey, fetchFn = fetch } = {},
) {
  return { computeRoute };

  /**
   * Compute the driving route for a leg segment: current location (origin)
   * to the remaining planned/active stops in journey order.
   *
   * When `remainingStops` is given (non-empty array of `{ lat, lng }` in
   * journey order across all legs), those stops are used; otherwise the
   * stops are loaded from the DB for the single leg `legId` (planned and
   * active stops only).
   *
   * Serves `route_cache` when the quantized origin + stop coordinates are
   * already cached; otherwise calls the Google Routes API (DRIVE,
   * TRAFFIC_UNAWARE) and stores the result before returning it.
   *
   * Any authenticated family member may request a route for a run;
   * `callerId` is kept in the signature but is not an ownership check.
   *
   * @param {number}   runId
   * @param {number}   legId
   * @param {number}   segmentId
   * @param {string}   callerId
   * @param {{ lat: number, lng: number }} origin
   * @param {Array<{ lat: number, lng: number }>} [remainingStops] Optional planned/active stops across all legs, in journey order
   * @returns {Promise<{ geom: string, dist_m: number, dur_s: number, points: Array<[number, number]>, cached: boolean }>}
   * @throws {ApiError} 404 unknown run, 400 bad coordinates, 503 no API key, 502 provider failure
   */
  async function computeRoute(runId, legId, segmentId, callerId, origin, remainingStops) {
    const run = getRunById(db, runId);

    if (!Number.isFinite(origin?.lat) || !Number.isFinite(origin?.lng)) {
      throw ApiError.badRequest('origin', 'origin.lat/origin.lng must be numbers');
    }

    const stops =
      Array.isArray(remainingStops) && remainingStops.length > 0
        ? remainingStops.map((s) => [s.lat, s.lng])
        : db
            .prepare(
              'SELECT s.name, s.lat, s.lng FROM run_stops s ' +
                'JOIN run_legs l ON l.id = s.leg_id ' +
                "WHERE l.run_id = ? AND l.id = ? AND s.status IN ('planned', 'active') " +
                'ORDER BY s.sort_order, s.id',
            )
            .all(runId, legId)
            .map((s) => [s.lat, s.lng]);

    if (stops.length === 0) {
      throw ApiError.badRequest('stops', 'leg has no stops to route to');
    }

    const cacheKey = buildCacheKey(runId, legId, segmentId, origin, stops);

    // 1) Cache hit — return the stored route without touching Google.
    const cached = db
      .prepare('SELECT geom, dist_m, dur_s FROM route_cache WHERE cache_key = ?')
      .get(cacheKey);
    if (cached) {
      return {
        geom: cached.geom,
        dist_m: cached.dist_m,
        dur_s: cached.dur_s,
        points: decodePolyline(cached.geom),
        cached: true,
      };
    }

    // 2) Cache miss — require a key before paying for an API call.
    if (!apiKey) throw new ApiError(503, 'routing_unavailable');

    // 3) Google Routes API (server-side only).
    let response;
    try {
      response = await fetchFn(
        `https://routes.googleapis.com/directions/v2:computeRoutes?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-FieldMask': ROUTES_FIELD_MASK,
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
            destination: {
              location: {
                latLng: { latitude: stops[stops.length - 1][0], longitude: stops[stops.length - 1][1] },
              },
            },
            intermediates: stops.slice(0, -1).map(([lat, lng]) => ({
              location: { latLng: { latitude: lat, longitude: lng } },
            })),
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_UNAWARE',
          }),
        },
      );
    } catch {
      throw new ApiError(502, 'routing_provider_error');
    }

    if (!response.ok) throw new ApiError(502, 'routing_provider_error');

    let data;
    try {
      data = await response.json();
    } catch {
      throw new ApiError(502, 'routing_provider_error');
    }

    const route = data?.routes?.[0];
    const geom = route?.polyline?.encodedPolyline;
    const distMeters = route?.distanceMeters;
    if (!Array.isArray(data?.routes) || data.routes.length === 0 || typeof geom !== 'string' || !Number.isFinite(distMeters)) {
      throw new ApiError(502, 'routing_provider_error');
    }

    const dist_m = Math.round(distMeters);
    const dur_s = parseDurationSeconds(route.duration);
    const points = decodePolyline(geom);

    db.prepare(
      'INSERT INTO route_cache (cache_key, geom, dist_m, dur_s, created_at) VALUES (?, ?, ?, ?, ?) ' +
        'ON CONFLICT(cache_key) DO UPDATE SET geom = excluded.geom, dist_m = excluded.dist_m, dur_s = excluded.dur_s',
    ).run(cacheKey, geom, dist_m, dur_s, new Date().toISOString());

    return { geom, dist_m, dur_s, points, cached: false };
  }
}

export default createRouteService;

