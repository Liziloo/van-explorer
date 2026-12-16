/**
 * auth_service.test.js
 *
 * node:test + node:assert/strict tests for the auth_service and
 * user_repository modules.  Each test opens a fresh :memory: DB,
 * applies migrations, and tears the handle down afterwards.
 *
 * Run:  npm test  (or  node --test tests/server/*.test.js)
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import openDb from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import {
  hashPassword,
  verifyPassword,
  createUser,
  login,
  validateSession,
  logout,
} from '../../server/services/auth_service.js';
import { createUser as repoCreateUser } from '../../server/repositories/user_repository.js';

let db;

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
});

afterEach(() => {
  db.close();
});

// ---------------------------------------------------------------------------
// 1. hashPassword / verifyPassword
// ---------------------------------------------------------------------------

describe('hashPassword / verifyPassword', () => {
  it('produces a scrypt-prefixed hash and round-trips correctly', () => {
    const hash = hashPassword('correct-horse');
    assert.match(hash, /^scrypt:[0-9a-f]+:[0-9a-f]+$/);
    assert.equal(verifyPassword('correct-horse', hash), true);
  });

  it('returns false for a wrong password', () => {
    const hash = hashPassword('correct-horse');
    assert.equal(verifyPassword('wrong-password', hash), false);
  });

  it('returns false when storedHash is not in scrypt format', () => {
    assert.equal(verifyPassword('anything', 'md5:abc123'), false);
  });

  it('returns false without throwing for malformed hex segments', () => {
    for (const bad of ['scrypt::', 'scrypt:zz:zz', 'scrypt:abc:def', 'scrypt:00:aa']) {
      assert.equal(verifyPassword('anything', bad), false, `expected false for ${bad}`);
    }
  });

  it('throws TypeError on empty or non-string password', () => {
    assert.throws(() => hashPassword(''), TypeError);
    assert.throws(() => hashPassword(42), TypeError);
  });
});

// ---------------------------------------------------------------------------
// 2. createUser (service)
// ---------------------------------------------------------------------------

describe('createUser (service)', () => {
  it('creates a user with the expected fields', () => {
    const row = createUser(db, {
      username: 'alice',
      displayName: 'Alice Smith',
      role: 'parent',
      password: 's3cret',
    });
    assert.ok(row.id > 0);
    assert.equal(row.username, 'alice');
    assert.equal(row.display_name, 'Alice Smith');
    assert.equal(row.role, 'parent');
    assert.match(row.password_hash, /^scrypt:/);
    assert.equal(row.email, null);
    assert.ok(row.created_at);
  });

  it('creates a user with optional email and externalId', () => {
    const row = createUser(db, {
      username: 'bob',
      displayName: 'Bob',
      role: 'child',
      password: 'pw',
      email: 'bob@example.com',
      externalId: 'ext-123',
    });
    assert.equal(row.email, 'bob@example.com');
    assert.equal(row.external_id, 'ext-123');
  });

  it('rejects a case-insensitive duplicate username with DUPLICATE_USERNAME', () => {
    createUser(db, {
      username: 'Alice',
      displayName: 'Alice',
      role: 'parent',
      password: 'pw',
    });

    let caught;
    assert.throws(
      () =>
        createUser(db, {
          username: 'alice',
          displayName: 'Alice Again',
          role: 'child',
          password: 'other',
        }),
      (err) => {
        caught = err;
        return true;
      }
    );
    assert.equal(caught.code, 'DUPLICATE_USERNAME');
    assert.match(caught.message, /alice/i);
  });

  it('rejects a case-insensitive duplicate (lower→upper) as well', () => {
    createUser(db, {
      username: 'carol',
      displayName: 'Carol',
      role: 'child',
      password: 'pw',
    });

    let caught;
    assert.throws(
      () =>
        createUser(db, {
          username: 'CAROL',
          displayName: 'Carol2',
          role: 'parent',
          password: 'pw2',
        }),
      (err) => {
        caught = err;
        return true;
      }
    );
    assert.equal(caught.code, 'DUPLICATE_USERNAME');
  });
});

// ---------------------------------------------------------------------------
// 3. Proxy user (passwordHash: null)
// ---------------------------------------------------------------------------

describe('proxy user (passwordHash: null)', () => {
  it('is stored with password_hash = null', () => {
    const row = repoCreateUser(db, {
      username: 'proxy-child',
      displayName: 'Proxy Child',
      role: 'child',
      passwordHash: null,
    });
    assert.equal(row.password_hash, null);
    assert.equal(row.username, 'proxy-child');
  });

  it('cannot log in via the auth service (INVALID_CREDENTIALS)', () => {
    repoCreateUser(db, {
      username: 'proxy-child',
      displayName: 'Proxy Child',
      role: 'child',
      passwordHash: null,
    });

    let caught;
    assert.throws(
      () => login(db, 'proxy-child', 'any-password'),
      (err) => {
        caught = err;
        return true;
      }
    );
    assert.equal(caught.code, 'INVALID_CREDENTIALS');
  });
});

// ---------------------------------------------------------------------------
// 4. login / session lifecycle
// ---------------------------------------------------------------------------

describe('login / session', () => {
  it('returns a 64-char hex token and a valid session row', () => {
    createUser(db, {
      username: 'dave',
      displayName: 'Dave',
      role: 'parent',
      password: 'pw123',
    });

    const { token, session } = login(db, 'dave', 'pw123');
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.ok(session.id > 0);
    assert.ok(session.created_at);
    assert.ok(session.expires_at);
  });

  it('rejects login with wrong password (INVALID_CREDENTIALS)', () => {
    createUser(db, {
      username: 'dave',
      displayName: 'Dave',
      role: 'parent',
      password: 'pw123',
    });

    let caught;
    assert.throws(
      () => login(db, 'dave', 'wrong'),
      (err) => {
        caught = err;
        return true;
      }
    );
    assert.equal(caught.code, 'INVALID_CREDENTIALS');
  });

  it('rejects login with a malformed stored hash (INVALID_CREDENTIALS, not RangeError)', () => {
    const row = createUser(db, {
      username: 'broken',
      displayName: 'Broken Hash',
      role: 'parent',
      password: 'pw',
    });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run('scrypt:zz:zz', row.id);

    let caught;
    assert.throws(
      () => login(db, 'broken', 'pw'),
      (err) => {
        caught = err;
        return true;
      }
    );
    assert.equal(caught.code, 'INVALID_CREDENTIALS');
    assert.ok(!(caught instanceof RangeError));
  });

  it('rejects login for unknown username (INVALID_CREDENTIALS)', () => {
    let caught;
    assert.throws(
      () => login(db, 'nobody', 'pw'),
      (err) => {
        caught = err;
        return true;
      }
    );
    assert.equal(caught.code, 'INVALID_CREDENTIALS');
  });

  it('deletes expired session rows on login', () => {
    const row = createUser(db, {
      username: 'ivy',
      displayName: 'Ivy',
      role: 'parent',
      password: 'pw123',
    });

    const expiredToken = 'expired'.repeat(8); // 64 chars
    db.prepare(
      'INSERT INTO sessions (user_id, token, created_at, expires_at) VALUES (?, ?, ?, ?)'
    ).run(row.id, expiredToken, '1999-01-01T00:00:00.000Z', '2000-01-01T00:00:00.000Z');
    assert.ok(
      db.prepare('SELECT * FROM sessions WHERE token = ?').get(expiredToken),
      'expired session row exists before login',
    );

    const { token, session } = login(db, 'ivy', 'pw123');
    assert.equal(
      db.prepare('SELECT * FROM sessions WHERE token = ?').get(expiredToken),
      undefined,
      'expired session row was deleted by login',
    );
    assert.ok(session.id > 0);
    assert.ok(
      db.prepare('SELECT * FROM sessions WHERE token = ?').get(token),
      'new session row exists',
    );
  });

  it('validateSession returns the user identity for a valid token', () => {
    createUser(db, {
      username: 'erin',
      displayName: 'Erin',
      role: 'parent',
      password: 'pw',
    });
    const { token } = login(db, 'erin', 'pw');

    const identity = validateSession(db, token);
    assert.ok(identity);
    assert.equal(identity.username, 'erin');
    assert.equal(identity.role, 'parent');
    assert.equal(identity.display_name, 'Erin');
    assert.ok(identity.user_id > 0);
  });

  it('validateSession returns null for an unknown token', () => {
    assert.equal(validateSession(db, 'deadbeef'.repeat(8)), null);
  });

  it('validateSession returns null for an expired session', () => {
    // ttlSeconds=0 means expires_at = now, which is NOT strictly > now
    createUser(db, {
      username: 'frank',
      displayName: 'Frank',
      role: 'child',
      password: 'pw',
    });
    const { token } = login(db, 'frank', 'pw', { ttlSeconds: 0 });
    assert.equal(validateSession(db, token), null);
  });

  it('logout removes the session; validateSession then returns null', () => {
    createUser(db, {
      username: 'grace',
      displayName: 'Grace',
      role: 'parent',
      password: 'pw',
    });
    const { token } = login(db, 'grace', 'pw');
    assert.ok(validateSession(db, token));

    const deleted = logout(db, token);
    assert.equal(deleted, true);
    assert.equal(validateSession(db, token), null);
  });

  it('logout is idempotent (returns false on second call)', () => {
    createUser(db, {
      username: 'hank',
      displayName: 'Hank',
      role: 'child',
      password: 'pw',
    });
    const { token } = login(db, 'hank', 'pw');
    assert.equal(logout(db, token), true);
    assert.equal(logout(db, token), false);
  });
});

