// tests/client/map_service_resize.test.js — initMap calls invalidateSize()
// when the mobile layout changes the map container (URL bar show/hide,
// orientation, dashboard/gps-status rows growing or shrinking).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

let invalidateCalls = 0;
const fakeMap = {
    setView() { return this; },
    invalidateSize() { invalidateCalls += 1; },
};

let resizeObserverCallback = null;
const observedElements = [];
class FakeResizeObserver {
    constructor(cb) { resizeObserverCallback = cb; }
    observe(el) { observedElements.push(el); }
    disconnect() { observedElements.length = 0; }
}

let visualViewportResizeHandler = null;
const visualViewportStub = {
    addEventListener(type, handler) { if (type === 'resize') visualViewportResizeHandler = handler; },
    removeEventListener() {},
};
const windowStub = {
    addEventListener() {},
    removeEventListener() {},
    visualViewport: visualViewportStub,
};
const containerStub = { id: 'map' };
const documentStub = { getElementById: (id) => (id === 'map' ? containerStub : null) };
const fakeLeaflet = {
    map: () => fakeMap,
    tileLayer: () => ({ addTo() {} }),
};

let initMap;

before(async () => {
    globalThis.L = fakeLeaflet;
    globalThis.ResizeObserver = FakeResizeObserver;
    globalThis.window = windowStub;
    globalThis.document = documentStub;
    // No rAF in Node: refreshSize() runs synchronously so assertions are simple.
    delete globalThis.requestAnimationFrame;
    ({ initMap } = await import('../../src/services/map_service.js'));
});

after(() => {
    delete globalThis.L;
    delete globalThis.ResizeObserver;
    delete globalThis.window;
    delete globalThis.document;
});

test('initMap refreshes Leaflet size on container and viewport changes', () => {
    invalidateCalls = 0;
    observedElements.length = 0;

    const map = initMap('map', { latitude: 0, longitude: 0 });

    assert.equal(map, fakeMap);
    assert.equal(invalidateCalls, 1, 'initial refresh after init');
    assert.deepEqual(observedElements, [containerStub], 'observes the map container');

    resizeObserverCallback();
    assert.equal(invalidateCalls, 2, 'container resize triggers invalidateSize');

    visualViewportResizeHandler();
    assert.equal(invalidateCalls, 3, 'visual viewport resize triggers invalidateSize');
});
