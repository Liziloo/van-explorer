/**
 * user_repository.js — data-access layer for the `users` and `sessions` tables.
 *
 * Every function takes the better-sqlite3 `db` handle as its first argument
 * so callers can inject any open connection (production DB, `:memory:` tests, …).
 *
 * Conventions:
 *   - Parameter names are camelCase; DB columns are snake_case.
 *   - Finders return the full row object or `null`.
 *   - Timestamps are stored as ISO-8601 UTC strings (TEXT columns).
 */

const VALID_ROLES = ['parent', 'child'];

// ---------------------------------------------------------------------------
// users
// ---------------------------------------------------------------------------

/**
 * Insert a new user and return the full row (including `id` and `created_at`).
 *
 * @param {import('better-sqlite3').Database} db
 * @param {object}  params
 * @param {string}  params.username
 * @param {string}  params.displayName
 * @param {'parent'|'child'} params.role
 * @param {string|null} [params.email]
 * @param {string|null} [params.passwordHash]  – `null` for proxy users
 * @param {string|null} [params.externalId]
 * @returns {object} the newly-created user row
 */
export function createUser(db, {
  username,
  displayName,
  role,
  email = null,
  passwordHash = null,
  externalId = null,
}) {
  if (!VALID_ROLES.includes(role)) {
    throw new Error(`[createUser] invalid role "${role}"; must be one of: ${VALID_ROLES.join(', ')}`);
  }
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO users (username, email, display_name, password_hash, external_id, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(username, email, displayName, passwordHash, externalId, role, now);
  return findUserById(db, info.lastInsertRowid);
}

/** @returns {object|null} */
export function findUserById(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) ?? null;
}

/**
 * Case-insensitive lookup by username.
 * Uses SQLite's `COLLATE NOCASE` so 'Alice' and 'alice' match the same row.
 * @returns {object|null}
 */
export function findUserByUsername(db, username) {
  return (
    db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username) ??
    null
  );
}

/** @returns {object|null} */
export function findUserByExternalId(db, externalId) {
  if (externalId === null || externalId === undefined) return null;
  return db.prepare('SELECT * FROM users WHERE external_id = ?').get(externalId) ?? null;
}

/**
 * Link an existing user to a proxy identity (e.g. set `external_id` the first
 * time the username is seen via a trusted proxy).
 *
 * @param {import('better-sqlite3').Database} db
 * @param {number} userId
 * @param {string} externalId
 * @returns {number} number of affected rows (1 on success)
 */
export function setUserExternalId(db, userId, externalId) {
  return db.prepare('UPDATE users SET external_id = ? WHERE id = ?').run(externalId, userId).changes;
}

/**
 * Update a user's role.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {number} userId
 * @param {'parent'|'child'} role
 * @returns {number} number of affected rows (1 on success)
 * @throws {Error} when `role` is not one of `VALID_ROLES`
 */
export function updateUserRole(db, userId, role) {
  if (!VALID_ROLES.includes(role)) {
    throw new Error(`[updateUserRole] invalid role "${role}"; must be one of: ${VALID_ROLES.join(', ')}`);
  }
  return db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId).changes;
}

/** @returns {number} */
export function countUsers(db) {
  return db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
}

/**
 * Return every user row ordered by id (oldest account first).
 *
 * Callers that expose rows over the API must project only safe fields
 * (never `password_hash` or `external_id`).
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {object[]}
 */
export function listUsers(db) {
  return db.prepare('SELECT * FROM users ORDER BY id ASC').all();
}

/**
 * Delete a user row by id.
 *
 * Foreign-key actions handle dependants: `sessions` cascade; `run_choice_states`
 * and `run_discoveries` set `user_id` to NULL. Callers must first resolve any
 * RESTRICT references (`trips.owner`, `images.owner`, `trip_runs.user_id`) —
 * see `deleteUserAccount` in `services/auth_service.js`.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {number} userId
 * @returns {boolean} `true` if a row was deleted, `false` if none matched.
 */
export function deleteUser(db, userId) {
  return db.prepare('DELETE FROM users WHERE id = ?').run(userId).changes > 0;
}

// ---------------------------------------------------------------------------
// sessions
// ---------------------------------------------------------------------------

/**
 * Insert a session row and return it.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {object}  params
 * @param {number}  params.userId
 * @param {string}  params.token
 * @param {string}  params.createdAt   – ISO-8601 UTC string
 * @param {string}  params.expiresAt   – ISO-8601 UTC string
 * @returns {object} the newly-created session row
 */
export function createSession(db, { userId, token, createdAt, expiresAt }) {
  const info = db
    .prepare(
      `INSERT INTO sessions (user_id, token, created_at, expires_at)
       VALUES (?, ?, ?, ?)`
    )
    .run(userId, token, createdAt, expiresAt);
  return db.prepare('SELECT * FROM sessions WHERE id = ?').get(info.lastInsertRowid);
}

/** @returns {object|null} */
export function findSessionByToken(db, token) {
  return db.prepare('SELECT * FROM sessions WHERE token = ?').get(token) ?? null;
}

/**
 * Return the session row for `token` **only if it is still valid**
 * (i.e. `expires_at` is strictly in the future, compared as UTC ISO strings).
 *
 * @returns {object|null}
 */
export function findActiveSessionByToken(db, token) {
  const now = new Date().toISOString();
  return (
    db
      .prepare('SELECT * FROM sessions WHERE token = ? AND expires_at > ?')
      .get(token, now) ?? null
  );
}

/**
 * Delete the session row for `token`.
 * @returns {boolean} `true` if a row was deleted, `false` if not found.
 */
export function deleteSessionByToken(db, token) {
  return db.prepare('DELETE FROM sessions WHERE token = ?').run(token).changes > 0;
}

/**
 * Delete all expired session rows (`expires_at` <= now, UTC ISO strings).
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {number} number of deleted rows
 */
export function deleteExpiredSessions(db) {
  return db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString()).changes;
}
