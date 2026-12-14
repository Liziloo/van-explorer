import { ApiError } from '../app.js';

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
        db.prepare(
          "INSERT INTO run_stops (description, run_id, leg_id, def_id, name, lat, lng, city, county, state, stop_type, sort_order, status) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'planned')"
        ).run(edit.description ?? '', runId, edit.leg_id, edit.name, edit.lat, edit.lng, edit.city ?? null, edit.county ?? null, edit.state ?? null, edit.stop_type ?? null, edit.sort_order ?? 0);
        continue;
      }

      // action === 'update'
      const upd = [];
      const up = [];
      for (const f of STOP_EDITABLE_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(edit, f)) { upd.push(`${f} = ?`); up.push(edit[f]); }
      }
      if (upd.length === 0) continue;
      up.push(edit.stop_id, runId);
      const info = db.prepare(`UPDATE run_stops SET ${upd.join(', ')} WHERE id = ? AND run_id = ?`).run(...up);
      if (info.changes === 0) throw ApiError.notFound();
    }

    return db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
  })();
}