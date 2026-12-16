import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showLocationCard } from '../../src/ui/location_card.js';

function renderCard(poi, discoveredIds, currentLocation) {
    const card = {
        innerHTML: '',
        style: {},
        querySelectorAll: () => [],
        querySelector: () => null,
    };
    const discovered = [];
    const onDiscover = (p) => discovered.push(p);

    const previousDocument = globalThis.document;
    globalThis.document = {
        getElementById: (id) => (id === 'location-card' ? card : null),
    };
    try {
        showLocationCard(poi, discoveredIds, {}, currentLocation, onDiscover, null);
    } finally {
        globalThis.document = previousDocument;
    }

    return { card, discovered };
}

const lighthousePoi = () => ({
    id: 1,
    kind: 'poi',
    name: 'Lighthouse',
    description: 'A lighthouse',
    image_id: 9,
    location: { latitude: 40, longitude: -74 },
    unlock_radius_m: 500,
});

test('POI within unlock radius is discovered and shows name and server image', () => {
    const poi = lighthousePoi();
    const { card, discovered } = renderCard(poi, new Set(), { latitude: 40.001, longitude: -74 });

    assert.equal(discovered.length, 1);
    assert.equal(discovered[0], poi);
    assert.ok(card.innerHTML.includes('Lighthouse'));
    assert.ok(card.innerHTML.includes('/api/images/9'));
});

test('POI outside unlock radius stays locked, hiding name and server image', () => {
    const poi = lighthousePoi();
    const { card, discovered } = renderCard(poi, new Set(), { latitude: 40.1, longitude: -74 });

    assert.equal(discovered.length, 0);
    assert.ok(!card.innerHTML.includes('Lighthouse'));
    assert.ok(!card.innerHTML.includes('/api/images/9'));
});

test('estimated location does not unlock a POI', () => {
    const poi = lighthousePoi();
    const { card, discovered } = renderCard(poi, new Set(), { latitude: 40.001, longitude: -74, estimated: true });

    assert.equal(discovered.length, 0);
    assert.ok(!card.innerHTML.includes('Lighthouse'));
});

test('POI without kind but with type poi is treated as a POI (locked, no name)', () => {
    const poi = lighthousePoi();
    delete poi.kind;
    poi.type = 'poi';
    const { card, discovered } = renderCard(poi, new Set(), { latitude: 40.1, longitude: -74 });

    assert.equal(discovered.length, 0);
    assert.ok(!card.innerHTML.includes('Lighthouse'));
    assert.ok(!card.innerHTML.includes('/api/images/9'));
});

test('stop bypasses the lock and shows its name without calling onDiscover', () => {
    const stop = {
        id: 2,
        kind: 'stop',
        type: 'destination',
        name: 'Stop A',
        location: { latitude: 40, longitude: -74 },
    };
    const { card, discovered } = renderCard(stop, new Set(), null);

    assert.ok(card.innerHTML.includes('Stop A'));
    assert.equal(discovered.length, 0);
});
