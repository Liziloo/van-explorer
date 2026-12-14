/**
 * choice_service.js — business logic for child choices and parent responses.
 *
 * All functions take the better-sqlite3 `db` handle as their first argument
 * so tests can inject an `:memory:` database.
 *
 * Conventions (see docs/spec-api.md, docs/spec-db.md §9):
 *   - Timestamps are ISO-8601 UTC strings.
 *   - Errors are `ApiError` instances (server/app.js) with typed status codes.
 *   - Choice state lives only on run_choice_states; parent edits never
 *     rewrite history.
 */

import { ApiError } from '../app.js';
import { findUserById } from '../repositories/user_repository.js';

const now = () => new Date().toISOString();

/**
 * Idempotently record a child's choice selection.
 *
 * 1. `client_mutation_id` is required (non-empty string).
 * 2. If a run_choice_states row already carries that mutation id, return it
 *    unchanged (resend idempotency — spec-api.md).
 * 3. The run_choice_groups row must belong to `runId` (404 otherwise) and be
 *    active (400 otherwise).
 * 4. The run_choices row must belong to `groupId` (400 otherwise).
 * 5. Upsert the state row: status → 'selected', selected_choice_id, user_id,
 *    selected_at, client_mutation_id.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {number} runId
 * @param {number} groupId
 * @param {number} userId
 * @param {{ run_choice_id: number, client_mutation_id: string }} payload
 * @returns {object} the updated run_choice_states row
 */
export function selectChoice(db, runId, groupId, userId, { run_choice_id, client_mutation_id } = {}) {
  if (typeof client_mutation_id !== 'string' || client_mutation_id.trim() === '') {
    throw ApiError.badRequest('client_mutation_id', 'required non-empty string');
  }

  const state = db.prepare('SELECT * FROM run_choice_states WHERE client_mutation_id = ?').get(client_mutation_id);
  if (state) return state;

  const group = db.prepare('SELECT * FROM run_choice_groups WHERE id = ?').get(groupId);
  if (!group || group.run_id !== runId) throw ApiError.notFound();
  if (group.is_active !== 1) throw ApiError.badRequest('group', 'not active');

  const choice = db.prepare('SELECT * FROM run_choices WHERE id = ?').get(run_choice_id);
  if (!choice || choice.group_id !== groupId) throw ApiError.badRequest('run_choice_id', 'not in group');

  const ts = now();
  const existing = db.prepare('SELECT id FROM run_choice_states WHERE run_id = ? AND group_id = ?').get(runId, groupId);
  if (existing) {
    db.prepare(`
      UPDATE run_choice_states
      SET selected_choice_id = ?, user_id = ?, status = 'selected', selected_at = ?, client_mutation_id = ?
      WHERE id = ?
    `).run(choice.id, userId, ts, client_mutation_id, existing.id);
  } else {
    db.prepare(`
      INSERT INTO run_choice_states (run_id, group_id, selected_choice_id, user_id, status, selected_at, client_mutation_id)
      VALUES (?, ?, ?, ?, 'selected', ?, ?)
    `).run(runId, groupId, choice.id, userId, ts, client_mutation_id);
  }

  return db.prepare('SELECT * FROM run_choice_states WHERE run_id = ? AND group_id = ?').get(runId, groupId);
}

/**
 * Parent response to a child's choice: status → 'responded', responded_at, response.
 *
 * The caller must be the run owner (trip_runs.user_id).
 *
 * @param {import('better-sqlite3').Database} db
 * @param {number} runId
 * @param {number} groupId
 * @param {number} userId
 * @param {{ response: string }} payload
 * @returns {object} the updated run_choice_states row
 */
export function respondToChoice(db, runId, groupId, userId, { response } = {}) {
  if (typeof response !== 'string' || response.trim() === '') {
    throw ApiError.badRequest('response', 'required non-empty string');
  }

  const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
  if (!run) throw ApiError.notFound();
  if (run.user_id !== userId) throw ApiError.forbidden('owner');

  const state = db.prepare('SELECT * FROM run_choice_states WHERE run_id = ? AND group_id = ?').get(runId, groupId);
  if (!state) throw ApiError.notFound();

  const ts = now();
  db.prepare(`
    UPDATE run_choice_states
    SET status = 'responded', responded_at = ?, response = ?
    WHERE id = ?
  `).run(ts, response, state.id);

  return db.prepare('SELECT * FROM run_choice_states WHERE id = ?').get(state.id);
}