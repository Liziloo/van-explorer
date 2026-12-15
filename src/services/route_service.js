/**
 * route_service.js — client route fetching via the server endpoint.
 *
 * All routing happens server-side; this module only posts the current
 * position to /api/runs/:id/route and keeps the last successful route
 * in memory as a fallback for server/network failures.
 */
import { apiPost } from './api_client.js';

/** Last successful route payload, returned when a refresh fails. */
let lastSuccessfulRoute = null;

/**
 * Fetch (or refresh) the route for a run from the server.
 *
 * @param {number|string} runId
 * @param {{lat?: number, lng?: number, latitude?: number, longitude?: number}} origin Current position.
 * @param {{force?: boolean}} [options] force=true asks the server to recompute (parent only, enforced server-side).
 * @returns {Promise<object>} Server route payload (route_geom, route_dist_m, route_dur_s, route_ver, frozen).
 */
export async function fetchRunRoute(runId, origin, { force = false } = {}) {
  const lat = origin?.lat ?? origin?.latitude;
  const lng = origin?.lng ?? origin?.longitude;
  try {
    const route = await apiPost(`/api/runs/${runId}/route`, {
      lat,
      lng,
      force: Boolean(force),
    });
    if (route) {
      lastSuccessfulRoute = route;
    }
    return route ?? lastSuccessfulRoute;
  } catch (err) {
    // Server (non-2xx) or network failure: serve the last good route if any.
    if (lastSuccessfulRoute) {
      return lastSuccessfulRoute;
    }
    throw err;
  }
}

/**
 * Minimal fallback stub kept for existing callers.
 *
 * @returns {{distanceKm: number, durationSeconds: number, polyline: null}}
 */
export function getRouteMetadata() {
  return { distanceKm: 0, durationSeconds: 0, polyline: null };
}
