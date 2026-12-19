/**
 * gps_source_routes.js — parent Shared GPS settings + lightweight position
 * polling endpoint.
 *
 * Mount with:
 *   import { createGpsSourceRouter } from './routes/gps_source_routes.js';
 *   app.use(createGpsSourceRouter(db));
 *
 * GET    /api/settings/gps-source              parent — current settings + webhook URL
 * PATCH  /api/settings/gps-source              parent — { mode: 'device'|'shared' }
 * POST   /api/settings/gps-source/rotate-token parent — rotate the webhook token
 * GET    /api/runs/active/position             auth   — cheap position snapshot
 */

import { Router } from 'express';
import { ApiError } from '../app.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import {
  getGpsSourceSettings,
  getGpsSourceMode,
  setGpsSourceMode,
  rotateGpsSourceToken,
  webhookPathFor,
} from '../services/gps_source_service.js';

function settingsPayload(settings) {
  return {
    mode: settings.mode,
    token: settings.token,
    webhook_path: webhookPathFor(settings.token),
    updated_at: settings.updatedAt,
  };
}

export function createGpsSourceRouter(db) {
  const router = Router();
  const { requireAuth, requireParent } = createAuthMiddleware(db);

  // ---------------------------------------------- GET /api/settings/gps-source
  router.get('/api/settings/gps-source', requireParent, (req, res, next) => {
    try {
      res.status(200).json(settingsPayload(getGpsSourceSettings(db)));
    } catch (err) { next(err); }
  });

  // -------------------------------------------- PATCH /api/settings/gps-source
  router.patch('/api/settings/gps-source', requireParent, (req, res, next) => {
    try {
      const mode = req.body?.mode;
      res.status(200).json(settingsPayload(setGpsSourceMode(db, mode)));
    } catch (err) { next(err); }
  });

  // ------------------------------- POST /api/settings/gps-source/rotate-token
  router.post('/api/settings/gps-source/rotate-token', requireParent, (req, res, next) => {
    try {
      res.status(200).json(settingsPayload(rotateGpsSourceToken(db)));
    } catch (err) { next(err); }
  });

  // ------------------------------------------ GET /api/runs/active/position
  // Cheap single-row read designed for 5 s shared-position polling.
  router.get('/api/runs/active/position', requireAuth, (req, res, next) => {
    try {
      const run = db.prepare(
        'SELECT id, status, last_lat, last_lng, last_gps_at, progress, cur_leg_id, cur_stop_id ' +
          "FROM trip_runs WHERE status IN ('active', 'paused') ORDER BY id DESC LIMIT 1",
      ).get();
      if (!run) throw ApiError.notFound();
      res.status(200).json({
        run_id: run.id,
        status: run.status,
        gps_source: getGpsSourceMode(db),
        last_lat: run.last_lat,
        last_lng: run.last_lng,
        last_gps_at: run.last_gps_at,
        progress: run.progress,
        cur_leg: run.cur_leg_id,
        cur_stop: run.cur_stop_id,
      });
    } catch (err) { next(err); }
  });

  return router;
}

export default createGpsSourceRouter;
