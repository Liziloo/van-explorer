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

import { ApiError } from '../app.js';

const now = () => new Date().toISOString();

/** app_settings key under which the theme JSON is stored. */
const THEME_KEY = 'theme';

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
