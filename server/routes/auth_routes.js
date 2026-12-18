/**
 * auth_routes.js — auth + user-management routes.
 *
 * Mount with:
 *   import { createAuthRouter } from './routes/auth_routes.js';
 *   app.use(createAuthRouter(db));
 */

import { Router } from 'express';
import { ApiError } from '../app.js';
import {
  login,
  logout,
  validateSession,
  createUser,
  deleteUserAccount,
  DEFAULT_SESSION_TTL_SECONDS,
} from '../services/auth_service.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { countUsers, listUsers } from '../repositories/user_repository.js';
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

export function createAuthRouter(db) {
  const router = Router();
  const { requireAuth, requireParent } = createAuthMiddleware(db);

  // First-run setup is offered only when local login is possible
  // (local / both) and no account exists yet. Proxy mode provisions users
  // from identity headers, so there is nothing to claim.
  const isSetupRequired = () => config.authMode !== 'proxy' && countUsers(db) === 0;

  // Per-username+IP brute-force lockout for POST /api/auth/login.
  const MAX_FAILED_ATTEMPTS = 5;
  const FAILURE_WINDOW_MS = 15 * 60 * 1000;
  const failedLogins = new Map();

  // ------------------------------------------------------- POST /api/auth/login
  router.post('/api/auth/login', (req, res, next) => {
    const { username, password } = req.body ?? {};

    if (typeof username !== 'string' || username.trim() === '') {
      return next(ApiError.badRequest('username'));
    }
    if (typeof password !== 'string' || password.length === 0) {
      return next(ApiError.badRequest('password'));
    }

    const key = `${username.trim().toLowerCase()}|${req.ip || ''}`;

    const now = Date.now();
    const entry = failedLogins.get(key);
    if (entry) {
      if (now - entry.firstAt < FAILURE_WINDOW_MS && entry.count >= MAX_FAILED_ATTEMPTS) {
        return next(new ApiError(429, 'too_many_requests'));
      }
      if (now - entry.firstAt >= FAILURE_WINDOW_MS) {
        failedLogins.delete(key);
      }
    }

    try {
      const { token } = login(db, username, password);
      const user = validateSession(db, token);

      failedLogins.delete(key);

      res.cookie('van_session', token, {
        httpOnly: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: DEFAULT_SESSION_TTL_SECONDS * 1000,
        secure: config.isProduction,
      });

      res.status(200).json({ token, user_id: user.user_id, role: user.role });
    } catch (err) {
      if (err.code === 'INVALID_CREDENTIALS') {
        const prev = failedLogins.get(key);
        if (prev && now - prev.firstAt < FAILURE_WINDOW_MS) {
          prev.count += 1;
        } else {
          failedLogins.set(key, { firstAt: now, count: 1 });
        }
        return next(ApiError.unauthorized());
      }
      next(err);
    }
  });

  // ---------------------------------------------------- GET /api/auth/status
  // Public. Lets the client decide whether to show the first-run setup screen
  // instead of the login card. Exposes only a boolean (no user data).
  router.get('/api/auth/status', (req, res) => {
    res.status(200).json({ setup_required: isSetupRequired() });
  });

  // ----------------------------------------------------- POST /api/auth/setup
  // Public first-run claim: creates the first parent account (and signs it in)
  // only while the users table is empty. Disabled in proxy-only mode.
  router.post('/api/auth/setup', (req, res, next) => {
    if (config.authMode === 'proxy') {
      return next(ApiError.forbidden('setup_unavailable'));
    }

    const { username, display_name, password } = req.body ?? {};

    if (typeof username !== 'string' || username.trim() === '') {
      return next(ApiError.badRequest('username'));
    }
    if (typeof password !== 'string' || password.length === 0) {
      return next(ApiError.badRequest('password'));
    }
    if (display_name !== undefined && display_name !== null && typeof display_name !== 'string') {
      return next(ApiError.badRequest('display_name'));
    }

    const cleanUsername = username.trim();
    const cleanDisplayName =
      typeof display_name === 'string' && display_name.trim() !== ''
        ? display_name.trim()
        : cleanUsername;

    try {
      // Re-check inside a transaction so two concurrent claims cannot both
      // create a first user; the loser gets 409 setup_already_complete.
      db.transaction(() => {
        if (countUsers(db) !== 0) {
          throw new ApiError(409, 'setup_already_complete');
        }
        createUser(db, {
          username: cleanUsername,
          displayName: cleanDisplayName,
          role: 'parent',
          password,
        });
      })();

      const { token } = login(db, cleanUsername, password);
      const user = validateSession(db, token);

      res.cookie('van_session', token, {
        httpOnly: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: DEFAULT_SESSION_TTL_SECONDS * 1000,
        secure: config.isProduction,
      });

      res.status(201).json({ token, user_id: user.user_id, role: user.role });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------------ POST /api/auth/logout
  router.post('/api/auth/logout', requireAuth, (req, res) => {
    if (req.authToken) {
      logout(db, req.authToken);
    }
    res.clearCookie('van_session', { path: '/' });
    res.json({ success: true });
  });

  // --------------------------------------------------------- GET /api/auth/me
  router.get('/api/auth/me', requireAuth, (req, res) => {
    res.json(req.user);
  });

  // ----------------------------------------------------------- GET /api/users
  // Parent-only account list for the Manage Users screen. Projects only safe
  // fields: no password_hash, no external_id.
  router.get('/api/users', requireParent, (req, res) => {
    const users = listUsers(db).map((u) => ({
      user_id: u.id,
      username: u.username,
      display_name: u.display_name,
      role: u.role,
      created_at: u.created_at,
      has_password: u.password_hash !== null,
    }));
    res.json(users);
  });

  // ---------------------------------------------------------- POST /api/users
  router.post('/api/users', requireParent, (req, res, next) => {
    const { username, display_name, role, password } = req.body ?? {};

    if (typeof username !== 'string' || username.trim() === '') {
      return next(ApiError.badRequest('username'));
    }
    if (typeof display_name !== 'string' || display_name.trim() === '') {
      return next(ApiError.badRequest('display_name'));
    }
    if (role !== 'parent' && role !== 'child') {
      return next(ApiError.badRequest('role'));
    }
    if (typeof password !== 'string' || password.length === 0) {
      return next(ApiError.badRequest('password'));
    }

    try {
      const user = createUser(db, {
        username: username.trim(),
        displayName: display_name.trim(),
        role,
        password,
      });
      res.status(201).json({ user_id: user.id });
    } catch (err) {
      if (err.code === 'DUPLICATE_USERNAME') {
        return next(ApiError.badRequest('username'));
      }
      next(err);
    }
  });

  // ------------------------------------------------------ DELETE /api/users/:id
  // Parent-only. Refuses self-deletion (409); owned trips/images/runs are
  // transferred to the acting parent and run history is preserved unattributed.
  router.delete('/api/users/:id', requireParent, (req, res, next) => {
    let id;
    try {
      id = parseIdParam(req.params.id, 'id');
    } catch (err) {
      return next(err);
    }
    try {
      deleteUserAccount(db, id, req.user.user_id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}