/**
 * trip_routes.js — trip-definition CRUD routes (trips, legs, stops, POIs).
 *
 * Mount with:
 *   import { createTripRouter } from './routes/trip_routes.js';
 *   app.use(createTripRouter(db));
 */

import { Router } from 'express';
import { ApiError } from '../app.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import {
  listTrips,
  createTrip,
  updateTrip,
  deleteTrip,
  assertTripOwner,
  listLegsByTrip,
  createLeg,
  updateLeg,
  deleteLeg,
  listStopsByLeg,
  createStop,
  updateStop,
  deleteStop,
  listPoisByLeg,
  createPoi,
  updatePoi,
  deletePoi,
} from '../repositories/trip_repository.js';
import {
  getHydratedTrip,
  duplicateTrip,
} from '../repositories/trip_content_repository.js';
import { createGeocodeService } from '../services/geocode_service.js';
import { collectTripImageFiles, removeImageFiles } from '../services/image_service.js';
import config from '../config.js';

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
 * Build the trip router.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {{ geocodeService?: { searchAddress: (query: string) => Promise<Array<object>>, suggestAddress: (query: string) => Promise<Array<object>> }, uploadDir?: string }} [options]
 * @returns {import('express').Router}
 */
export function createTripRouter(db, { geocodeService, uploadDir } = {}) {
  const router = Router();
  const { requireAuth, requireParent } = createAuthMiddleware(db);
  const geocode = geocodeService ?? createGeocodeService();

  // ---------------------------------------------------------- GET /api/geocode
  // Parent-only address search (server-side Nominatim via geocode service).
  router.get('/api/geocode', requireParent, async (req, res, next) => {
    try {
      const q = req.query.q;
      if (typeof q !== 'string' || q.trim().length === 0) {
        return next(ApiError.badRequest('q', 'q must be a non-empty string'));
      }
      const results = await geocode.searchAddress(q);
      res.status(200).json({ results });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------- GET /api/geocode/suggest
  // Parent-only type-ahead address suggestions (server-side Photon via geocode service).
  router.get('/api/geocode/suggest', requireParent, async (req, res, next) => {
    try {
      const q = req.query.q;
      if (typeof q !== 'string' || q.trim().length === 0) {
        return next(ApiError.badRequest('q', 'q must be a non-empty string'));
      }
      const results = await geocode.suggestAddress(q);
      res.status(200).json({ results });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------------ Trips

  // ------------------------------------------------------------- GET /api/trips
  router.get('/api/trips', requireAuth, (req, res, next) => {
    try {
      const trips = listTrips(db);
      res.json(trips);
    } catch (err) {
      next(err);
    }
  });

  // ----------------------------------------------------------- GET /api/trips/:id
  router.get('/api/trips/:id', requireAuth, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) {
      return next(err);
    }
    try {
      const trip = getHydratedTrip(db, id);
      res.json(trip);
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------ POST /api/trips
  router.post('/api/trips', requireParent, (req, res, next) => {
    try {
      const trip = createTrip(db, req.user.user_id, req.body ?? {});
      res.status(201).json({ trip_id: trip.id });
    } catch (err) {
      next(err);
    }
  });

  // --------------------------------------------------------- PATCH /api/trips/:id
  router.patch('/api/trips/:id', requireParent, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) {
      return next(err);
    }
    try {
      const trip = updateTrip(db, id, req.user.user_id, req.body ?? {});
      res.json(trip);
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------- DELETE /api/trips/:id
  router.delete('/api/trips/:id', requireParent, async (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) {
      return next(err);
    }
    try {
      // Capture the image filenames before the delete cascades the rows.
      const files = collectTripImageFiles(db, id);
      deleteTrip(db, id, req.user.user_id);
      try {
        await removeImageFiles(uploadDir ?? config.uploadDir, files);
      } catch {
        // Best-effort cleanup: a filesystem error must not fail the delete.
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------ POST /api/trips/:id/duplicate
  router.post('/api/trips/:id/duplicate', requireParent, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) {
      return next(err);
    }
    try {
      const original = assertTripOwner(db, id, req.user.user_id);
      const name = (typeof req.body?.name === 'string' && req.body.name !== '')
        ? req.body.name
        : `${original.name} (Copy)`;
      const newId = duplicateTrip(db, id, req.user.user_id, name);
      res.status(201).json({ trip_id: newId });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------------- Legs

  // -------------------------------------------------------- GET /api/trips/:id/legs
  router.get('/api/trips/:id/legs', requireParent, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
      assertTripOwner(db, id, req.user.user_id);
    } catch (err) {
      return next(err);
    }
    try {
      const legs = listLegsByTrip(db, id);
      res.json(legs);
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------- POST /api/trips/:id/legs
  router.post('/api/trips/:id/legs', requireParent, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) {
      return next(err);
    }
    try {
      const leg = createLeg(db, id, req.user.user_id, req.body ?? {});
      res.status(201).json({ leg_id: leg.id });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------ PATCH /api/legs/:legId
  router.patch('/api/legs/:legId', requireParent, (req, res, next) => {
    let legId;
    try {
      legId = parseIdParam(req.params.legId, 'legId');
    } catch (err) {
      return next(err);
    }
    try {
      const leg = updateLeg(db, legId, req.user.user_id, req.body ?? {});
      res.json(leg);
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------- DELETE /api/legs/:legId
  router.delete('/api/legs/:legId', requireParent, (req, res, next) => {
    let legId;
    try {
      legId = parseIdParam(req.params.legId, 'legId');
    } catch (err) {
      return next(err);
    }
    try {
      deleteLeg(db, legId, req.user.user_id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------------- Stops

  // ------------------------------------------------------ GET /api/legs/:legId/stops
  router.get('/api/legs/:legId/stops', requireParent, (req, res, next) => {
    let legId;
    try {
      legId = parseIdParam(req.params.legId, 'legId');
      const leg = db.prepare('SELECT * FROM legs WHERE id = ?').get(legId);
      if (!leg) throw ApiError.notFound();
      assertTripOwner(db, leg.trip_id, req.user.user_id);
    } catch (err) {
      return next(err);
    }
    try {
      const stops = listStopsByLeg(db, legId);
      res.json(stops);
    } catch (err) {
      next(err);
    }
  });

  // ----------------------------------------------------- POST /api/legs/:legId/stops
  router.post('/api/legs/:legId/stops', requireParent, (req, res, next) => {
    let legId;
    try {
      legId = parseIdParam(req.params.legId, 'legId');
    } catch (err) {
      return next(err);
    }
    try {
      const stop = createStop(db, legId, req.user.user_id, req.body ?? {});
      res.status(201).json({ stop_id: stop.id });
    } catch (err) {
      next(err);
    }
  });

  // --------------------------------------------------------- PATCH /api/stops/:stopId
  router.patch('/api/stops/:stopId', requireParent, (req, res, next) => {
    let stopId;
    try {
      stopId = parseIdParam(req.params.stopId, 'stopId');
    } catch (err) {
      return next(err);
    }
    try {
      const stop = updateStop(db, stopId, req.user.user_id, req.body ?? {});
      res.json(stop);
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------- DELETE /api/stops/:stopId
  router.delete('/api/stops/:stopId', requireParent, (req, res, next) => {
    let stopId;
    try {
      stopId = parseIdParam(req.params.stopId, 'stopId');
    } catch (err) {
      return next(err);
    }
    try {
      deleteStop(db, stopId, req.user.user_id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------- POIs

  // ------------------------------------------------------- GET /api/legs/:legId/pois
  router.get('/api/legs/:legId/pois', requireParent, (req, res, next) => {
    let legId;
    try {
      legId = parseIdParam(req.params.legId, 'legId');
      const leg = db.prepare('SELECT * FROM legs WHERE id = ?').get(legId);
      if (!leg) throw ApiError.notFound();
      assertTripOwner(db, leg.trip_id, req.user.user_id);
    } catch (err) {
      return next(err);
    }
    try {
      const pois = listPoisByLeg(db, legId);
      res.json(pois);
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------- POST /api/trips/:id/pois
  router.post('/api/trips/:id/pois', requireParent, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) {
      return next(err);
    }
    try {
      const poi = createPoi(db, id, req.user.user_id, req.body ?? {});
      res.status(201).json({ poi_id: poi.id });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------------ PATCH /api/pois/:poiId
  router.patch('/api/pois/:poiId', requireParent, (req, res, next) => {
    let poiId;
    try {
      poiId = parseIdParam(req.params.poiId, 'poiId');
    } catch (err) {
      return next(err);
    }
    try {
      const poi = updatePoi(db, poiId, req.user.user_id, req.body ?? {});
      res.json(poi);
    } catch (err) {
      next(err);
    }
  });

  // --------------------------------------------------------- DELETE /api/pois/:poiId
  router.delete('/api/pois/:poiId', requireParent, (req, res, next) => {
    let poiId;
    try {
      poiId = parseIdParam(req.params.poiId, 'poiId');
    } catch (err) {
      return next(err);
    }
    try {
      deletePoi(db, poiId, req.user.user_id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export default createTripRouter;
