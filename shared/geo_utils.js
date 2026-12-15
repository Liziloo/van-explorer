// shared/geo_utils.js — pure, isomorphic geo helpers (browser + Node).
// No imports, globals, or I/O. Degrees in, metres out.

const EARTH_RADIUS_METERS = 6371000, DEG_TO_RAD = Math.PI / 180;
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);

function toPoint(point) {
  if (Array.isArray(point)) {
    const [lat, lng] = point;
    return isFiniteNumber(lat) && isFiniteNumber(lng) ? { lat, lng } : null;
  }
  if (point && typeof point === 'object') {
    const lat = point.lat ?? point.latitude;
    const lng = point.lng ?? point.longitude;
    return isFiniteNumber(lat) && isFiniteNumber(lng) ? { lat, lng } : null;
  }
  return null;
}

/** Great-circle distance in metres (NaN if any input is not finite). */
export function haversineMeters(lat1, lng1, lat2, lng2) {
  if (![lat1, lng1, lat2, lng2].every(isFiniteNumber)) return NaN;
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const a = sinLat * sinLat +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Shortest distance from a point to segment a→b, in metres.
 *  Projects onto a local equirectangular plane, clamped to the segment. */
export function pointToSegmentMeters(lat, lng, aLat, aLng, bLat, bLng) {
  if (![lat, lng, aLat, aLng, bLat, bLng].every(isFiniteNumber)) return NaN;
  const kx = EARTH_RADIUS_METERS * DEG_TO_RAD * Math.cos(lat * DEG_TO_RAD);
  const ky = EARTH_RADIUS_METERS * DEG_TO_RAD;
  const bx = (bLng - aLng) * kx;
  const by = (bLat - aLat) * ky;
  const px = (lng - aLng) * kx;
  const py = (lat - aLat) * ky;
  const lengthSq = bx * bx + by * by;
  if (lengthSq === 0) return Math.hypot(px, py);
  const t = Math.min(1, Math.max(0, (px * bx + py * by) / lengthSq));
  return Math.hypot(px - t * bx, py - t * by);
}

/** Closest distance to a polyline of {lat,lng} | {latitude,longitude} | [lat,lng].
 *  closestIndex is the start index of the closest segment (0 for one point,
 *  or -1 when there are no valid points). */
export function distanceToPolylineMeters(lat, lng, points) {
  const none = { distanceMeters: Infinity, closestIndex: -1 };
  if (!isFiniteNumber(lat) || !isFiniteNumber(lng) || !Array.isArray(points)) return none;
  const pts = points.map(toPoint).filter(Boolean);
  if (pts.length === 0) return none;
  if (pts.length === 1) return { distanceMeters: haversineMeters(lat, lng, pts[0].lat, pts[0].lng), closestIndex: 0 };
  let best = Infinity, closestIndex = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const d = pointToSegmentMeters(lat, lng, a.lat, a.lng, b.lat, b.lng);
    if (d < best) { best = d; closestIndex = i; }
  }
  return { distanceMeters: best, closestIndex };
}
