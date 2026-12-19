/**
 * location_hook_routes.js — inbound location webhook (OwnTracks HTTP mode).
 *
 * Mount with:
 *   import { createLocationHookRouter } from './routes/location_hook_routes.js';
 *   app.use(createLocationHookRouter(db));
 *
 * POST /api/hooks/owntracks/:token — token in path, no session required.
 *   - Invalid/missing token            → 401 {"error":"unauthorized"}
 *   - Rate limited (per IP+token)      → 429 {"error":"rate_limited"}
 *   - Otherwise                         → 200 [] (accepted, ignored or no run)
 *
 * OwnTracks expects a JSON array of command objects; an empty array is valid
 * and lets the phone clear its spool. The token is never logged.
 */

import { Router } from 'express';
import { verifyGpsSourceToken, applyOwnTracksLocation } from '../services/gps_source_service.js';

const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 10 * 1000;

/**
 * Tiny in-memory fixed-window limiter keyed by an arbitrary string.
 * No new dependency; resets on restart.
 *
 * @returns {(key: string, now?: number) => boolean} true when allowed
 */
function createRateLimiter({ limit = RATE_LIMIT_MAX, windowMs = RATE_LIMIT_WINDOW_MS } = {}) {
  const buckets = new Map();
  return function allow(key, now = Date.now()) {
    if (buckets.size > 1000) {
      for (const [k, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(k);
      }
    }
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    existing.count += 1;
    return existing.count <= limit;
  };
}

export function createLocationHookRouter(db) {
  const router = Router();
  const allowRequest = createRateLimiter();

  // ------------------------------------- POST /api/hooks/owntracks/:token
  router.post('/api/hooks/owntracks/:token', (req, res, next) => {
    try {
      const token = req.params.token;
      // Rate limit before verifying so token guessing is throttled too.
      // (The key is kept in memory only and never logged.)
      if (!allowRequest(`${req.ip ?? ''}|${token ?? ''}`)) {
        return res.status(429).json({ error: 'rate_limited' });
      }
      if (!verifyGpsSourceToken(db, token)) {
        return res.status(401).json({ error: 'unauthorized' });
      }
      applyOwnTracksLocation(db, req.body ?? {});
      return res.status(200).json([]);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createLocationHookRouter;
