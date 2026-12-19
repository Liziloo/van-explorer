/**
 * gps_source_service.js — shared GPS source settings, token management, and
 * OwnTracks webhook location ingestion.
 *
 * The settings live in app_settings under the `gps_source` key as JSON:
 *   { "mode": "device" | "shared", "token": "<64 hex>",
 *     "token_created_at": "<ISO>", "updated_at": "<ISO>" }
 *
 * No schema migration: app_settings already exists (0003_settings.sql).
 *
 * Conventions (see server/services/theme_service.js):
 *   - All functions take the better-sqlite3 `db` handle as their first
 *     argument so tests can inject an `:memory:` database.
 *   - Timestamps are ISO-8601 UTC strings.
 *   - Errors are `ApiError` instances (server/app.js) with typed status codes.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../app.js';
import { decodePolyline } from './route_service.js';
import { updateRunState } from '../repositories/run_state_repository.js';
import { haversineMeters } from '../../shared/geo_utils.js';

const now = () => new Date().toISOString();

/** app_settings key under which the shared GPS source JSON is stored. */
export const GPS_SOURCE_KEY = 'gps_source';

export const GPS_SOURCE_MODES = ['device', 'shared'];

/** Matches a lazily/rotated webhook token: 32 random bytes as 64 hex chars. */
const TOKEN_RE = /^[0-9a-f]{64}$/;

/** OwnTracks fixes with accuracy worse than this (metres) are ignored. */
const MAX_ACCEPTABLE_ACCURACY_M = 10000;

function generateToken() {
  return randomBytes(32).toString('hex');
}

function upsertSettings(db, settings) {
  db.prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
  `).run(GPS_SOURCE_KEY, JSON.stringify(settings), settings.updated_at);
}

function readStored(db) {
  const row = db.prepare('SELECT value_json, updated_at FROM app_settings WHERE key = ?').get(GPS_SOURCE_KEY);
  if (!row) return { stored: null, rowUpdatedAt: null };
  let stored = null;
  try {
    const parsed = JSON.parse(row.value_json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed;
  } catch {
    stored = null;
  }
  return { stored, rowUpdatedAt: row.updated_at ?? null };
}

function toSettings(stored, fallbackUpdatedAt) {
  const mode = stored?.mode === 'shared' ? 'shared' : 'device';
  const token = typeof stored?.token === 'string' ? stored.token : '';
  const tokenCreatedAt = typeof stored?.token_created_at === 'string' ? stored.token_created_at : null;
  const updatedAt = typeof stored?.updated_at === 'string'
    ? stored.updated_at
    : fallbackUpdatedAt;
  return { mode, token, tokenCreatedAt, updatedAt };
}

/**
 * Read the shared GPS source settings from app_settings.
 * Lazily generates and persists a webhook token on first read (or when the
 * stored token is missing/invalid).
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {{ mode: 'device'|'shared', token: string, tokenCreatedAt: string, updatedAt: string }}
 */
export function getGpsSourceSettings(db) {
  const { stored, rowUpdatedAt } = readStored(db);
  const current = toSettings(stored, rowUpdatedAt);

  if (TOKEN_RE.test(current.token)) {
    return current;
  }

  const ts = now();
  const persisted = {
    mode: current.mode,
    token: generateToken(),
    token_created_at: current.tokenCreatedAt ?? ts,
    updated_at: ts,
  };
  upsertSettings(db, persisted);
  return toSettings(persisted, ts);
}

/**
 * Cheap read of the current GPS source mode (no lazy token creation).
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {'device'|'shared'}
 */
export function getGpsSourceMode(db) {
  const { stored } = readStored(db);
  return stored?.mode === 'shared' ? 'shared' : 'device';
}

/**
 * Validate and persist the GPS source mode.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {unknown} mode
 * @returns {{ mode: 'device'|'shared', token: string, tokenCreatedAt: string, updatedAt: string }}
 * @throws {ApiError} 400 invalid, field 'mode'
 */
export function setGpsSourceMode(db, mode) {
  if (!GPS_SOURCE_MODES.includes(mode)) {
    throw ApiError.badRequest('mode', "mode must be 'device' or 'shared'");
  }
  const current = getGpsSourceSettings(db);
  const ts = now();
  const persisted = {
    mode,
    token: current.token,
    token_created_at: current.tokenCreatedAt,
    updated_at: ts,
  };
  upsertSettings(db, persisted);
  return toSettings(persisted, ts);
}

/**
 * Generate a fresh webhook token, invalidating the previous one.
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {{ mode: 'device'|'shared', token: string, tokenCreatedAt: string, updatedAt: string }}
 */
export function rotateGpsSourceToken(db) {
  const current = getGpsSourceSettings(db);
  const ts = now();
  const persisted = {
    mode: current.mode,
    token: generateToken(),
    token_created_at: ts,
    updated_at: ts,
  };
  upsertSettings(db, persisted);
  return toSettings(persisted, ts);
}

/**
 * Constant-time verification of a presented webhook token.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {unknown} presented
 * @returns {boolean}
 */
export function verifyGpsSourceToken(db, presented) {
  if (typeof presented !== 'string' || presented.length === 0) return false;
  const { token } = getGpsSourceSettings(db);
  if (typeof token !== 'string' || token.length === 0) return false;
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(token, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Full webhook path for a token (never log or expose publicly). */
export function webhookPathFor(token) {
  return `/api/hooks/owntracks/${token}`;
}

/**
 * Compute progress / current leg / current stop from a run's route geometry,
 * mirroring the client (see src/main.js handleLocationUpdate and
 * src/services/route_progress.js computeLegMetrics / legIndexForProgress).
 *
 * Returns null when the run has no usable route geometry.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {object} run trip_runs row (needs id and route_geom)
 * @param {number} lat
 * @param {number} lng
 * @returns {{ progress: number, cur_leg: number|null, cur_stop: number|null } | null}
 */
export function computeRunProgress(db, run, lat, lng) {
  const geom = run?.route_geom;
  if (typeof geom !== 'string' || geom.length === 0) return null;

  let points;
  try {
    points = decodePolyline(geom);
  } catch {
    return null;
  }
  if (!Array.isArray(points) || points.length === 0) return null;

  // decodePolyline returns [lng, lat] pairs.
  let nearestIdx = -1;
  let nearestDist = Infinity;
  for (let i = 0; i < points.length; i++) {
    const [ptLng, ptLat] = points[i];
    const d = haversineMeters(lat, lng, ptLat, ptLng);
    if (Number.isFinite(d) && d < nearestDist) {
      nearestDist = d;
      nearestIdx = i;
    }
  }
  if (nearestIdx < 0) return null;

  const progress = points.length > 1 ? nearestIdx / (points.length - 1) : 0;

  const legs = db
    .prepare('SELECT * FROM run_legs WHERE run_id = ? ORDER BY sort_order, id')
    .all(run.id);
  if (legs.length === 0) return { progress, cur_leg: null, cur_stop: null };

  const findNearestFrom = (latValue, lngValue, startIdx) => {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = startIdx; i < points.length; i++) {
      const [ptLng, ptLat] = points[i];
      const d = haversineMeters(latValue, lngValue, ptLat, ptLng);
      if (Number.isFinite(d) && d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const ranges = [];
  let legStartIdx = 0;
  for (const leg of legs) {
    const stops = db
      .prepare(
        "SELECT * FROM run_stops WHERE leg_id = ? AND status != 'skipped' ORDER BY sort_order, id",
      )
      .all(leg.id);
    const endStop = stops.length > 0 ? stops[stops.length - 1] : null;
    let endIdx = points.length - 1;
    if (endStop && Number.isFinite(endStop.lat) && Number.isFinite(endStop.lng)) {
      const matchIdx = findNearestFrom(endStop.lat, endStop.lng, legStartIdx);
      if (matchIdx >= 0) endIdx = matchIdx;
    }
    if (endIdx < legStartIdx) endIdx = legStartIdx;
    ranges.push({ leg, startIdx: legStartIdx, endIdx, endStop });
    legStartIdx = endIdx;
  }

  // Mirror legIndexForProgress: the first leg whose end index is beyond the
  // current route index; the final leg owns the end of the route.
  let chosen = ranges.find((range) => nearestIdx < range.endIdx);
  if (!chosen) chosen = ranges[ranges.length - 1];

  if (!chosen || !chosen.endStop) {
    return { progress, cur_leg: null, cur_stop: null };
  }
  return { progress, cur_leg: chosen.leg.id, cur_stop: chosen.endStop.id };
}

/**
 * Apply an OwnTracks HTTP-mode payload to the active/paused run.
 *
 * Only `_type: 'location'` messages with valid coordinates/timestamp/accuracy
 * are applied. Always returns a plain result object (never throws for bad
 * payload values) so the webhook can answer 200 [] and stop OwnTracks retries.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {object} body parsed JSON request body
 * @returns {{ accepted: boolean, reason?: string, runId?: number, gps_ignored?: boolean }}
 */
export function applyOwnTracksLocation(db, body) {
  const p = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  if (p._type !== 'location') {
    return { accepted: false, reason: 'ignored_type' };
  }

  const lat = p.lat;
  const lon = p.lon;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { accepted: false, reason: 'invalid_payload' };
  }
  if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    return { accepted: false, reason: 'invalid_payload' };
  }

  // OwnTracks `tst` is epoch seconds.
  const tst = p.tst;
  if (typeof tst !== 'number' || !Number.isFinite(tst) || tst <= 0) {
    return { accepted: false, reason: 'invalid_payload' };
  }
  const gpsAtMs = tst * 1000;
  if (!Number.isFinite(new Date(gpsAtMs).getTime())) {
    return { accepted: false, reason: 'invalid_payload' };
  }
  const lastGpsAt = new Date(gpsAtMs).toISOString();

  // Optional accuracy gate, matching the client's 10 000 m limit.
  if (typeof p.acc === 'number' && Number.isFinite(p.acc)) {
    if (p.acc > MAX_ACCEPTABLE_ACCURACY_M || p.acc < 0) {
      return { accepted: false, reason: 'invalid_payload' };
    }
  }

  const run = db
    .prepare("SELECT * FROM trip_runs WHERE status IN ('active', 'paused') ORDER BY id DESC LIMIT 1")
    .get();
  if (!run) {
    return { accepted: false, reason: 'no_active_run' };
  }

  // The stale guard in updateRunState is the single authority for older
  // timestamps. Derive progress/leg only when the position will be applied.
  const stale = run.last_gps_at !== null && run.last_gps_at >= lastGpsAt;
  const payload = { last_lat: lat, last_lng: lon, last_gps_at: lastGpsAt };
  if (!stale) {
    const derived = computeRunProgress(db, run, lat, lon);
    if (derived) {
      payload.progress = derived.progress;
      payload.cur_leg = derived.cur_leg;
      payload.cur_stop = derived.cur_stop;
    }
  }

  const result = updateRunState(db, run.id, payload);
  return { accepted: true, runId: run.id, gps_ignored: result.gps_ignored === true };
}

export default {
  GPS_SOURCE_KEY,
  GPS_SOURCE_MODES,
  getGpsSourceSettings,
  getGpsSourceMode,
  setGpsSourceMode,
  rotateGpsSourceToken,
  verifyGpsSourceToken,
  webhookPathFor,
  computeRunProgress,
  applyOwnTracksLocation,
};
