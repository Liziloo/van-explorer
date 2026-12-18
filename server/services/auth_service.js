/**
 * auth_service.js — password hashing, login, session management.
 *
 * Uses Node's built-in `crypto.scrypt` for password hashing (random salt,
 * `crypto.timingSafeEqual` for comparison — no third-party dependency).
 *
 * Session tokens are 64-char hex strings (256 bits of entropy) from
 * `crypto.randomBytes(32).toString('hex')`.
 *
 * All functions take the better-sqlite3 `db` handle as their first argument.
 */

import crypto from 'node:crypto';
import { ApiError } from '../app.js';
import {
  createUser as repoCreateUser,
  deleteUser as repoDeleteUser,
  findUserById,
  findUserByUsername,
  findUserByExternalId,
  findActiveSessionByToken,
  createSession as repoCreateSession,
  deleteSessionByToken,
  deleteExpiredSessions,
} from '../repositories/user_repository.js';

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/** Default session lifetime: 7 days (in seconds). Override via param. */
export const DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

// ---------------------------------------------------------------------------
// Password hashing (scrypt)
// ---------------------------------------------------------------------------

/**
 * Hash a plaintext password using `crypto.scrypt`.
 *
 * Output format: `scrypt:<hex-salt>:<hex-hash>`
 * (64-byte derived key; N=16384, r=8, p=1 — standard scrypt params)
 *
 * @param {string} password
 * @returns {string} the stored hash string
 */
export function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new TypeError('[hashPassword] password must be a non-empty string');
  }
  const salt = crypto.randomBytes(32);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

/**
 * Verify a plaintext password against a stored hash produced by `hashPassword`.
 * Uses `crypto.timingSafeEqual` to avoid timing attacks.
 *
 * @param {string} password
 * @param {string} storedHash
 * @returns {boolean}
 */
export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;

  // Both hex segments must be well-formed (non-empty, even length, hex chars).
  const isHexSegment = (s) => s.length > 0 && s.length % 2 === 0 && /^[0-9a-f]+$/i.test(s);
  if (!isHexSegment(parts[1]) || !isHexSegment(parts[2])) return false;

  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');

  try {
    const actual = crypto.scryptSync(password, salt, expected.length, { N: 16384, r: 8, p: 1 });

    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// user creation (convenience wrapper used by the CLI + tests)
// ---------------------------------------------------------------------------

/**
 * Create a user with a hashed password.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {object}   params
 * @param {string}   params.username
 * @param {string}   params.displayName
 * @param {'parent'|'child'} params.role
 * @param {string}   params.password          – plaintext; hashed before storage
 * @param {string|null} [params.email]
 * @param {string|null} [params.externalId]
 * @returns {object} the created user row (with `password_hash` set)
 * @throws {Error} when the username already exists (case-insensitive)
 */
export function createUser(db, {
  username,
  displayName,
  role,
  password,
  email = null,
  externalId = null,
}) {
  if (findUserByUsername(db, username)) {
    const err = new Error(`[createUser] username "${username}" already exists`);
    err.code = 'DUPLICATE_USERNAME';
    throw err;
  }
  return repoCreateUser(db, {
    username,
    displayName,
    role,
    email,
    passwordHash: hashPassword(password),
    externalId,
  });
}

/**
 * Delete a user account, transferring owned data to the acting parent.
 *
 * - Self-deletion is refused with `409 cannot_delete_self`.
 * - `trips.owner`, `images.owner` and `trip_runs.user_id` are reassigned to
 *   `actorId` so definitions and run history survive (and the actor keeps the
 *   run-owner rights required to respond to choices).
 * - `sessions` are removed by `ON DELETE CASCADE`; `run_choice_states.user_id`
 *   and `run_discoveries.user_id` become NULL, preserving run history.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {number} targetId  id of the user to delete
 * @param {number} actorId   id of the authenticated parent performing the delete
 * @returns {{success: true}}
 * @throws {ApiError} 404 when the target does not exist,
 *                    409 `cannot_delete_self` when target === actor.
 */
export function deleteUserAccount(db, targetId, actorId) {
  const actor = Number(actorId);
  return db.transaction(() => {
    const target = findUserById(db, targetId);
    if (!target) throw ApiError.notFound();
    if (target.id === actor) {
      throw new ApiError(409, 'cannot_delete_self');
    }

    db.prepare('UPDATE trips SET owner = ? WHERE owner = ?').run(actor, target.id);
    db.prepare('UPDATE images SET owner = ? WHERE owner = ?').run(actor, target.id);
    db.prepare('UPDATE trip_runs SET user_id = ? WHERE user_id = ?').run(actor, target.id);

    repoDeleteUser(db, target.id);
    return { success: true };
  })();
}

// ---------------------------------------------------------------------------
// sessions
// ---------------------------------------------------------------------------

/**
 * Generate a cryptographically random session token (256-bit hex, 64 chars).
 * @returns {string}
 */
export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Verify credentials and create a session row on success.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {string} username
 * @param {string} password
 * @param {object}  [options]
 * @param {number}  [options.ttlSeconds=DEFAULT_SESSION_TTL_SECONDS] session lifetime
 * @returns {{token: string, session: object}}
 * @throws {Error} `code` `'INVALID_CREDENTIALS'` for unknown username,
 *                 proxy user (no password hash), or wrong password.
 */
export function login(db, username, password, { ttlSeconds = DEFAULT_SESSION_TTL_SECONDS } = {}) {
  const invalid = Object.assign(new Error('Invalid username or password'), {
    code: 'INVALID_CREDENTIALS',
  });

  const user = findUserByUsername(db, username);
  if (!user || user.password_hash === null) throw invalid;

  if (!verifyPassword(password, user.password_hash)) throw invalid;

  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlSeconds * 1000).toISOString();
  const token = generateSessionToken();
  deleteExpiredSessions(db);
  const session = repoCreateSession(db, { userId: user.id, token, createdAt, expiresAt });
  return { token, session };
}

/**
 * Validate a session token and return the owning user's identity, or `null`
 * when the token is unknown or expired (`expires_at` compared in UTC).
 *
 * @param {import('better-sqlite3').Database} db
 * @param {string} token
 * @returns {{user_id: number, username: string, display_name: string, role: string}|null}
 */
export function validateSession(db, token) {
  if (typeof token !== 'string' || token.length === 0) return null;
  const session = findActiveSessionByToken(db, token);
  if (!session) return null;

  const user = findUserById(db, session.user_id);
  if (!user) return null;
  return {
    user_id: user.id,
    username: user.username,
    display_name: user.display_name,
    role: user.role,
  };
}

/**
 * Destroy a session row (idempotent — deleting an unknown token is a no-op).
 * @param {import('better-sqlite3').Database} db
 * @param {string} token
 * @returns {boolean} `true` if a row was deleted, `false` if none matched.
 */
export function logout(db, token) {
  return deleteSessionByToken(db, token);
}

