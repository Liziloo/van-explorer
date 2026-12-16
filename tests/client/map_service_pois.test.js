// tests/client/map_service_pois.test.js — refreshPoiMarkers visibility contract.
//
// Every POI on the current leg shows a marker however far away it is:
//   - undiscovered -> generic ❓ mystery marker (title 'Mystery Spot', never the real name)
//   - discovered   -> ⭐ star marker
// Distance gates only the discovery itself (in showLocationCard), not
// marker visibility. A tiny Leaflet stub stands in for the real library.

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

class FakeMarker {
    constructor(latlng, options) {
        this.latlng = latlng;
        this.options = options || {};
        this.icon = this.options.icon || null;
        this.handlers = {};
        this.onMap = false;
    }
    addTo(map) { this.onMap = true; map.layers.add(this); return this; }
    on(event, cb) { this.handlers[event] = cb; return this; }
    click() { if (this.handlers.click) this.handlers.click(); }
    setIcon(icon) { this.icon = icon; }
}

const created = [];

const fakeLeaflet = {
    divIcon: (opts) => opts,
    marker: (latlng, options) => { const m = new FakeMarker(latlng, options); created.push(m); return m; },
    Marker: FakeMarker,
    Polyline: function Polyline() {},
    Polygon: function Polygon() {},
};

function makeFakeMap() {
    return {
        layers: new Set(),
        hasLayer(layer) { return this.layers.has(layer); },
        removeLayer(layer) { this.layers.delete(layer); },
    };
}

// POI 1 sits ~111 km from the test location (default 500 m radius); POI 2 is
// the discovered one. Both are on leg 1; POI 3 belongs to another leg.
const DATA = {
    pois: [
        { id: 1, name: 'Far Viewpoint', location: { latitude: 41, longitude: -74 }, unlock_radius_m: 500 },
        { id: 2, name: 'Old Mill', location: { latitude: 40.001, longitude: -74 }, unlock_radius_m: 500 },
        { id: 3, name: 'Later Leg Spot', location: { latitude: 40.002, longitude: -74 }, unlock_radius_m: 500 },
    ],
    trip: {
        legs: [
            { id: 1, poiIds: [1, 2] },
            { id: 2, poiIds: [3] },
        ],
    },
};

let refreshPoiMarkers;
let markAsDiscovered;

before(async () => {
    globalThis.L = fakeLeaflet;
    ({ refreshPoiMarkers, markAsDiscovered } = await import('../../src/services/map_service.js'));
});

// map_service caches markers module-wide in poiMarkers; tests share that
// cache, so drop every marker between tests by flipping to a leg with no POIs.
const EMPTY_LEG_DATA = { pois: DATA.pois, trip: { legs: [{ id: 9, poiIds: [] }] } };
beforeEach(() => {
    created.length = 0;
    const other = makeFakeMap();
    refreshPoiMarkers(other, EMPTY_LEG_DATA, 0, new Set(), {}, null, null, null);
    created.length = 0;
});

after(() => {
    delete globalThis.L;
});

const FAR_FROM_ALL = { latitude: 40, longitude: -74 }; // ~111 km from POI 1

test('every current-leg POI gets a marker however far away it is', () => {
    created.length = 0;
    const map = makeFakeMap();
    refreshPoiMarkers(map, DATA, 0, new Set(), {}, FAR_FROM_ALL, null, null);
    refreshPoiMarkers(map, DATA, 0, new Set(), {}, FAR_FROM_ALL, null, null);

    assert.equal(created.length, 2, 'both leg-1 POIs must be shown (and reused on refresh)');
    assert.deepEqual(created[0].latlng, [41, -74]);
    assert.equal(created[0].icon.html, '❓', 'undiscovered = mystery icon');
    assert.equal(created[0].options.title, 'Mystery Spot');
    assert.ok(!JSON.stringify(created[0].options).includes('Far Viewpoint'), 'real name must never appear on the marker');
    assert.ok(map.hasLayer(created[0]) && map.hasLayer(created[1]));
});

test('discovered POI shows the star icon', () => {
    const map = makeFakeMap();
    refreshPoiMarkers(map, DATA, 0, new Set(), {}, FAR_FROM_ALL, null, null); // create markers first

    assert.equal(created.length, 2);
    assert.equal(created[0].icon.html, '❓');
    assert.equal(created[1].icon.html, '❓');

    markAsDiscovered(1);
    assert.equal(created[0].icon.html, '⭐');

    refreshPoiMarkers(map, DATA, 0, new Set([2]), {}, FAR_FROM_ALL, null, null);
    assert.equal(created[1].icon.html, '⭐', 'refresh also swaps in the star for discovered POIs');
    assert.equal(created.length, 2, 'no new markers are created on refresh');
});

test('POIs on other legs are not shown', () => {
    created.length = 0;
    const map = makeFakeMap();
    refreshPoiMarkers(map, DATA, 1, new Set(), {}, FAR_FROM_ALL, null, null);

    assert.equal(created.length, 1);
    assert.deepEqual(created[0].latlng, [40.002, -74]);
    assert.ok(!created.some((m) => m.latlng[0] === 41), 'leg-1 POIs must not render on leg 2');
});

test('markers are shown even with no current location', () => {
    created.length = 0;
    const map = makeFakeMap();
    refreshPoiMarkers(map, DATA, 0, new Set(), {}, FAR_FROM_ALL, null, null); // create markers first
    refreshPoiMarkers(map, DATA, 0, new Set(), {}, null, null, null); // then with no fix (null location)

    assert.equal(map.layers.size, 2, 'no GPS fix yet still shows every leg POI');
});
