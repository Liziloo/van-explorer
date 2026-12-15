/**
 * theme_service.js — business logic for the app theme (kid-facing colors).
 *
 * The theme is persisted as JSON in app_settings under the `theme` key
 * (see server/db/migrations/0003_settings.sql), so a parent's choice
 * survives restarts and is shared by every client of the app.
 *
 * Conventions (see server/services/choice_service.js):
 *   - All functions take the better-sqlite3 `db` handle as their first
 *     argument so tests can inject an `:memory:` database.
 *   - Timestamps are ISO-8601 UTC strings.
 *   - Errors are `ApiError` instances (server/app.js) with typed status codes.
 */

import { randomUUID } from 'node:crypto';
import { ApiError } from '../app.js';

const now = () => new Date().toISOString();

/** app_settings key under which the theme JSON is stored. */
const THEME_KEY = 'theme';

/** app_settings key under which the custom themes JSON array is stored. */
const CUSTOM_THEMES_KEY = 'custom_themes';

/** Default (and first preset) theme: every color is a #rrggbb hex string. */
export const DEFAULT_THEME = {
  bgDark: '#3d348b',
  secondary: '#7678ed',
  accent: '#f7b801',
  accentWarm: '#f18701',
  danger: '#f35b04',
};

/** Theme fields, in DEFAULT_THEME order. Every theme carries all of them. */
const THEME_FIELDS = Object.keys(DEFAULT_THEME);

/**
 * Named, kid-friendly presets. Values are complete themes in the same shape
 * as DEFAULT_THEME; the first preset is the default itself.
 */
export const THEME_PRESETS = {
  'sunset-indigo': DEFAULT_THEME,
  'ocean-breeze': {
    bgDark: '#01497c',
    secondary: '#2a9d8f',
    accent: '#ffd60a',
    accentWarm: '#ff8500',
    danger: '#ef476f',
  },
  'forest-adventure': {
    bgDark: '#1b4332',
    secondary: '#40916c',
    accent: '#f4d35e',
    accentWarm: '#ee964b',
    danger: '#e63946',
  },
  'berry-blast': {
    bgDark: '#5a189a',
    secondary: '#9d4edd',
    accent: '#ffbe0b',
    accentWarm: '#fb5607',
    danger: '#ff006e',
  },
};

/** A valid theme color: '#' followed by exactly six hex digits (#rrggbb). */
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isHexColor(value) {
  return typeof value === 'string' && HEX_COLOR_RE.test(value);
}

/**
 * Validate a candidate theme in full: `input` must be an object carrying
 * every theme field as a #rrggbb hex string. The first offending field is
 * reported via ApiError.badRequest(field, message) (400 invalid).
 *
 * @returns {object} a clean theme with exactly the theme fields, in order
 */
function validateTheme(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw ApiError.badRequest('theme', 'required object with theme fields');
  }
  const theme = {};
  for (const field of THEME_FIELDS) {
    if (!isHexColor(input[field])) {
      throw ApiError.badRequest(field, 'required #rrggbb hex string');
    }
    theme[field] = input[field];
  }
  return theme;
}

/**
 * Read the saved theme from app_settings.
 *
 * Falls back to DEFAULT_THEME when nothing is saved yet. A stored value
 * that is malformed JSON, not a theme object, or carries an invalid color
 * for a field falls back per-field to the default, so callers always get a
 * complete, valid theme.
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {object} the current theme ({ bgDark, secondary, accent, accentWarm, danger })
 */
export function getTheme(db) {
  const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get(THEME_KEY);
  if (!row) return { ...DEFAULT_THEME };

  let stored;
  try {
    stored = JSON.parse(row.value_json);
  } catch {
    return { ...DEFAULT_THEME };
  }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return { ...DEFAULT_THEME };
  }

  const theme = { ...DEFAULT_THEME };
  for (const field of THEME_FIELDS) {
    if (isHexColor(stored[field])) theme[field] = stored[field];
  }
  return theme;
}

/**
 * Validate and persist a theme to app_settings (upsert on the `theme` key).
 *
 * @param {import('better-sqlite3').Database} db
 * @param {object} input theme whose every field must be a #rrggbb hex string
 * @returns {object} the saved theme
 * @throws {ApiError} 400 invalid, with `field` naming the offending color
 */
export function saveTheme(db, input) {
  const theme = validateTheme(input);

  db.prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
  `).run(THEME_KEY, JSON.stringify(theme), now());

  return theme;
}


/**
 * Read the custom themes from app_settings.
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {object[]} the stored custom themes, or [] if unset/unparseable
 */
export function listCustomThemes(db) {
  const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get(CUSTOM_THEMES_KEY);
  if (!row) return [];

  let stored;
  try {
    stored = JSON.parse(row.value_json);
  } catch {
    return [];
  }
  return Array.isArray(stored) ? stored : [];
}

/** Persist the custom themes array to app_settings (upsert). */
function saveCustomThemes(db, customThemes) {
  db.prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
  `).run(CUSTOM_THEMES_KEY, JSON.stringify(customThemes), now());
}

/**
 * Validate and create a custom theme, appending it to `custom_themes`.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {object} input { name, ...colors }; name must be 1-40 chars after
 *   trimming, each color a #rrggbb hex string (existing validation)
 * @returns {{ preset: object, customPresets: object[] }} the created preset
 *   ({ id, name, ...colors }) and the full updated custom themes list
 * @throws {ApiError} 400 invalid, with `field` naming the offending field
 */
export function createCustomTheme(db, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw ApiError.badRequest('name', 'required non-empty string (1-40 chars)');
  }
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 1 || name.length > 40) {
    throw ApiError.badRequest('name', 'required non-empty string (1-40 chars)');
  }

  const theme = validateTheme(input);

  const customPresets = listCustomThemes(db);
  let id;
  do {
    id = 'custom-' + randomUUID().slice(0, 8);
  } while (customPresets.some((preset) => preset && preset.id === id));

  const preset = { id, name, ...theme };
  const updated = [...customPresets, preset];
  saveCustomThemes(db, updated);

  return { preset, customPresets: updated };
}

/**
 * Delete a custom theme by id, persisting the removal.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {string} presetId the custom theme id to remove
 * @returns {object[]} the remaining custom themes
 * @throws {ApiError} 400 if presetId is a built-in preset, 404 if not found
 */
export function deleteCustomTheme(db, presetId) {
  if (Object.hasOwn(THEME_PRESETS, presetId)) {
    throw ApiError.badRequest('presetId', 'built-in presets cannot be deleted');
  }

  const customPresets = listCustomThemes(db);
  const updated = customPresets.filter((preset) => !preset || preset.id !== presetId);
  if (updated.length === customPresets.length) {
    throw ApiError.notFound();
  }

  saveCustomThemes(db, updated);
  return updated;
}
