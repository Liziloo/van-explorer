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
import { createRouteService } from '../services/route_service.js';
import { getGpsSourceMode } from '../services/gps_source_service.js';

const ROUTE_COOLDOWN_MS = 5 * 60 * 1000;

/** Shape the route response fields from a trip_runs row. */
function routePayload(run, frozen) {
  return {
    route_geom: run.route_geom ?? null,
    route_dist_m: run.route_dist_m ?? null,
    route_dur_s: run.route_dur_s ?? null,
    route_ver: run.route_ver,
    frozen,
  };
}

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
 * @param {{ routeService?: { computeRoute: Function } }} [options]
 * @returns {import('express').Router}
 */
export function createRunRouter(db, { routeService } = {}) {
  const router = Router();
  const { requireAuth, requireParent } = createAuthMiddleware(db);
  const routes = routeService ?? createRouteService(db);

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
      res.json({ ...run, gps_source: getGpsSourceMode(db) });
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
      let payload = req.body ?? {};
      // Defense in depth: in shared GPS mode, non-parent callers may not write
      // the run position (only derived progress/leg/stop fields).
      if (getGpsSourceMode(db) === 'shared' && req.user.role !== 'parent') {
        const { last_lat, last_lng, last_gps_at, ...rest } = payload;
        payload = rest;
      }
      const state = updateRunState(db, id, payload);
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

  // ---------------------------------------------------------- POST /api/runs/:id/route
  router.post('/api/runs/:id/route', requireAuth, async (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) { return next(err); }

    const { lat, lng, force } = req.body ?? {};

    // Validate coordinates before any run/provider work.
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return next(ApiError.badRequest('lat', 'lat/lng must be finite numbers'));
    }
    if (lat < -90 || lat > 90) return next(ApiError.badRequest('lat', 'lat must be between -90 and 90'));
    if (lng < -180 || lng > 180) return next(ApiError.badRequest('lng', 'lng must be between -180 and 180'));

    // Only a parent may force a recompute inside the cooldown window.
    const isForce = force === true;
    if (isForce && req.user.role !== 'parent') {
      return next(ApiError.forbidden('role'));
    }

    try {
      const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(id);
      if (!run) throw ApiError.notFound();

      // Frozen runs never recompute.
      if (run.status !== 'active') {
        return res.json(routePayload(run, true));
      }

      // Cooldown: keep serving the stored route for 5 minutes after the
      // last successful compute unless a parent forces a recompute.
      if (run.route_geom && !isForce && run.route_updated_at) {
        const updatedAt = Date.parse(run.route_updated_at);
        if (Number.isFinite(updatedAt) && Date.now() - updatedAt < ROUTE_COOLDOWN_MS) {
          return res.json(routePayload(run, true));
        }
      }

      // Remaining stops (planned/active), in journey order.
      const remainingStops = db.prepare(
        'SELECT s.id, s.leg_id, s.lat, s.lng FROM run_stops s ' +
          'JOIN run_legs l ON l.id = s.leg_id ' +
          "WHERE s.run_id = ? AND s.status IN ('planned', 'active') " +
          'ORDER BY l.sort_order, l.id, s.sort_order, s.id',
      ).all(id);

      const firstStop = remainingStops[0];
      const legId = firstStop?.leg_id ?? run.cur_leg_id ?? null;
      const segmentId = run.cur_stop_id ?? firstStop?.id ?? run.route_ver;

      let result;
      try {
        result = await routes.computeRoute(
          id,
          legId,
          segmentId,
          req.user.user_id,
          { lat, lng },
          remainingStops,
        );
      } catch (err) {
        // Non-provider failures (e.g. owner/validation from the service)
        // propagate; provider failures fall back to the stored route.
        const isProviderError =
          !(err instanceof ApiError) || err.status === 502 || err.status === 503;
        if (!isProviderError) return next(err);
        // Provider failure: preserve any existing stored route untouched.
        if (run.route_geom) {
          return res.json(routePayload(run, true));
        }
        // No prior route to fall back on: surface unavailability. Preserve
        // a 503 from the provider; otherwise map to 503.
        if (err instanceof ApiError && err.status === 503) return next(err);
        return next(new ApiError(503, 'routing_unavailable'));
      }

      const geom = result.geom ?? result.route_geom;
      const distM = result.dist_m ?? result.route_dist_m;
      const durS = result.dur_s ?? result.route_dur_s;
      const updatedAt = new Date().toISOString();
      const nextVer = (run.route_ver ?? 0) + 1;

      db.prepare(
        'UPDATE trip_runs SET route_geom = ?, route_dist_m = ?, route_dur_s = ?, ' +
          'route_ver = ?, route_updated_at = ? WHERE id = ?',
      ).run(geom, distM, durS, nextVer, updatedAt, id);

      return res.json({
        route_geom: geom,
        route_dist_m: distM,
        route_dur_s: durS,
        route_ver: nextVer,
        frozen: false,
      });
    } catch (err) { return next(err); }
  });

  return router;
}

export default createRunRouter;
