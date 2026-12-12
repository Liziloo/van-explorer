/**
 * getRouteMetadata — returns distance, duration, and (eventually) a polyline
 * for a leg between `origin` and `destination`.
 *
 * Phase 7 will connect this to the server-side route endpoint
 * (`GET /api/runs/:id/route`). Until then it returns a stable mock fallback so
 * the app boots cleanly under static serving without needing a server or a
 * Google API key in the client bundle.
 *
 * @param {{ latitude: number, longitude: number }} origin
 * @param {{ latitude: number, longitude: number }} destination
 * @returns {Promise<{ distanceKm: number, durationSeconds: number, polyline: string|null }>}
 */
export async function getRouteMetadata(origin, destination) {
  // Mock fallback: distance in km, duration in seconds, no polyline yet.
  // (Phase 7 replaces this with a real call to /api/runs/:id/route.)
  return {
    distanceKm: 15.5,
    durationSeconds: 2700,
    polyline: null,
  };
}
