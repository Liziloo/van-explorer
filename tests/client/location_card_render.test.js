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

test('discovered POI escapes hostile name, description and trivia in innerHTML', () => {
    const poi = {
        id: 3,
        kind: 'poi',
        name: '<img src=x onerror=alert(1)><a href="https://evil.example">x</a>',
        description: '<b>bold</b>',
        trivia: '<script>alert(1)</script>',
        location: { latitude: 40, longitude: -74 },
    };
    const { card } = renderCard(poi, new Set([3]), null);

    assert.ok(card.innerHTML.includes('&lt;img src=x'));
    assert.ok(card.innerHTML.includes('&lt;a href='));
    assert.ok(card.innerHTML.includes('&lt;b&gt;bold'));
    assert.ok(card.innerHTML.includes('&lt;script&gt;'));
    assert.ok(!card.innerHTML.includes('<img src=x'));
    assert.ok(!card.innerHTML.includes('<a href="https://evil.example"'));
    assert.ok(!card.innerHTML.includes('<script>'));
});

test('unlocked POI escapes choice labels in innerHTML', () => {
    const poi = {
        id: 4,
        kind: 'poi',
        name: 'Choice Spot',
        location: { latitude: 40, longitude: -74 },
        unlock_radius_m: 500,
        choiceGroups: [
            {
                id: 10,
                name: 'Pick one',
                choices: [{ id: 20, label: '<img src=z>' }],
            },
        ],
    };
    const { card } = renderCard(poi, new Set(), { latitude: 40.001, longitude: -74 });

    assert.ok(!card.innerHTML.includes('<img src=z>'));
    assert.ok(card.innerHTML.includes('&lt;img src=z&gt;'));
});
