/**
 * location_source.js — pure helpers for shared-GPS following (no DOM).
 *
 * Shared GPS mode: a parent phone (in-app beacon or OwnTracks webhook) writes
 * the run position (trip_runs.last_lat/last_lng/last_gps_at); child devices
 * follow that shared fix instead of their own local GPS when it is fresh.
 *
 * Constants:
 *   SHARED_POSITION_POLL_MS — lightweight position poll interval (5 s)
 *   MAX_SHARED_FIX_AGE_MS   — fixes older than this are treated as stale
 */

export const SHARED_POSITION_POLL_MS = 5000;
export const MAX_SHARED_FIX_AGE_MS = 120000;
// Small clock-skew allowance for timestamps that appear slightly in the future.
const MAX_FUTURE_SKEW_MS = 60000;

function parseTimestamp(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
        const ms = Date.parse(value);
        return Number.isFinite(ms) ? ms : null;
    }
    return null;
}

function isFreshTimestamp(timestamp, now) {
    if (timestamp === null) return false;
    if (timestamp - now > MAX_FUTURE_SKEW_MS) return false;
    if (now - timestamp > MAX_SHARED_FIX_AGE_MS) return false;
    return true;
}

function validCoordinate(latitude, longitude) {
    if (typeof latitude !== 'number' || !Number.isFinite(latitude)) return false;
    if (typeof longitude !== 'number' || !Number.isFinite(longitude)) return false;
    if (latitude < -90 || latitude > 90) return false;
    if (longitude < -180 || longitude > 180) return false;
    return true;
}

/**
 * Accepts the /api/runs/active/position payload (or a run object with last_*
 * fields, or an already-normalized sharedFix). Returns
 * `{ latitude, longitude, timestamp, source: 'shared' }` or null when missing,
 * invalid, stale (> MAX_SHARED_FIX_AGE_MS) or future-skewed (> 60 s ahead).
 *
 * @param {object|null|undefined} source
 * @param {number} [now]
 * @returns {{ latitude: number, longitude: number, timestamp: number, source: 'shared' } | null}
 */
export function normalizeSharedFix(source, now = Date.now()) {
    if (!source || typeof source !== 'object') return null;
    const latitude = source.last_lat ?? source.latitude;
    const longitude = source.last_lng ?? source.longitude;
    if (!validCoordinate(latitude, longitude)) return null;
    const rawTimestamp = source.last_gps_at ?? source.timestamp;
    const timestamp = parseTimestamp(rawTimestamp);
    if (timestamp === null || !isFreshTimestamp(timestamp, now)) return null;
    return { latitude, longitude, timestamp, source: 'shared' };
}

/** True when a local/shared fix is valid and inside the freshness window. */
function isFreshFix(fix, now) {
    if (!fix || typeof fix !== 'object') return false;
    const latitude = fix.latitude ?? fix.last_lat;
    const longitude = fix.longitude ?? fix.last_lng;
    if (!validCoordinate(latitude, longitude)) return false;
    const timestamp = parseTimestamp(fix.timestamp ?? fix.last_gps_at);
    return timestamp !== null && isFreshTimestamp(timestamp, now);
}

/**
 * Decide the active location source for a device.
 *
 * Returns 'shared' | 'local' | 'none':
 *   - 'shared' when gpsSource === 'shared', not demo, sharedFix is fresh, and
 *     this is not a parent beacon with a fresh local fix
 *   - otherwise 'local' when localFix is fresh, otherwise 'none'
 *
 * @param {{
 *   gpsSource?: 'device'|'shared',
 *   sharedFix?: object|null,
 *   localFix?: object|null,
 *   isParent?: boolean,
 *   isDemo?: boolean,
 *   now?: number,
 * }} [options]
 * @returns {'shared'|'local'|'none'}
 */
export function resolveActiveSource({
    gpsSource,
    sharedFix,
    localFix,
    isParent = false,
    isDemo = false,
    now = Date.now(),
} = {}) {
    if (isDemo) return 'none';
    const sharedFresh = isFreshFix(sharedFix, now);
    const localFresh = isFreshFix(localFix, now);
    if (gpsSource === 'shared' && sharedFresh) {
        // A parent device with a fresh local fix acts as the beacon: its own
        // GPS *is* the shared source, so it keeps using the local fix.
        if (isParent && localFresh) return 'local';
        return 'shared';
    }
    if (localFresh) return 'local';
    return 'none';
}
