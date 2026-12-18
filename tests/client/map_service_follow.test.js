// tests/client/map_service_follow.test.js — Find Van centering and the
// programmatic-move guard that keeps app-initiated fitBounds/setView from
// being mistaken for manual map input (which cancels auto-follow).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

let programmaticDuringFit = null;
let mapCalls = [];
const fakeMap = {
    setView(latlng, zoom) { mapCalls.push(['setView', latlng, zoom]); },
    fitBounds(bounds, options) {
        programmaticDuringFit = isProgrammaticMapMove();
        mapCalls.push(['fitBounds', bounds, options]);
    },
};
const fakeLeaflet = { latLngBounds: (coords) => ({ coords }) };

let centerOnVan;
let fitToJourney;
let isProgrammaticMapMove;

before(async () => {
    globalThis.L = fakeLeaflet;
    ({ centerOnVan, fitToJourney, isProgrammaticMapMove } = await import('../../src/services/map_service.js'));
});

after(() => {
    delete globalThis.L;
});

test('centerOnVan centers using latitude/longitude or lat/lng shapes', () => {
    mapCalls = [];
    assert.equal(centerOnVan(fakeMap, { latitude: 39.2, longitude: -84.5 }), true);
    assert.equal(centerOnVan(fakeMap, { lat: 40.1, lng: -81.5 }, 12), true);
    assert.deepEqual(mapCalls, [
        ['setView', [39.2, -84.5], 15],
        ['setView', [40.1, -81.5], 12],
    ]);
    assert.equal(isProgrammaticMapMove(), false, 'flag resets after the move');
});

test('centerOnVan ignores missing or invalid coordinates', () => {
    mapCalls = [];
    assert.equal(centerOnVan(fakeMap, null), false);
    assert.equal(centerOnVan(fakeMap, { latitude: NaN, longitude: 2 }), false);
    assert.equal(centerOnVan(null, { latitude: 1, longitude: 2 }), false);
    assert.equal(mapCalls.length, 0);
});

test('fitToJourney marks its fitBounds call as programmatic', () => {
    programmaticDuringFit = null;
    fitToJourney(fakeMap, { stops: [] }, [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }], null);
    assert.equal(programmaticDuringFit, true, 'zoomstart listeners must not treat it as user input');
    assert.equal(isProgrammaticMapMove(), false, 'flag resets after the fit');
});
