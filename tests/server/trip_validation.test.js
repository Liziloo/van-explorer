/**
 * trip_validation.test.js
 *
 * node:test + node:assert/strict tests for the trip_validation module.
 * These are pure functions — no DB, no I/O.
 *
 * Run:  npm test  (or  node --test tests/server/*.test.js)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  validateTripInput,
  validateLegInput,
  validateStopInput,
  validatePoiInput,
  validateChoiceGroupInput,
  validateChoiceInput,
  validateTimeRefInput,
} from '../../server/services/trip_validation.js';
import { ApiError } from '../../server/app.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Assert that a call throws ApiError with the expected field. */
function assertBadRequest(fn, expectedField) {
  let caught;
  assert.throws(fn, (err) => {
    caught = err;
    return true;
  });
  assert.ok(caught instanceof ApiError, 'expected ApiError');
  assert.equal(caught.status, 400);
  assert.equal(caught.field, expectedField);
}

// ---------------------------------------------------------------------------
// validateTripInput
// ---------------------------------------------------------------------------

describe('validateTripInput', () => {
  it('applies defaults for optional fields', () => {
    const result = validateTripInput({ name: 'Road Trip' });
    assert.equal(result.name, 'Road Trip');
    assert.equal(result.description, '');
    assert.equal(result.sort_order, 0);
  });

  it('accepts explicit values', () => {
    const result = validateTripInput({ name: 'Trip', description: 'fun', sort_order: 5 });
    assert.deepEqual(result, { name: 'Trip', description: 'fun', sort_order: 5 });
  });

  it('throws when name is missing (non-partial)', () => {
    assertBadRequest(() => validateTripInput({}), 'name');
  });

  it('throws when name is empty string', () => {
    assertBadRequest(() => validateTripInput({ name: '' }), 'name');
  });

  it('throws when name is not a string', () => {
    assertBadRequest(() => validateTripInput({ name: 42 }), 'name');
  });

  it('throws when description is not a string', () => {
    assertBadRequest(() => validateTripInput({ name: 'X', description: 123 }), 'description');
  });

  it('throws when sort_order is not an integer', () => {
    assertBadRequest(() => validateTripInput({ name: 'X', sort_order: 1.5 }), 'sort_order');
  });

  it('partial mode: only validates provided fields', () => {
    const result = validateTripInput({ description: 'updated' }, { partial: true });
    assert.deepEqual(result, { description: 'updated' });
    assert.ok(!('name' in result));
  });

  it('partial mode: empty object returns empty result', () => {
    const result = validateTripInput({}, { partial: true });
    assert.deepEqual(result, {});
  });

  it('throws when data is not an object', () => {
    assertBadRequest(() => validateTripInput(null), 'data');
    assertBadRequest(() => validateTripInput('string'), 'data');
    assertBadRequest(() => validateTripInput([1, 2]), 'data');
  });
});

// ---------------------------------------------------------------------------
// validateLegInput
// ---------------------------------------------------------------------------

describe('validateLegInput', () => {
  it('requires name and sort_order (non-partial)', () => {
    const result = validateLegInput({ name: 'Leg 1', sort_order: 1 });
    assert.deepEqual(result, { name: 'Leg 1', sort_order: 1 });
  });

  it('throws when name is missing', () => {
    assertBadRequest(() => validateLegInput({ sort_order: 1 }), 'name');
  });

  it('throws when sort_order is missing (non-partial)', () => {
    assertBadRequest(() => validateLegInput({ name: 'X' }), 'sort_order');
  });

  it('partial mode: name alone is enough', () => {
    const result = validateLegInput({ name: 'X' }, { partial: true });
    assert.deepEqual(result, { name: 'X' });
  });

  it('throws when name is a number', () => {
    assertBadRequest(() => validateLegInput({ name: 123 }), 'name');
  });
});


// ---------------------------------------------------------------------------
// validateStopInput
// ---------------------------------------------------------------------------

describe('validateStopInput', () => {
  const valid = {
    name: 'Stop A',
    lat: 45.5,
    lng: -122.6,
    description: '',
  };

  it('accepts a valid stop with all required fields', () => {
    const result = validateStopInput(valid);
    assert.equal(result.name, 'Stop A');
    assert.equal(result.lat, 45.5);
    assert.equal(result.lng, -122.6);
    assert.equal(result.description, '');
    assert.ok(!('city' in result));
  });

  it('accepts nullable location fields', () => {
    const result = validateStopInput({ ...valid, city: null, state: null, stop_type: null });
    assert.equal(result.city, null);
    assert.equal(result.state, null);
    assert.equal(result.stop_type, null);
  });

  it('accepts boundary coordinates (±90 lat, ±180 lng)', () => {
    validateStopInput({ name: 'X', lat: 90, lng: 180 });
    validateStopInput({ name: 'X', lat: -90, lng: -180 });
  });

  it('rejects out-of-range lat', () => {
    assertBadRequest(() => validateStopInput({ name: 'X', lat: 91, lng: 0 }), 'lat');
    assertBadRequest(() => validateStopInput({ name: 'X', lat: -91, lng: 0 }), 'lat');
  });

  it('rejects out-of-range lng', () => {
    assertBadRequest(() => validateStopInput({ name: 'X', lat: 0, lng: 181 }), 'lng');
    assertBadRequest(() => validateStopInput({ name: 'X', lat: 0, lng: -181 }), 'lng');
  });

  it('rejects NaN / Infinity for coordinates', () => {
    assertBadRequest(() => validateStopInput({ name: 'X', lat: NaN, lng: 0 }), 'lat');
    assertBadRequest(() => validateStopInput({ name: 'X', lat: Infinity, lng: 0 }), 'lat');
  });

  it('rejects non-numeric lat', () => {
    assertBadRequest(() => validateStopInput({ name: 'X', lat: '45.5', lng: 0 }), 'lat');
  });

  it('throws when name is missing', () => {
    assertBadRequest(() => validateStopInput({ lat: 0, lng: 0 }), 'name');
  });

  it('throws when lat is missing (non-partial)', () => {
    assertBadRequest(() => validateStopInput({ name: 'X', lng: 0 }), 'lat');
  });

  it('partial mode: only validates provided fields', () => {
    const result = validateStopInput({ lat: 10.5 }, { partial: true });
    assert.deepEqual(result, { lat: 10.5 });
  });
});

// ---------------------------------------------------------------------------
// validatePoiInput
// ---------------------------------------------------------------------------

describe('validatePoiInput', () => {
  const valid = { name: 'POI 1', lat: 45.5, lng: -122.6 };

  it('applies defaults (description, category, unlock_radius_m)', () => {
    const result = validatePoiInput(valid);
    assert.equal(result.name, 'POI 1');
    assert.equal(result.description, '');
    assert.equal(result.category, 'other');
    assert.equal(result.unlock_radius_m, 500);
    assert.ok(!('trivia' in result));
    assert.ok(!('leg_id' in result));
    assert.ok(!('sort_order' in result));
  });

  it('accepts explicit optional values', () => {
    const result = validatePoiInput({
      ...valid,
      description: 'Nice place',
      category: 'food',
      unlock_radius_m: 1000,
      trivia: 'Historic',
      leg_id: 7,
      sort_order: 2,
    });
    assert.equal(result.category, 'food');
    assert.equal(result.unlock_radius_m, 1000);
    assert.equal(result.leg_id, 7);
    assert.equal(result.sort_order, 2);
  });

  it('accepts nullable trivia and leg_id', () => {
    const result = validatePoiInput({ ...valid, trivia: null, leg_id: null });
    assert.equal(result.trivia, null);
    assert.equal(result.leg_id, null);
  });

  it('rejects non-finite lat', () => {
    assertBadRequest(() => validatePoiInput({ name: 'X', lat: NaN, lng: 0 }), 'lat');
  });

  it('rejects non-finite lng', () => {
    assertBadRequest(() => validatePoiInput({ name: 'X', lat: 0, lng: Infinity }), 'lng');
  });

  it('rejects zero / negative unlock_radius_m', () => {
    assertBadRequest(() => validatePoiInput({ ...valid, unlock_radius_m: 0 }), 'unlock_radius_m');
    assertBadRequest(() => validatePoiInput({ ...valid, unlock_radius_m: -1 }), 'unlock_radius_m');
  });

  it('rejects non-integer unlock_radius_m', () => {
    assertBadRequest(() => validatePoiInput({ ...valid, unlock_radius_m: 49.5 }), 'unlock_radius_m');
  });

  it('throws when name is missing', () => {
    assertBadRequest(() => validatePoiInput({ lat: 0, lng: 0 }), 'name');
  });

  it('partial mode: only validates provided fields', () => {
    const result = validatePoiInput({ category: 'nature' }, { partial: true });
    assert.deepEqual(result, { category: 'nature' });
  });
});


// ---------------------------------------------------------------------------
// validateChoiceGroupInput
// ---------------------------------------------------------------------------

describe('validateChoiceGroupInput', () => {
  it('applies defaults (is_active, prompt_text, sort_order)', () => {
    const result = validateChoiceGroupInput({ name: 'Group 1' });
    assert.equal(result.name, 'Group 1');
    assert.equal(result.is_active, 1);
    assert.ok(!('prompt_text' in result));
  });

  it('accepts explicit is_active = 0', () => {
    const result = validateChoiceGroupInput({ name: 'G', is_active: 0 });
    assert.equal(result.is_active, 0);
  });

  it('rejects is_active = 2 (not 0 or 1)', () => {
    assertBadRequest(() => validateChoiceGroupInput({ name: 'G', is_active: 2 }), 'is_active');
  });

  it('rejects is_active = "true" (string)', () => {
    assertBadRequest(() => validateChoiceGroupInput({ name: 'G', is_active: 'true' }), 'is_active');
  });

  it('accepts nullable prompt_text', () => {
    const result = validateChoiceGroupInput({ name: 'G', prompt_text: null });
    assert.equal(result.prompt_text, null);
  });

  it('throws when name is missing', () => {
    assertBadRequest(() => validateChoiceGroupInput({}), 'name');
  });

  it('partial mode: only validates provided fields', () => {
    const result = validateChoiceGroupInput({ is_active: 0 }, { partial: true });
    assert.deepEqual(result, { is_active: 0 });
  });
});

// ---------------------------------------------------------------------------
// validateChoiceInput
// ---------------------------------------------------------------------------

describe('validateChoiceInput', () => {
  it('applies default value = ""', () => {
    const result = validateChoiceInput({ label: 'Option A' });
    assert.equal(result.label, 'Option A');
    assert.equal(result.value, '');
    assert.ok(!('sort_order' in result));
  });

  it('accepts explicit value and sort_order', () => {
    const result = validateChoiceInput({ label: 'Option A', value: 'val-a', sort_order: 3 });
    assert.deepEqual(result, { label: 'Option A', value: 'val-a', sort_order: 3 });
  });

  it('accepts nullable value', () => {
    const result = validateChoiceInput({ label: 'Option A', value: null });
    assert.equal(result.value, null);
  });

  it('throws when label is missing', () => {
    assertBadRequest(() => validateChoiceInput({ value: 'x' }), 'label');
  });

  it('throws when label is empty string', () => {
    assertBadRequest(() => validateChoiceInput({ label: '' }), 'label');
  });

  it('rejects non-integer sort_order', () => {
    assertBadRequest(() => validateChoiceInput({ label: 'X', sort_order: 2.5 }), 'sort_order');
  });

  it('partial mode: only validates provided fields', () => {
    const result = validateChoiceInput({ value: 'updated' }, { partial: true });
    assert.deepEqual(result, { value: 'updated' });
  });
});


// ---------------------------------------------------------------------------
// validateTimeRefInput
// ---------------------------------------------------------------------------

describe('validateTimeRefInput', () => {
  it('accepts a valid time-ref', () => {
    const result = validateTimeRefInput({ name: 'T', minutes: 30, icon: 'clock' });
    assert.equal(result.name, 'T');
    assert.equal(result.minutes, 30);
    assert.equal(result.icon, 'clock');
    assert.ok(!('trip_id' in result));
  });

  it('applies default icon = ""', () => {
    const result = validateTimeRefInput({ name: 'T', minutes: 15 });
    assert.equal(result.icon, '');
  });

  it('accepts nullable trip_id', () => {
    const result = validateTimeRefInput({ name: 'T', minutes: 10, trip_id: null });
    assert.equal(result.trip_id, null);
  });

  it('accepts string trip_id', () => {
    const result = validateTimeRefInput({ name: 'T', minutes: 10, trip_id: 'abc-123' });
    assert.equal(result.trip_id, 'abc-123');
  });

  it('rejects minutes = 0', () => {
    assertBadRequest(() => validateTimeRefInput({ name: 'T', minutes: 0 }), 'minutes');
  });

  it('rejects negative minutes', () => {
    assertBadRequest(() => validateTimeRefInput({ name: 'T', minutes: -5 }), 'minutes');
  });

  it('rejects non-integer minutes', () => {
    assertBadRequest(() => validateTimeRefInput({ name: 'T', minutes: 1.5 }), 'minutes');
  });

  it('rejects non-string icon', () => {
    assertBadRequest(() => validateTimeRefInput({ name: 'T', minutes: 10, icon: 42 }), 'icon');
  });

  it('throws when name is missing', () => {
    assertBadRequest(() => validateTimeRefInput({ minutes: 10 }), 'name');
  });

  it('throws when minutes is missing (non-partial)', () => {
    assertBadRequest(() => validateTimeRefInput({ name: 'T' }), 'minutes');
  });

  it('partial mode: only validates provided fields', () => {
    const result = validateTimeRefInput({ minutes: 20 }, { partial: true });
    assert.deepEqual(result, { minutes: 20 });
  });
});

// ---------------------------------------------------------------------------
// Cross-cutting: non-object inputs
// ---------------------------------------------------------------------------

describe('all validators reject non-object data', () => {
  const validators = [
    ['validateTripInput', validateTripInput],
    ['validateLegInput', validateLegInput],
    ['validateStopInput', validateStopInput],
    ['validatePoiInput', validatePoiInput],
    ['validateChoiceGroupInput', validateChoiceGroupInput],
    ['validateChoiceInput', validateChoiceInput],
    ['validateTimeRefInput', validateTimeRefInput],
  ];

  for (const [name, fn] of validators) {
    it(`${name} throws on null`, () => {
      assertBadRequest(() => fn(null), 'data');
    });

    it(`${name} throws on undefined`, () => {
      assertBadRequest(() => fn(undefined), 'data');
    });

    it(`${name} throws on array`, () => {
      assertBadRequest(() => fn([1, 2, 3]), 'data');
    });
  }
});

