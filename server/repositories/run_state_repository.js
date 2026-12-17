import { ApiError } from '../app.js';
import { validateStopInput } from '../services/trip_validation.js';

const now = () => new Date().toISOString();

const RUN_STATUSES = ['active', 'paused', 'ended'];
const STOP_EDIT_ACTIONS = ['add', 'update', 'skip'];
// Fields a stops edit may set (run_stops columns that are safe to change live).
const STOP_EDITABLE_FIELDS = ['name', 'lat', 'lng', 'city', 'county', 'state', 'stop_type', 'description', 'sort_order'];

/**
 * Update a run's lifecycle state: status ('active' | 'paused' | 'ended',
 * stamping ended_at when ending), title, current leg/stop, plus optional
 * per-stop edits:
 *   { action: 'add',    stop_id, leg_id, ...fields }  → insert run_stops (def_id = null)
 *   { action: 'update', stop_id, ...fields }          → update run_stops fields
 *   { action: 'skip',   stop_id }                     → status = 'skipped'
 * All writes happen inside one transaction. Returns the updated trip_runs row.
 */
export function updateRunLifecycle(db, runId, callerId, payload = {}) {
  const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
  if (!run) throw ApiError.notFound();
  if (run.user_id !== callerId) throw ApiError.forbidden('owner');

  const p = payload && typeof payload === 'object' ? payload : {};

  if (p.status !== undefined && !RUN_STATUSES.includes(p.status)) {
    throw ApiError.badRequest('status', 'status must be active, paused, or ended');
  }
  if (p.title !== undefined && (typeof p.title !== 'string' || p.title.trim().length === 0)) {
    throw ApiError.badRequest('title', 'title must be a non-empty string');
  }
  if (p.stops !== undefined && !Array.isArray(p.stops)) {
    throw ApiError.badRequest('stops', 'stops must be an array');
  }

  const sets = [];
  const params = [];
  if (p.status !== undefined) {
    sets.push('status = ?');
    params.push(p.status);
    if (p.status === 'ended') { sets.push('ended_at = ?'); params.push(now()); }
  }
  if (p.title !== undefined) { sets.push('title = ?'); params.push(p.title); }
  if (Object.prototype.hasOwnProperty.call(p, 'cur_leg_id')) { sets.push('cur_leg_id = ?'); params.push(p.cur_leg_id); }
  if (Object.prototype.hasOwnProperty.call(p, 'cur_stop_id')) { sets.push('cur_stop_id = ?'); params.push(p.cur_stop_id); }

  return db.transaction(() => {
    if (sets.length > 0) {
      params.push(runId);
      db.prepare(`UPDATE trip_runs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    }

    for (const edit of p.stops ?? []) {
      if (!edit || typeof edit !== 'object' || !STOP_EDIT_ACTIONS.includes(edit.action)) {
        throw ApiError.badRequest('stops', `each edit needs an action of ${STOP_EDIT_ACTIONS.join(' | ')}`);
      }
      if (edit.action !== 'add' && (!Number.isInteger(edit.stop_id) || edit.stop_id <= 0)) {
        throw ApiError.badRequest('stops', 'stop_id is required for update/skip edits');
      }
      if (edit.action === 'add' && (edit.leg_id === undefined || edit.name === undefined || edit.lat === undefined || edit.lng === undefined)) {
        throw ApiError.badRequest('stops', 'add requires leg_id, name, lat, lng');
      }

      if (edit.action === 'skip') {
        const info = db.prepare(
          "UPDATE run_stops SET status = 'skipped' WHERE id = ? AND run_id = ?"
        ).run(edit.stop_id, runId);
        if (info.changes === 0) throw ApiError.notFound();
        continue;
      }

      if (edit.action === 'add') {
        const runLeg = db.prepare('SELECT id FROM run_legs WHERE id = ? AND run_id = ?').get(edit.leg_id, runId);
        if (!runLeg) throw ApiError.badRequest('leg_id', 'leg_id does not belong to this run');

        const input = { name: edit.name, lat: edit.lat, lng: edit.lng };
        for (const f of ['city', 'county', 'state', 'stop_type', 'description', 'sort_order']) {
          if (Object.prototype.hasOwnProperty.call(edit, f)) input[f] = edit[f];
        }
        const v = validateStopInput(input);
        db.prepare(
          "INSERT INTO run_stops (description, run_id, leg_id, def_id, name, lat, lng, city, county, state, stop_type, sort_order, status) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'planned')"
        ).run(v.description, runId, edit.leg_id, v.name, v.lat, v.lng, v.city ?? null, v.county ?? null, v.state ?? null, v.stop_type ?? null, v.sort_order ?? 0);
        continue;
      }

      // action === 'update'
      const partialInput = {};
      for (const f of STOP_EDITABLE_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(edit, f)) partialInput[f] = edit[f];
      }
      if (Object.keys(partialInput).length === 0) continue;
      const v = validateStopInput(partialInput, { partial: true });
      const upd = [];
      const up = [];
      for (const f of STOP_EDITABLE_FIELDS) {
        if (v[f] !== undefined) { upd.push(`${f} = ?`); up.push(v[f]); }
      }
      if (upd.length === 0) continue;
      up.push(edit.stop_id, runId);
      const info = db.prepare(`UPDATE run_stops SET ${upd.join(', ')} WHERE id = ? AND run_id = ?`).run(...up);
      if (info.changes === 0) throw ApiError.notFound();
    }

    return db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
  })();
}

/**
 * Update a run's live state fields: last_lat / last_lng (both finite numbers),
 * progress (0..1), and optionally last_gps_at (ISO string), cur_leg, cur_stop.
 * If trip_runs.last_gps_at already exists and is >= the incoming last_gps_at,
 * the coordinate/GPS update is treated as stale and ignored (newer GPS data is
 * never overwritten by older data). Returns the updated state fields.
 */
export function updateRunState(db, runId, payload = {}) {
  const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
  if (!run) throw ApiError.notFound();

  const p = payload && typeof payload === 'object' ? payload : {};

  if (p.last_lat !== undefined && !Number.isFinite(p.last_lat)) {
    throw ApiError.badRequest('last_lat', 'last_lat must be a finite number');
  }
  if (p.last_lng !== undefined && !Number.isFinite(p.last_lng)) {
    throw ApiError.badRequest('last_lng', 'last_lng must be a finite number');
  }
  if (p.progress !== undefined && (!Number.isFinite(p.progress) || p.progress < 0 || p.progress > 1)) {
    throw ApiError.badRequest('progress', 'progress must be a number in [0, 1]');
  }
  if (p.last_gps_at !== undefined && (typeof p.last_gps_at !== 'string' || p.last_gps_at.trim().length === 0)) {
    throw ApiError.badRequest('last_gps_at', 'last_gps_at must be a non-empty string');
  }
  if (Object.prototype.hasOwnProperty.call(p, 'cur_leg') && p.cur_leg !== null) {
    const ok = Number.isInteger(p.cur_leg)
      && !!db.prepare('SELECT id FROM run_legs WHERE id = ? AND run_id = ?').get(p.cur_leg, runId);
    if (!ok) throw ApiError.badRequest('cur_leg', 'cur_leg must be a leg of this run');
  }
  if (Object.prototype.hasOwnProperty.call(p, 'cur_stop') && p.cur_stop !== null) {
    const ok = Number.isInteger(p.cur_stop)
      && !!db.prepare('SELECT id FROM run_stops WHERE id = ? AND run_id = ?').get(p.cur_stop, runId);
    if (!ok) throw ApiError.badRequest('cur_stop', 'cur_stop must be a stop of this run');
  }

  const sets = [];
  const params = [];
  if (p.progress !== undefined) { sets.push('progress = ?'); params.push(p.progress); }
  if (Object.prototype.hasOwnProperty.call(p, 'cur_leg')) { sets.push('cur_leg_id = ?'); params.push(p.cur_leg ?? null); }
  if (Object.prototype.hasOwnProperty.call(p, 'cur_stop')) { sets.push('cur_stop_id = ?'); params.push(p.cur_stop ?? null); }

  // Coordinate/GPS update, guarded against stale data: if the run already has a
  // last_gps_at that is >= the incoming one, ignore this (stale) update.
  const hasCoords = p.last_lat !== undefined || p.last_lng !== undefined;
  const hasGps = p.last_gps_at !== undefined;
  let gpsIgnored = false;
  if (hasCoords || hasGps) {
    if (run.last_gps_at !== null && p.last_gps_at !== undefined && run.last_gps_at >= p.last_gps_at) {
      gpsIgnored = true;
    } else {
      if (hasCoords) {
        sets.push('last_lat = ?');
        params.push(p.last_lat !== undefined ? p.last_lat : run.last_lat);
        sets.push('last_lng = ?');
        params.push(p.last_lng !== undefined ? p.last_lng : run.last_lng);
      }
      if (hasGps) { sets.push('last_gps_at = ?'); params.push(p.last_gps_at); }
    }
  }

  if (sets.length > 0) {
    params.push(runId);
    db.prepare(`UPDATE trip_runs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  }

  const fresh = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
  return {
    last_lat: fresh.last_lat,
    last_lng: fresh.last_lng,
    last_gps_at: fresh.last_gps_at,
    progress: fresh.progress,
    cur_leg: fresh.cur_leg_id,
    cur_stop: fresh.cur_stop_id,
    gps_ignored: gpsIgnored,
  };
}

/**
 * Record a POI discovery idempotently:
 *   - client_mutation_id is required (non-empty).
 *   - If the same client_mutation_id, or the same (run_id, poi_id), already
 *     exists in run_discoveries, the existing row is returned as-is.
 *   - Otherwise a new row is inserted and run_pois.status is set to
 *     'discovered', all inside one transaction.
 * Returns { id, ... } of the run_discoveries row.
 */
export function recordDiscovery(db, runId, userId, payload = {}) {
  const p = payload && typeof payload === 'object' ? payload : {};

  const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
  if (!run) throw ApiError.notFound();

  if (!p.client_mutation_id || typeof p.client_mutation_id !== 'string') {
    throw ApiError.badRequest('client_mutation_id', 'client_mutation_id is required and must be a non-empty string');
  }
  if (!Number.isInteger(p.run_poi_id) || p.run_poi_id <= 0) {
    throw ApiError.badRequest('run_poi_id', 'run_poi_id is required');
  }
  const poi = db.prepare('SELECT * FROM run_pois WHERE id = ? AND run_id = ?').get(p.run_poi_id, runId);
  if (!poi) throw ApiError.notFound();

  if (p.discovered_at !== undefined && (typeof p.discovered_at !== 'string' || p.discovered_at.trim().length === 0)) {
    throw ApiError.badRequest('discovered_at', 'discovered_at must be a non-empty string');
  }
  if (p.note !== undefined && p.note !== null && typeof p.note !== 'string') {
    throw ApiError.badRequest('note', 'note must be a string');
  }

  // Idempotency: same client_mutation_id or same (run_id, poi_id).
  const existing = db.prepare(
    'SELECT * FROM run_discoveries WHERE (client_mutation_id IS ? OR (run_id = ? AND poi_id = ?)) LIMIT 1'
  ).get(p.client_mutation_id, runId, p.run_poi_id);
  if (existing) return existing;

  return db.transaction(() => {
    db.prepare(
      'INSERT INTO run_discoveries (run_id, poi_id, user_id, discovered_at, note, client_mutation_id) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(runId, p.run_poi_id, userId, p.discovered_at ?? now(), p.note ?? null, p.client_mutation_id);
    db.prepare("UPDATE run_pois SET status = 'discovered' WHERE id = ? AND run_id = ?").run(p.run_poi_id, runId);
    return db.prepare('SELECT * FROM run_discoveries WHERE id = ?').get(
      db.prepare('SELECT last_insert_rowid() AS id').get().id
    );
  })();
}