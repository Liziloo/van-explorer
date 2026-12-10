/**
 * trip_content_routes.js — trip-content CRUD routes
 * (choice groups, choices, time references).
 *
 * Mount with:
 *   import { createTripContentRouter } from './routes/trip_content_routes.js';
 *   app.use(createTripContentRouter(db));
 */

import { Router } from 'express';
import { ApiError } from '../app.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import {
  listChoiceGroupsByStop,
  createChoiceGroup,
  updateChoiceGroup,
  deleteChoiceGroup,
  listChoicesByGroup,
  createChoice,
  updateChoice,
  deleteChoice,
  listTimeReferences,
  createTimeReference,
  updateTimeReference,
  deleteTimeReference,
} from '../repositories/trip_content_repository.js';

/**
 * Parse a numeric route parameter as a positive integer.
 * Throws `ApiError.badRequest` if the value is not a positive integer.
 */
function parseIdParam(value, field) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw ApiError.badRequest(field, 'must be a positive integer');
  }
  return num;
}

export function createTripContentRouter(db) {
  const router = Router();
  const { requireAuth, requireParent } = createAuthMiddleware(db);

  // ----------------------------------------------------------- Choice groups

  router.get('/api/stops/:stopId/choice-groups', requireParent, (req, res, next) => {
    let stopId;
    try {
      stopId = parseIdParam(req.params.stopId, 'stopId');
    } catch (err) { return next(err); }
    try {
      res.json(listChoiceGroupsByStop(db, stopId));
    } catch (err) { next(err); }
  });

  router.post('/api/stops/:stopId/choice-groups', requireParent, (req, res, next) => {
    let stopId;
    try {
      stopId = parseIdParam(req.params.stopId, 'stopId');
    } catch (err) { return next(err); }
    try {
      const group = createChoiceGroup(db, stopId, req.user.user_id, req.body ?? {});
      res.status(201).json({ choice_group_id: group.id });
    } catch (err) { next(err); }
  });

  router.patch('/api/choice-groups/:choiceGroupId', requireParent, (req, res, next) => {
    let choiceGroupId;
    try {
      choiceGroupId = parseIdParam(req.params.choiceGroupId, 'choiceGroupId');
    } catch (err) { return next(err); }
    try {
      const group = updateChoiceGroup(db, choiceGroupId, req.user.user_id, req.body ?? {});
      res.json(group);
    } catch (err) { next(err); }
  });

  router.delete('/api/choice-groups/:choiceGroupId', requireParent, (req, res, next) => {
    let choiceGroupId;
    try {
      choiceGroupId = parseIdParam(req.params.choiceGroupId, 'choiceGroupId');
    } catch (err) { return next(err); }
    try {
      deleteChoiceGroup(db, choiceGroupId, req.user.user_id);
      res.json({ success: true });
    } catch (err) { next(err); }
  });

  // --------------------------------------------------------------- Choices

  router.get('/api/choice-groups/:choiceGroupId/choices', requireParent, (req, res, next) => {
    let choiceGroupId;
    try {
      choiceGroupId = parseIdParam(req.params.choiceGroupId, 'choiceGroupId');
    } catch (err) { return next(err); }
    try {
      res.json(listChoicesByGroup(db, choiceGroupId));
    } catch (err) { next(err); }
  });

  router.post('/api/choice-groups/:choiceGroupId/choices', requireParent, (req, res, next) => {
    let choiceGroupId;
    try {
      choiceGroupId = parseIdParam(req.params.choiceGroupId, 'choiceGroupId');
    } catch (err) { return next(err); }
    try {
      const choice = createChoice(db, choiceGroupId, req.user.user_id, req.body ?? {});
      res.status(201).json({ choice_id: choice.id });
    } catch (err) { next(err); }
  });

  router.patch('/api/choices/:choiceId', requireParent, (req, res, next) => {
    let choiceId;
    try {
      choiceId = parseIdParam(req.params.choiceId, 'choiceId');
    } catch (err) { return next(err); }
    try {
      const choice = updateChoice(db, choiceId, req.user.user_id, req.body ?? {});
      res.json(choice);
    } catch (err) { next(err); }
  });

  router.delete('/api/choices/:choiceId', requireParent, (req, res, next) => {
    let choiceId;
    try {
      choiceId = parseIdParam(req.params.choiceId, 'choiceId');
    } catch (err) { return next(err); }
    try {
      deleteChoice(db, choiceId, req.user.user_id);
      res.json({ success: true });
    } catch (err) { next(err); }
  });

  // ------------------------------------------------------ Time references

  router.get('/api/time-references', requireAuth, (req, res, next) => {
    let tripId = null;
    try {
      const raw = req.query.trip_id;
      if (raw !== undefined && raw !== '') {
        tripId = parseIdParam(raw, 'trip_id');
      }
    } catch (err) { return next(err); }
    try {
      res.json(listTimeReferences(db, tripId));
    } catch (err) { next(err); }
  });

  router.post('/api/time-references', requireParent, (req, res, next) => {
    try {
      const ref = createTimeReference(db, req.user.user_id, req.body ?? {});
      res.status(201).json({ time_reference_id: ref.id });
    } catch (err) { next(err); }
  });

  router.patch('/api/time-references/:timeReferenceId', requireParent, (req, res, next) => {
    let timeReferenceId;
    try {
      timeReferenceId = parseIdParam(req.params.timeReferenceId, 'timeReferenceId');
    } catch (err) { return next(err); }
    try {
      const ref = updateTimeReference(db, timeReferenceId, req.user.user_id, req.body ?? {});
      res.json(ref);
    } catch (err) { next(err); }
  });

  router.delete('/api/time-references/:timeReferenceId', requireParent, (req, res, next) => {
    let timeReferenceId;
    try {
      timeReferenceId = parseIdParam(req.params.timeReferenceId, 'timeReferenceId');
    } catch (err) { return next(err); }
    try {
      deleteTimeReference(db, timeReferenceId, req.user.user_id);
      res.json({ success: true });
    } catch (err) { next(err); }
  });

  return router;
}

export default createTripContentRouter;
