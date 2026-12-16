// tests/client/discovery_service.test.js — haversine POI unlock-radius helper.
// 0.001° latitude ≈ 111 m, 0.003° ≈ 334 m, 0.01° ≈ 1112 m.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPoiWithinUnlockRadius } from '../../src/services/discovery_service.js';

const POI = { location: { latitude: 40, longitude: -74 }, unlock_radius_m: 500 };

test('within unlock_radius_m returns true, beyond it returns false', () => {
    assert.equal(isPoiWithinUnlockRadius(POI, { latitude: 40.001, longitude: -74 }), true);
    assert.equal(isPoiWithinUnlockRadius(POI, { latitude: 40.01, longitude: -74 }), false);
});

test('default radius 500 when unlock_radius_m missing', () => {
    const poi = { location: { latitude: 40, longitude: -74 } };
    assert.equal(isPoiWithinUnlockRadius(poi, { latitude: 40.003, longitude: -74 }), true);
    assert.equal(isPoiWithinUnlockRadius(poi, { latitude: 40.01, longitude: -74 }), false);
});

test('custom unlock_radius_m 100 rejects ~111 m away', () => {
    const poi = { location: { latitude: 40, longitude: -74 }, unlock_radius_m: 100 };
    assert.equal(isPoiWithinUnlockRadius(poi, { latitude: 40.001, longitude: -74 }), false);
});

test('estimated location returns false', () => {
    assert.equal(
        isPoiWithinUnlockRadius(POI, { latitude: 40.001, longitude: -74, estimated: true }),
        false,
    );
});

test('null/undefined location returns false', () => {
    assert.equal(isPoiWithinUnlockRadius(POI, null), false);
    assert.equal(isPoiWithinUnlockRadius(POI, undefined), false);
});

test('POI with top-level lat/lng works', () => {
    const poi = { lat: 40, lng: -74, unlock_radius_m: 500 };
    assert.equal(isPoiWithinUnlockRadius(poi, { latitude: 40.001, longitude: -74 }), true);
    assert.equal(isPoiWithinUnlockRadius(poi, { latitude: 40.01, longitude: -74 }), false);
});
