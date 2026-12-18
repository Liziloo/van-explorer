// tests/client/route_progress.test.js — distance-based progress and leg
// boundary helpers used by the child view.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    routePointLatLng,
    cumulativeDistances,
    progressAtDistance,
    closestRouteIndex,
    computeLegMetrics,
    legIndexForProgress,
    buildStopRoute,
    routeStartsNear,
} from '../../src/services/route_progress.js';

const lineRoute = (n, step = 0.01) =>
    Array.from({ length: n }, (_, i) => ({ lat: 0, lng: i * step }));

test('routePointLatLng accepts all supported point shapes and rejects invalid ones', () => {
    assert.deepEqual(routePointLatLng({ lat: 1, lng: 2 }), [1, 2]);
    assert.deepEqual(routePointLatLng({ latitude: 3, longitude: 4 }), [3, 4]);
    assert.deepEqual(routePointLatLng([5, 6]), [5, 6]);
    assert.equal(routePointLatLng(null), null);
    assert.equal(routePointLatLng({ lat: NaN, lng: 2 }), null);
    assert.equal(routePointLatLng([1]), null);
});

test('cumulativeDistances measures length along the route (one entry per point)', () => {
    const cumulative = cumulativeDistances(lineRoute(4));
    assert.equal(cumulative.length, 4);
    assert.equal(cumulative[0], 0);
    assert.ok(cumulative[1] > 1100 && cumulative[1] < 1120, 'each 0.01 deg at the equator is ~1.11 km');
    assert.ok(Math.abs(cumulative[3] - 3 * cumulative[1]) < 1e-6, 'uniform segments accumulate evenly');
    assert.deepEqual(cumulativeDistances([]), [0]);
});

test('progressAtDistance returns distance fractions and clamps to [0, 1]', () => {
    const cumulative = cumulativeDistances(lineRoute(5));
    assert.equal(progressAtDistance(cumulative, 0), 0);
    assert.ok(Math.abs(progressAtDistance(cumulative, 2) - 0.5) < 1e-9);
    assert.equal(progressAtDistance(cumulative, 4), 1);
    assert.equal(progressAtDistance(cumulative, 99), 1);
    assert.equal(progressAtDistance(cumulative, -5), 0);
    assert.equal(progressAtDistance([0], 0), 0, 'zero-length route has no progress');
});

test('closestRouteIndex finds the nearest route point within the given bounds', () => {
    const route = lineRoute(5);
    const found = closestRouteIndex(route, 0.001, 0.0201);
    assert.equal(found.index, 2);
    assert.ok(found.distanceMeters < 200);

    const bounded = closestRouteIndex(route, 0.001, 0.0201, 3, 4);
    assert.equal(bounded.index, 3, 'bounded search ignores earlier points');

    assert.deepEqual(closestRouteIndex([], 0, 0), { index: -1, distanceMeters: Infinity });
});

test('computeLegMetrics uses distance, not point count, for leg fractions', () => {
    // 11 tightly spaced points over the first 25% of the route, then 3 sparse
    // points over the remaining 75%: a point-count ratio would be ~0.79.
    const route = [
        ...Array.from({ length: 11 }, (_, i) => ({ lat: 0, lng: i * 0.001 })),
        { lat: 0, lng: 0.02 }, { lat: 0, lng: 0.03 }, { lat: 0, lng: 0.04 },
    ];
    const stops = [
        { id: 'leg1-end', location: { latitude: 0, longitude: 0.01 } },
        { id: 'leg2-end', location: { latitude: 0, longitude: 0.04 } },
    ];
    const legs = [{ endStopId: 'leg1-end' }, { endStopId: 'leg2-end' }];

    const { legFractions, legRanges, cumulativeDistances: cumulative } = computeLegMetrics(route, stops, legs);

    assert.equal(legRanges.length, 2);
    assert.deepEqual(legRanges[0], { startIdx: 0, endIdx: 10 });
    assert.deepEqual(legRanges[1], { startIdx: 10, endIdx: route.length - 1 });
    assert.ok(Math.abs(legFractions[0] - 0.25) < 1e-6, `expected ~0.25, got ${legFractions[0]}`);
    assert.equal(legFractions[1], 1, 'last leg ends at 100% (boundary point not double counted)');
    assert.equal(cumulative.length, route.length);
});

test('computeLegMetrics falls back to whole-route / 100% when stops or geometry are missing', () => {
    const route = lineRoute(3);
    const { legFractions, legRanges } = computeLegMetrics(route, [], [{ endStopId: 'missing' }]);
    assert.deepEqual(legRanges, [{ startIdx: 0, endIdx: 2 }]);
    assert.deepEqual(legFractions, [1]);

    const empty = computeLegMetrics([], [], [{ endStopId: 'x' }]);
    assert.deepEqual(empty.legFractions, [1]);
    assert.deepEqual(empty.legRanges, [{ startIdx: 0, endIdx: -1 }]);
});

test('legIndexForProgress maps progress to leg boundaries', () => {
    const fractions = [0.25, 0.6, 1];
    assert.equal(legIndexForProgress(0, fractions), 0);
    assert.equal(legIndexForProgress(0.249, fractions), 0);
    assert.equal(legIndexForProgress(0.25, fractions), 1);
    assert.equal(legIndexForProgress(0.7, fractions), 2);
    assert.equal(legIndexForProgress(1, fractions), 2);
    assert.equal(legIndexForProgress(0.5, []), 0);
});

test('buildStopRoute returns stop locations in order, skipping invalid/duplicate points', () => {
    const route = buildStopRoute([
        { location: { latitude: 1, longitude: 2 } },
        { location: { latitude: 1, longitude: 2 } },
        { location: { latitude: NaN, longitude: 2 } },
        null,
        { location: { latitude: 3, longitude: 4 } },
    ]);
    assert.deepEqual(route, [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }]);
    assert.deepEqual(buildStopRoute([]), []);
});

test('routeStartsNear checks the route origin against the trip start', () => {
    const route = [{ lat: 40.11, lng: -81.55 }, { lat: 41.4, lng: -75.66 }];
    assert.equal(routeStartsNear(route, { latitude: 40.11, longitude: -81.55 }), true);
    assert.equal(routeStartsNear(route, { latitude: 39.2, longitude: -84.51 }), false);
    assert.equal(routeStartsNear([], { latitude: 0, longitude: 0 }), false);
    assert.equal(routeStartsNear(route, null), false);
});
