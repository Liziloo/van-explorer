/**
 * trip_validation.js — pure validation/normalization for trip-definition entities.
 *
 * Each exported function validates an input object and returns a normalized
 * plain object ready for insertion or update.  Invalid input throws
 * `ApiError.badRequest(field, message)` (→ HTTP 400).
 *
 * `partial: true` (PATCH semantics) means only fields **present** in the
 * payload are validated; absent fields are omitted from the result.
 * `partial: false` (POST semantics) requires all mandatory fields and
 * applies defaults for optional ones.
 *
 * No DB access, no side-effects — safe to unit-test in isolation.
 */

import { ApiError } from '../app.js';

// ---------------------------------------------------------------------------
// Internal type predicates
// ---------------------------------------------------------------------------

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;
const isString = (v) => typeof v === 'string';
const isInteger = (v) => Number.isInteger(v);
const isPositiveInteger = (v) => Number.isInteger(v) && v > 0;
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Assert that `data` is a plain object (not null, not an array).
 * @throws {ApiError}
 */
function assertObject(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw ApiError.badRequest('data', 'data must be an object');
  }
}

/**
 * Validate a field based on presence and type.
 *
 * - Partial mode: field absent → return `undefined` (skip).
 * - Non-partial: field absent → apply `defaultValue` or throw "required".
 * - Present + invalid → throw `ApiError.badRequest`.
 *
 * @param {object}   data
 * @param {string}   name
 * @param {boolean}  partial
 * @param {function} validator    – predicate (v) => boolean
 * @param {string}   [msg]       – error message
 * @param {*}        [defaultValue] – default when absent (non-partial only)
 * @param {boolean}  [allowNull]  – accept `null` as a valid value
 * @param {boolean}  [optional]   – never required; returns `undefined` when absent
 * @returns {*} validated value, `null`, or `undefined` (optional/partial + absent)
 * @throws {ApiError}
 */
function field(data, name, partial, validator, msg, defaultValue = undefined, allowNull = false, optional = false) {
  if (!(name in data)) {
    if (partial || optional) return undefined;
    if (defaultValue !== undefined) return defaultValue;
    throw ApiError.badRequest(name, `${name} is required`);
  }

  const value = data[name];

  if (allowNull && value === null) return null;

  if (!validator(value)) {
    throw ApiError.badRequest(name, msg || `${name} is invalid`);
  }

  return value;
}

/** Build the result object, omitting any fields that resolved to `undefined`. */
function pick(pairs) {
  const result = {};
  for (const [key, val] of pairs) {
    if (val !== undefined) result[key] = val;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Public validators
// ---------------------------------------------------------------------------

/**
 * Validate trip input.
 *
 * @param {object} data
 * @param {{ partial?: boolean }} [options]
 * @returns {{ name: string, description?: string, sort_order?: number }}
 * @throws {ApiError}
 */
export function validateTripInput(data, { partial = false } = {}) {
  assertObject(data);

  return pick([
    ['name', field(data, 'name', partial, isNonEmptyString, 'name must be a non-empty string')],
    ['description', field(data, 'description', partial, isString, 'description must be a string', '')],
    ['sort_order', field(data, 'sort_order', partial, isInteger, 'sort_order must be an integer', 0)],
  ]);
}

/**
 * Validate leg input.
 *
 * @param {object} data
 * @param {{ partial?: boolean }} [options]
 * @returns {{ name: string, sort_order?: number }}
 * @throws {ApiError}
 */
export function validateLegInput(data, { partial = false } = {}) {
  assertObject(data);

  return pick([
    ['name', field(data, 'name', partial, isNonEmptyString, 'name must be a non-empty string')],
    ['sort_order', field(data, 'sort_order', partial, isInteger, 'sort_order must be an integer')],
  ]);
}

/**
 * Validate stop input.
 *
 * @param {object} data
 * @param {{ partial?: boolean }} [options]
 * @returns {object} normalized stop fields
 * @throws {ApiError}
 */
export function validateStopInput(data, { partial = false } = {}) {
  assertObject(data);

  return pick([
    ['name', field(data, 'name', partial, isNonEmptyString, 'name must be a non-empty string')],
    ['lat', field(data, 'lat', partial, (v) => isFiniteNumber(v) && v >= -90 && v <= 90, 'lat must be a finite number in [-90, 90]')],
    ['lng', field(data, 'lng', partial, (v) => isFiniteNumber(v) && v >= -180 && v <= 180, 'lng must be a finite number in [-180, 180]')],
    ['city', field(data, 'city', partial, isString, 'city must be a string', undefined, true, true)],
    ['county', field(data, 'county', partial, isString, 'county must be a string', undefined, true, true)],
    ['state', field(data, 'state', partial, isString, 'state must be a string', undefined, true, true)],
    ['stop_type', field(data, 'stop_type', partial, isString, 'stop_type must be a string', undefined, true, true)],
    ['description', field(data, 'description', partial, isString, 'description must be a string', '')],
    ['sort_order', field(data, 'sort_order', partial, isInteger, 'sort_order must be an integer', undefined, false, true)],
  ]);
}

/**
 * Validate POI input.
 *
 * @param {object} data
 * @param {{ partial?: boolean }} [options]
 * @returns {object} normalized POI fields
 * @throws {ApiError}
 */
export function validatePoiInput(data, { partial = false } = {}) {
  assertObject(data);

  return pick([
    ['name', field(data, 'name', partial, isNonEmptyString, 'name must be a non-empty string')],
    ['lat', field(data, 'lat', partial, isFiniteNumber, 'lat must be a finite number')],
    ['lng', field(data, 'lng', partial, isFiniteNumber, 'lng must be a finite number')],
    ['description', field(data, 'description', partial, isString, 'description must be a string', '')],
    ['category', field(data, 'category', partial, isString, 'category must be a string', 'other')],
    ['trivia', field(data, 'trivia', partial, isString, 'trivia must be a string', undefined, true, true)],
    ['leg_id', field(data, 'leg_id', partial, (v) => isInteger(v) || isString(v), 'leg_id must be an integer or string', undefined, true, true)],
    ['unlock_radius_m', field(data, 'unlock_radius_m', partial, isPositiveInteger, 'unlock_radius_m must be a positive integer', 500)],
    ['sort_order', field(data, 'sort_order', partial, isInteger, 'sort_order must be an integer', undefined, false, true)],
  ]);
}

/**
 * Validate choice-group input.
 *
 * @param {object} data
 * @param {{ partial?: boolean }} [options]
 * @returns {object} normalized choice-group fields
 * @throws {ApiError}
 */
export function validateChoiceGroupInput(data, { partial = false } = {}) {
  assertObject(data);

  return pick([
    ['name', field(data, 'name', partial, isNonEmptyString, 'name must be a non-empty string')],
    ['prompt_text', field(data, 'prompt_text', partial, isString, 'prompt_text must be a string', undefined, true, true)],
    ['is_active', field(data, 'is_active', partial, (v) => v === 0 || v === 1, 'is_active must be 0 or 1', 1)],
    ['sort_order', field(data, 'sort_order', partial, isInteger, 'sort_order must be an integer', undefined, false, true)],
  ]);
}

/**
 * Validate choice input.
 *
 * @param {object} data
 * @param {{ partial?: boolean }} [options]
 * @returns {{ label: string, value?: string, sort_order?: number }}
 * @throws {ApiError}
 */
export function validateChoiceInput(data, { partial = false } = {}) {
  assertObject(data);

  return pick([
    ['label', field(data, 'label', partial, isNonEmptyString, 'label must be a non-empty string')],
    ['value', field(data, 'value', partial, isString, 'value must be a string', '', true)],
    ['sort_order', field(data, 'sort_order', partial, isInteger, 'sort_order must be an integer', undefined, false, true)],
  ]);
}

/**
 * Validate time-reference input.
 *
 * @param {object} data
 * @param {{ partial?: boolean }} [options]
 * @returns {object} normalized time-reference fields
 * @throws {ApiError}
 */
export function validateTimeRefInput(data, { partial = false } = {}) {
  assertObject(data);

  return pick([
    ['name', field(data, 'name', partial, isNonEmptyString, 'name must be a non-empty string')],
    ['minutes', field(data, 'minutes', partial, isPositiveInteger, 'minutes must be a positive integer')],
    ['icon', field(data, 'icon', partial, isString, 'icon must be a string', '')],
    ['trip_id', field(data, 'trip_id', partial, (v) => isInteger(v) || isString(v), 'trip_id must be an integer or string', undefined, true, true)],
  ]);
}
