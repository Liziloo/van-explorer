// tests/client/time_engine.test.js — kid-time and clock-time formatting.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { formatClockTime, formatKidTime } from '../../src/services/time_engine.js';

test('pluralizes a singular time-reference name when count > 1', () => {
    const refs = [{ name: 'Bluey Episode', durationSeconds: 300 }];
    assert.equal(formatKidTime(21 * 60, refs), 'About 4 Bluey Episodes');
});

test('keeps a singular time-reference name singular when count === 1', () => {
    const refs = [{ name: 'Bluey Episode', durationSeconds: 300 }];
    assert.equal(formatKidTime(5 * 60, refs), 'About 1 Bluey Episode');
});

test('handles a time-reference name already stored in plural form', () => {
    const refs = [{ name: 'Bluey episodes', durationSeconds: 480 }];
    assert.equal(formatKidTime(16 * 60, refs), 'About 2 Bluey episodes');
    assert.equal(formatKidTime(8 * 60, refs), 'About 1 Bluey episode');
});

test('pluralizes vowel+y and consonant+y names correctly', () => {
    assert.equal(formatKidTime(16 * 60, [{ name: 'Bluey', durationSeconds: 480 }]), 'About 2 Blueys');
    assert.equal(formatKidTime(8 * 60, [{ name: 'Bluey', durationSeconds: 480 }]), 'About 1 Bluey');
    assert.equal(formatKidTime(30 * 60, [{ name: 'Bedtime Story', durationSeconds: 600 }]), 'About 3 Bedtime Stories');
    assert.equal(formatKidTime(30 * 60, [{ name: 'Cars movie', durationSeconds: 600 }]), 'About 3 Cars movies');
});

test('pluralizes both units in a mixed breakdown', () => {
    const refs = [
        { name: 'Movie', durationSeconds: 6000 },
        { name: 'Bluey Episode', durationSeconds: 300 },
    ];
    assert.equal(formatKidTime(12900, refs), 'About 2 Movies and 3 Bluey Episodes');
});

test('uses the default Bluey episodes reference when none are configured', () => {
    assert.equal(formatKidTime(16 * 60, []), 'About 2 Bluey episodes');
    assert.equal(formatKidTime(8 * 60), 'About 1 Bluey episode');
});

test('returns Almost there! when shorter than the smallest reference', () => {
    const refs = [{ name: 'Bluey Episode', durationSeconds: 300 }];
    assert.equal(formatKidTime(120, refs), 'Almost there!');
});

test('formatClockTime pluralizes minutes and hours', () => {
    assert.equal(formatClockTime(60), '1 min');
    assert.equal(formatClockTime(21 * 60), '21 mins');
    assert.equal(formatClockTime(3600), '1 hr 0 mins');
    assert.equal(formatClockTime(3660), '1 hr 1 min');
    assert.equal(formatClockTime(5400), '1 hr 30 mins');
    assert.equal(formatClockTime(7200), '2 hrs 0 mins');
});
