/**
 * run_routes.js — active-run (trip_runs) routes: start a run, fetch the
 * hydrated active run, update lifecycle/state, and record POI discoveries.
 *
 * Mount with:
 *   import { createRunRouter } from './routes/run_routes.js';
 *   app.use(createRunRouter(db));
 */

import { Router } from 'express';
import { ApiError } from '../app.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import {
  createRunFromTrip,
  getActiveRunHydrated,
} from '../repositories/run_repository.js';
import {
  updateRunLifecycle,
  updateRunState,
  recordDiscovery,
} from '../repositories/run_state_repository.js';
import { selectChoice, respondToChoice } from '../services/choice_service.js';

/**
 * Parse a numeric route parameter as a positive integer.
 * Throws `ApiError.badRequest` if the value is not a positive integer.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {number}
 */
function parseIdParam(value, field) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw ApiError.badRequest(field, 'must be a positive integer');
  }
  return num;
}

/**
 * Build the run router.
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {import('express').Router}
 */
export function createRunRouter(db) {
  const router = Router();
  const { requireAuth, requireParent } = createAuthMiddleware(db);

  // -------------------------------------------------------- POST /api/trips/:id/runs
  router.post('/api/trips/:id/runs', requireParent, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) { return next(err); }
    try {
      const runId = createRunFromTrip(db, id, req.user.user_id, req.body?.title);
      res.status(201).json({ run_id: runId });
    } catch (err) { next(err); }
  });

  // ------------------------------------------------------------- GET /api/runs/active
  router.get('/api/runs/active', requireAuth, (req, res, next) => {
    try {
      const run = getActiveRunHydrated(db);
      if (!run) throw ApiError.notFound();
      res.json(run);
    } catch (err) { next(err); }
  });

  // --------------------------------------------------------------- PATCH /api/runs/:id
  router.patch('/api/runs/:id', requireParent, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) { return next(err); }
    try {
      const run = updateRunLifecycle(db, id, req.user.user_id, req.body ?? {});
      res.json(run);
    } catch (err) { next(err); }
  });

  // ---------------------------------------------------------- PATCH /api/runs/:id/state
  router.patch('/api/runs/:id/state', requireAuth, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) { return next(err); }
    try {
      const state = updateRunState(db, id, req.body ?? {});
      res.json(state);
    } catch (err) { next(err); }
  });

  // --------------------------------------------------- POST /api/runs/:id/discoveries
  router.post('/api/runs/:id/discoveries', requireAuth, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) { return next(err); }
    try {
      const existing = db.prepare(
        'SELECT id FROM run_discoveries WHERE client_mutation_id = ? LIMIT 1'
      ).get(req.body?.client_mutation_id);
      const row = recordDiscovery(db, id, req.user.user_id, req.body ?? {});
      res.status(existing ? 200 : 201).json(row);
    } catch (err) { next(err); }
  });

  // ------------------------------------ POST /api/runs/:id/choice-groups/:groupId/select
  router.post('/api/runs/:id/choice-groups/:groupId/select', requireAuth, (req, res, next) => {
    let id;
    let groupId;
    try {
      id = parseIdParam(req.params.id, 'id');
      groupId = parseIdParam(req.params.groupId, 'groupId');
    } catch (err) { return next(err); }
    try {
      const existing = db.prepare(
        'SELECT id FROM run_choice_states WHERE client_mutation_id = ? LIMIT 1'
      ).get(req.body?.client_mutation_id);
      const row = selectChoice(db, id, groupId, req.user.user_id, req.body ?? {});
      res.status(existing ? 200 : 201).json(row);
    } catch (err) { next(err); }
  });

  // ------------------------------------ POST /api/runs/:id/choice-groups/:groupId/respond
  router.post('/api/runs/:id/choice-groups/:groupId/respond', requireParent, (req, res, next) => {
    let id;
    let groupId;
    try {
      id = parseIdParam(req.params.id, 'id');
      groupId = parseIdParam(req.params.groupId, 'groupId');
    } catch (err) { return next(err); }
    try {
      const row = respondToChoice(db, id, groupId, req.user.user_id, req.body ?? {});
      res.json(row);
    } catch (err) { next(err); }
  });

  return router;
}

export default createRunRouter;
