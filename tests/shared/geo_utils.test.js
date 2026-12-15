import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversineMeters, distanceToPolylineMeters } from '../../shared/geo_utils.js';

// EARTH_RADIUS_METERS = 6371000, degrees in, metres out.
const R = 6371000;
const ONE_DEG_METERS = (R * Math.PI) / 180; // 111194.92664455873

function approx(actual, expected, tolerance = 1, message) {
  assert.ok(Number.isFinite(actual), message ?? `expected finite, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance,
    message ?? `expected ${actual} within ${tolerance} of ${expected}`);
}

const NO_DISTANCE = { distanceMeters: Infinity, closestIndex: -1 };

test('haversineMeters: identical points are 0 m', () => {
  assert.strictEqual(haversineMeters(0, 0, 0, 0), 0);
  assert.strictEqual(haversineMeters(49.2827, -123.1207, 49.2827, -123.1207), 0);
  assert.strictEqual(haversineMeters(-33.8688, 151.2093, -33.8688, 151.2093), 0);
});

test('haversineMeters: one degree of latitude', () => {
  approx(haversineMeters(0, 0, 1, 0), ONE_DEG_METERS);
  approx(haversineMeters(10, 20, 11, 20), ONE_DEG_METERS);
  approx(haversineMeters(0, 0, 0.001, 0), ONE_DEG_METERS / 1000, 0.01);
});

test('haversineMeters: one degree of longitude at equator', () => {
  approx(haversineMeters(0, 0, 0, 1), ONE_DEG_METERS);
  approx(haversineMeters(0, 100, 0, 99), ONE_DEG_METERS);
});

test('haversineMeters: longitude degrees shrink towards poles', () => {
  approx(haversineMeters(60, 0, 60, 1), ONE_DEG_METERS / 2, 5);
  approx(haversineMeters(60, 0, 60, 2), ONE_DEG_METERS, 10);
  approx(haversineMeters(90, 0, 90, 180), 0, 0.01);
  approx(haversineMeters(-90, 40, -90, -100), 0, 0.01);
});

test('haversineMeters: antipodal and quarter-meridian', () => {
  approx(haversineMeters(0, 0, 0, 180), Math.PI * R);
  approx(haversineMeters(0, 0, 90, 0), (Math.PI * R) / 2);
  approx(haversineMeters(0, 0, -90, 0), (Math.PI * R) / 2);
});

test('haversineMeters: crosses antimeridian short way', () => {
  approx(haversineMeters(0, 179, 0, -179), 2 * ONE_DEG_METERS);
  approx(haversineMeters(0, -179, 0, 179), 2 * ONE_DEG_METERS);
});

test('haversineMeters: southern/western hemispheres and symmetry', () => {
  const a = haversineMeters(-33.8688, 151.2093, -37.8136, 144.9631);
  const b = haversineMeters(-37.8136, 144.9631, -33.8688, 151.2093);
  assert.strictEqual(a, b);
  approx(a, 713500, 5000);
  approx(haversineMeters(-1, -1, 0, 0), haversineMeters(0, 0, 1, 1), 1e-9);
});

test('haversineMeters: non-finite/non-number inputs yield NaN', () => {
  const bad = [NaN, Infinity, -Infinity, null, undefined, '0', '49.28', true, {}, []];
  for (const v of bad) {
    assert.ok(Number.isNaN(haversineMeters(v, 0, 0, 0)), `lat1=${String(v)}`);
    assert.ok(Number.isNaN(haversineMeters(0, v, 0, 0)), `lng1=${String(v)}`);
    assert.ok(Number.isNaN(haversineMeters(0, 0, v, 0)), `lat2=${String(v)}`);
    assert.ok(Number.isNaN(haversineMeters(0, 0, 0, v)), `lng2=${String(v)}`);
  }
  assert.ok(Number.isNaN(haversineMeters()));
});

test('distanceToPolylineMeters: no valid points -> Infinity/-1', () => {
  assert.deepStrictEqual(distanceToPolylineMeters(0, 0, []), NO_DISTANCE);
  for (const points of [null, undefined, 'x', 42, {}, { lat: 0, lng: 0 }]) {
    assert.deepStrictEqual(distanceToPolylineMeters(0, 0, points), NO_DISTANCE, `points=${JSON.stringify(points)}`);
  }
  assert.deepStrictEqual(distanceToPolylineMeters(0, 0,
    [null, undefined, {}, { lat: 0 }, [1], ['0', 0], [NaN, 0], { latitude: '1', longitude: 2 }, 5, true]), NO_DISTANCE);
});

test('distanceToPolylineMeters: invalid query -> Infinity/-1', () => {
  const line = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }];
  for (const v of [NaN, Infinity, -Infinity, null, undefined, '0', true]) {
    assert.deepStrictEqual(distanceToPolylineMeters(v, 0, line), NO_DISTANCE, `lat=${String(v)}`);
    assert.deepStrictEqual(distanceToPolylineMeters(0, v, line), NO_DISTANCE, `lng=${String(v)}`);
  }
});

test('distanceToPolylineMeters: single point uses haversine, index 0', () => {
  const r = distanceToPolylineMeters(1, 0, [{ lat: 0, lng: 0 }]);
  approx(r.distanceMeters, ONE_DEG_METERS);
  assert.strictEqual(r.closestIndex, 0);
  assert.deepStrictEqual(distanceToPolylineMeters(3, 4, [{ lat: 3, lng: 4 }]),
    { distanceMeters: 0, closestIndex: 0 });
});

test('distanceToPolylineMeters: accepts every documented point format', () => {
  const formats = [
    { lat: 0, lng: 0 },
    { latitude: 0, longitude: 0 },
    [0, 0],
    { lat: 0, longitude: 0 },
    { latitude: 0, lng: 0 },
    { lat: 0, lng: 0, name: 'start' },
    [0, 0, 'extra-element-ignored'],
  ];
  for (const p of formats) {
    const single = distanceToPolylineMeters(0, 1, [p]);
    approx(single.distanceMeters, ONE_DEG_METERS, 1, JSON.stringify(p));
    assert.strictEqual(single.closestIndex, 0);
    const onLine = distanceToPolylineMeters(0, 1, [p, { lat: 0, lng: 2 }]);
    approx(onLine.distanceMeters, 0, 1e-6, JSON.stringify(p));
    assert.strictEqual(onLine.closestIndex, 0);
  }
});

test('distanceToPolylineMeters: lat/lng win over latitude/longitude incl 0, null falls back', () => {
  const zeroWins = distanceToPolylineMeters(0, 0, [
    { lat: 0, lng: 0, latitude: 80, longitude: 80 },
    { lat: 0, lng: 2, latitude: 80, longitude: 80 }]);
  approx(zeroWins.distanceMeters, 0, 1e-6);
  const fallback = distanceToPolylineMeters(0, 0, [
    { lat: null, lng: null, latitude: 0, longitude: 0 },
    { lat: null, lng: null, latitude: 0, longitude: 2 }]);
  approx(fallback.distanceMeters, 0, 1e-6);
});


test('distanceToPolylineMeters: mixed formats in one polyline', () => {
  const line = [{ lat: 0, lng: 0 }, { latitude: 0, longitude: 2 }, [2, 2], { lat: 2, lng: 4 }];
  let r = distanceToPolylineMeters(0, 1, line);
  approx(r.distanceMeters, 0, 1e-6); assert.strictEqual(r.closestIndex, 0);
  r = distanceToPolylineMeters(1, 2, line);
  approx(r.distanceMeters, 0, 1e-6); assert.strictEqual(r.closestIndex, 1);
  r = distanceToPolylineMeters(2, 3, line);
  approx(r.distanceMeters, 0, 1e-6); assert.strictEqual(r.closestIndex, 2);
});

test('distanceToPolylineMeters: perpendicular distance to a segment', () => {
  const line = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }];
  approx(distanceToPolylineMeters(1, 1, line).distanceMeters, ONE_DEG_METERS);
  approx(distanceToPolylineMeters(-0.5, 1, line).distanceMeters, ONE_DEG_METERS / 2);
  approx(distanceToPolylineMeters(0.001, 1, line).distanceMeters, ONE_DEG_METERS / 1000, 0.01);
});

test('distanceToPolylineMeters: clamped beyond endpoints', () => {
  const line = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }];
  let r = distanceToPolylineMeters(0, 3, line);
  approx(r.distanceMeters, ONE_DEG_METERS); assert.strictEqual(r.closestIndex, 0);
  r = distanceToPolylineMeters(0, -1, line);
  approx(r.distanceMeters, ONE_DEG_METERS); assert.strictEqual(r.closestIndex, 0);
  r = distanceToPolylineMeters(1, 3, line);
  // Clamped to endpoint (0,2); x-scale at lat 1° is cos(1°) times equatorial.
  approx(r.distanceMeters, Math.hypot(ONE_DEG_METERS * Math.cos(Math.PI / 180), ONE_DEG_METERS), 2);
});

test('distanceToPolylineMeters: closest segment in multi-segment polyline', () => {
  const line = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }, { lat: 2, lng: 2 }];
  let r = distanceToPolylineMeters(0.5, 1, line);
  approx(r.distanceMeters, ONE_DEG_METERS / 2); assert.strictEqual(r.closestIndex, 0);
  r = distanceToPolylineMeters(1, 3, line);
  approx(r.distanceMeters, ONE_DEG_METERS * Math.cos(Math.PI / 180), 2); assert.strictEqual(r.closestIndex, 1);
  r = distanceToPolylineMeters(3, 2, line);
  approx(r.distanceMeters, ONE_DEG_METERS); assert.strictEqual(r.closestIndex, 1);
});

test('distanceToPolylineMeters: shared vertex tie resolves to earlier segment', () => {
  const line = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }, { lat: 2, lng: 2 }];
  const r = distanceToPolylineMeters(0, 2, line);
  approx(r.distanceMeters, 0, 1e-6); assert.strictEqual(r.closestIndex, 0);
});

test('distanceToPolylineMeters: invalid points filtered before indexing', () => {
  const line = [null, { lat: 0, lng: 0 }, 'junk', { latitude: 0, longitude: 2 }, [NaN, 0], [2, 2], { lat: '2', lng: 2 }];
  let r = distanceToPolylineMeters(0, 1, line);
  approx(r.distanceMeters, 0, 1e-6); assert.strictEqual(r.closestIndex, 0);
  r = distanceToPolylineMeters(1, 2, line);
  approx(r.distanceMeters, 0, 1e-6); assert.strictEqual(r.closestIndex, 1);
});

test('distanceToPolylineMeters: degenerate zero-length segments no NaN', () => {
  const dup = [{ lat: 1, lng: 1 }, { lat: 1, lng: 1 }];
  assert.deepStrictEqual(distanceToPolylineMeters(1, 1, dup), { distanceMeters: 0, closestIndex: 0 });
  const r = distanceToPolylineMeters(2, 1, dup);
  approx(r.distanceMeters, ONE_DEG_METERS); assert.strictEqual(r.closestIndex, 0);
  const withDup = [{ lat: 0, lng: 0 }, { lat: 0, lng: 0 }, { lat: 0, lng: 2 }];
  const onLine = distanceToPolylineMeters(0, 1, withDup);
  approx(onLine.distanceMeters, 0, 1e-6); assert.strictEqual(onLine.closestIndex, 1);
});

