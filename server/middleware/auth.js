/**
 * auth.js — authentication middleware factory.
 *
 * Usage (inside createApp or any Express app):
 *   import { createAuthMiddleware } from './middleware/auth.js';
 *   const { authenticateRequest, requireAuth, requireParent } = createAuthMiddleware(db);
 *   app.use(authenticateRequest);
 *   app.get('/api/trips', requireAuth, handler);
 *   app.post('/api/trips', requireParent, handler);
 */

import { config } from '../config.js';
import { validateSession } from '../services/auth_service.js';
import {
  createUser,
  findUserByExternalId,
  findUserById,
  findUserByUsername,
  setUserExternalId,
  updateUserRole,
} from '../repositories/user_repository.js';
import { ApiError } from '../app.js';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Direct TCP peer IP with the `::ffff:` IPv4-mapped prefix removed. */
function getPeerIp(req) {
  const raw = req.socket?.remoteAddress ?? '';
  return raw.replace(/^::ffff:/, '');
}

/** Extract the token from an `Authorization: Bearer <token>` header, or null. */
function extractBearerToken(req) {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Infer role from the Remote-Groups header.
 * Returns 'parent' when the value mentions parent/parents/admin; 'child' otherwise.
 */
function inferRole(remoteGroups) {
  if (!remoteGroups) return 'child';
  const g = String(remoteGroups).toLowerCase();
  if (g.includes('parent') || g.includes('parents') || g.includes('admin')) return 'parent';
  return 'child';
}

/**
 * Read the proxy identity from the request headers.
 * Supports both Authelia (Remote-User / Remote-Groups) and
 * Authentik proxy outpost (X-authentik-username / X-authentik-groups).
 */
function getProxyIdentity(req) {
  const username = req.headers['remote-user'] ?? req.headers['x-authentik-username'];
  const groups = req.headers['remote-groups'] ?? req.headers['x-authentik-groups'];
  return {
    username: (typeof username === 'string' && username.trim() !== '') ? username.trim() : null,
    groups,
  };
}

/** Map a DB user row to the shape expected by req.user. */
function userFromRow(user) {
  return {
    user_id: user.id,
    username: user.username,
    display_name: user.display_name,
    role: user.role,
  };
}

// ---------------------------------------------------------------------------
// public factory
// ---------------------------------------------------------------------------

/**
 * Build the three auth middlewares bound to a given better-sqlite3 handle.
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {{
 *   authenticateRequest: import('express').RequestHandler,
 *   requireAuth:         import('express').RequestHandler,
 *   requireParent:       import('express').RequestHandler,
 * }}
 */
export function createAuthMiddleware(db) {
  // ------------------------------------------------------------- authenticate
  function authenticateRequest(req, res, next) {
    // --- Session-token auth (local / both) ---
    if (config.authMode === 'local' || config.authMode === 'both') {
      const token = req.cookies?.van_session ?? extractBearerToken(req);
      if (token) {
        const identity = validateSession(db, token);
        if (identity) {
          req.user = identity;
          req.authToken = token;
          return next();
        }
        // Token present but invalid/expired — fall through to proxy auth.
      }
    }

    // --- Proxy auth (proxy / both) ---
    if (config.authMode === 'proxy' || config.authMode === 'both') {
      const peerIp = getPeerIp(req);
      if (config.trustedProxyIps.includes(peerIp)) {
        const identity = getProxyIdentity(req);
        if (identity.username) {
          const role = inferRole(identity.groups);
          // Find or auto-provision the proxy user (password_hash = null).
          let user = findUserByExternalId(db, identity.username);
          if (!user) {
            const existing = findUserByUsername(db, identity.username);
            if (existing && existing.external_id === null) {
              // Link the existing local account to this proxy identity.
              setUserExternalId(db, existing.id, identity.username);
              user = findUserById(db, existing.id);
            } else if (existing) {
              // Username is taken by a different identity — create a shadow
              // user with a unique username (e.g. `identity.username@proxy`,
              // `identity.username-2@proxy`, …).
              let candidate = `${identity.username}@proxy`;
              let n = 2;
              while (findUserByUsername(db, candidate)) {
                candidate = `${identity.username}-${n}@proxy`;
                n += 1;
              }
              user = createUser(db, {
                username: candidate,
                displayName: identity.username,
                role,
                passwordHash: null,
                externalId: identity.username,
              });
            } else {
              user = createUser(db, {
                username: identity.username,
                displayName: identity.username,
                role,
                passwordHash: null,
                externalId: identity.username,
              });
            }
          }
          // Keep the role in sync with the groups header.
          if (user && user.role !== role) {
            updateUserRole(db, user.id, role);
            user = { ...user, role };
          }
          req.user = userFromRow(user);
          return next();
        }
      }
    }

    // No valid identity found from either source.
    req.user = null;
    next();
  }

  // ------------------------------------------------------- requireAuth / parent
  function requireAuth(req, res, next) {
    if (!req.user) return next(ApiError.unauthorized());
    next();
  }

  function requireParent(req, res, next) {
    if (!req.user) return next(ApiError.unauthorized());
    if (req.user.role !== 'parent') return next(ApiError.forbidden('role'));
    next();
  }

  return { authenticateRequest, requireAuth, requireParent };
}
