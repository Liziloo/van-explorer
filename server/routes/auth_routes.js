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
  DEFAULT_SESSION_TTL_SECONDS,
} from '../services/auth_service.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import config from '../config.js';

export function createAuthRouter(db) {
  const router = Router();
  const { requireAuth, requireParent } = createAuthMiddleware(db);

  // ------------------------------------------------------- POST /api/auth/login
  router.post('/api/auth/login', (req, res, next) => {
    const { username, password } = req.body ?? {};

    if (typeof username !== 'string' || username.trim() === '') {
      return next(ApiError.badRequest('username'));
    }
    if (typeof password !== 'string' || password.length === 0) {
      return next(ApiError.badRequest('password'));
    }

    try {
      const { token } = login(db, username, password);
      const user = validateSession(db, token);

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
        return next(ApiError.unauthorized());
      }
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

  return router;
}