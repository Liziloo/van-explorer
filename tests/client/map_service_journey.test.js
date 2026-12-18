// tests/client/map_service_journey.test.js — fitToJourney contract.
//
// "Show Journey" frames the whole trip route (not a stop-pair box) and
// includes the van's current position so the child can see where they are.
// Falls back to stop locations when route geometry is unavailable.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const fakeLeaflet = {
    latLngBounds: (coords) => ({ coords }),
};

function makeFakeMap() {
    return {
        fitBoundsCalls: [],
        setViewCalls: [],
        fitBounds(bounds, options) { this.fitBoundsCalls.push({ bounds, options }); },
        setView(latlng, zoom) { this.setViewCalls.push({ latlng, zoom }); },
    };
}

let fitToJourney;

before(async () => {
    globalThis.L = fakeLeaflet;
    ({ fitToJourney } = await import('../../src/services/map_service.js'));
});

after(() => {
    delete globalThis.L;
});

const DATA = {
    stops: [
        { id: 1, location: { latitude: 39.2031, longitude: -84.512 } },
        { id: 2, location: { latitude: 42.4994, longitude: -70.8605 } },
    ],
};

test('fits the entire route geometry plus the van position', () => {
    const map = makeFakeMap();
    const routePoints = [
        { lat: 39.2031, lng: -84.512 },
        { lat: 40.1119, lng: -81.5471 },
        [41.4087, -75.6621],
        { latitude: 42.4994, longitude: -70.8605 },
    ];
    const ok = fitToJourney(map, DATA, routePoints, { latitude: 39.5, longitude: -83.0 });

    assert.equal(ok, true);
    assert.equal(map.fitBoundsCalls.length, 1);
    const { bounds, options } = map.fitBoundsCalls[0];
    assert.equal(bounds.coords.length, 5, 'all route points + van are framed');
    assert.deepEqual(bounds.coords[0], [39.2031, -84.512]);
    assert.deepEqual(bounds.coords[1], [40.1119, -81.5471]);
    assert.deepEqual(bounds.coords[2], [41.4087, -75.6621]);
    assert.deepEqual(bounds.coords[3], [42.4994, -70.8605]);
    assert.deepEqual(bounds.coords[4], [39.5, -83.0]);
    assert.deepEqual(options, { padding: [70, 70], animate: false });
    assert.equal(map.setViewCalls.length, 0);
});

test('falls back to stop locations when no route geometry is available', () => {
    const map = makeFakeMap();
    const ok = fitToJourney(map, DATA, [], null);

    assert.equal(ok, true);
    assert.equal(map.fitBoundsCalls.length, 1);
    const { bounds } = map.fitBoundsCalls[0];
    assert.equal(bounds.coords.length, 2);
    assert.deepEqual(bounds.coords[0], [39.2031, -84.512]);
    assert.deepEqual(bounds.coords[1], [42.4994, -70.8605]);
});

test('ignores malformed points and still fits the valid ones', () => {
    const map = makeFakeMap();
    const routePoints = [null, { lat: NaN, lng: 1 }, { lat: 39.2, lng: -84.5 }, { lat: 42.5, lng: -70.86 }];
    const ok = fitToJourney(map, DATA, routePoints, { latitude: undefined, longitude: 2 });

    assert.equal(ok, true);
    assert.equal(map.fitBoundsCalls[0].bounds.coords.length, 2);
});

test('uses setView for a single coordinate', () => {
    const map = makeFakeMap();
    const ok = fitToJourney(map, { stops: [] }, [{ lat: 39.2, lng: -84.5 }], null);

    assert.equal(ok, true);
    assert.equal(map.fitBoundsCalls.length, 0);
    assert.deepEqual(map.setViewCalls, [{ latlng: [39.2, -84.5], zoom: 15 }]);
});

test('returns false and does not touch the map when there is nothing to fit', () => {
    const map = makeFakeMap();
    assert.equal(fitToJourney(null, DATA, [{ lat: 1, lng: 2 }]), false);
    assert.equal(fitToJourney(map, { stops: [] }, [], null), false);
    assert.equal(map.fitBoundsCalls.length, 0);
    assert.equal(map.setViewCalls.length, 0);
});
