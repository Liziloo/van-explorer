// tests/client/trip_origin.test.js — getTripOrigin picks the first stop of
// the first leg (the trip's route/Demo Mode starting point) for both trip
// definitions and hydrated runs.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { getTripOrigin, sortedLegs, sortedStops } from '../../src/parent/trip_origin.js';

test('getTripOrigin picks the first stop of the first leg regardless of array order', () => {
    const trip = {
        legs: [
            {
                id: 2, name: 'Leg 2', sort_order: 2,
                stops: [{ id: 20, name: 'Later', sort_order: 0 }],
            },
            {
                id: 1, name: 'Leg 1', sort_order: 1,
                stops: [
                    { id: 12, name: 'Second stop', sort_order: 1 },
                    { id: 11, name: 'Home', sort_order: 0 },
                ],
            },
        ],
    };
    const origin = getTripOrigin(trip);
    assert.equal(origin.firstLeg.id, 1);
    assert.equal(origin.firstStop.id, 11);
    assert.equal(origin.firstStop.name, 'Home');
    assert.equal(origin.stopCount, 3);
    assert.equal(origin.startsAtOvernight, false);
});

test('getTripOrigin supports hydrated run legs with run_stops', () => {
    const run = {
        legs: [
            {
                id: 36, name: 'Salt Fork Lake', sort_order: 1,
                run_stops: [
                    { id: 89, name: 'Salt Fork Lake', stop_type: 'overnight', sort_order: 2 },
                    { id: 86, name: 'Cincinnati', sort_order: 0 },
                ],
            },
            {
                id: 37, name: 'Marblehead', sort_order: 2,
                run_stops: [{ id: 90, name: 'Scranton', sort_order: 0 }],
            },
        ],
    };
    const origin = getTripOrigin(run);
    assert.equal(origin.firstStop.id, 86);
    assert.equal(origin.startsAtOvernight, false);
    assert.equal(origin.stopCount, 3);
});

test('getTripOrigin flags a trip that starts at an overnight stop', () => {
    const trip = {
        legs: [{
            id: 1, name: 'Leg 1', sort_order: 1,
            stops: [{ id: 5, name: 'Salt Fork State Park Lodge', stop_type: 'overnight', sort_order: 0 }],
        }],
    };
    const origin = getTripOrigin(trip);
    assert.equal(origin.firstStop.name, 'Salt Fork State Park Lodge');
    assert.equal(origin.startsAtOvernight, true);
});

test('getTripOrigin and sorted helpers handle empty/missing data', () => {
    assert.deepEqual(getTripOrigin(null), { firstLeg: null, firstStop: null, stopCount: 0, startsAtOvernight: false });
    assert.deepEqual(getTripOrigin({ legs: [{ id: 1, sort_order: 1, stops: [] }] }).firstStop, null);
    assert.deepEqual(sortedLegs(undefined), []);
    assert.deepEqual(sortedStops(undefined), []);
    assert.deepEqual(sortedStops({ run_stops: [{ id: 2, sort_order: 1 }, { id: 1, sort_order: 0 }] }).map((s) => s.id), [1, 2]);
});
