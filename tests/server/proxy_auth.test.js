/**
 * proxy_auth.test.js
 *
 * node:test + node:assert/strict + supertest tests for proxy-mode
 * (Remote-User / Remote-Groups header) authentication, exercised
 * exclusively through HTTP:
 *
 *   - local account with free username is linked (external_id set, same user_id)
 *   - role is synced from Remote-Groups on every request (parent -> child)
 *   - unknown Remote-User is auto-provisioned (external_id + role in DB)
 *   - username collision with a linked local account gets a `<name>@proxy`
 *     shadow user instead of crashing (DUPLICATE_USERNAME -> 500)
 *
 * Run:  node --test tests/server/proxy_auth.test.js
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.AUTH_MODE = 'proxy';
process.env.TRUSTED_PROXY_IPS = '127.0.0.1';

const { openDb } = await import('../../server/db/connection.js');
const { migrate } = await import('../../server/db/migrate.js');
const { createUser } = await import('../../server/services/auth_service.js');
const { createApp } = await import('../../server/app.js');
const request = (await import('supertest')).default;

let db;
let app;
let parentUserId;

function me(headers = {}) {
  return request(app).get('/api/auth/me').set(headers);
}

before(async () => {
  db = openDb(':memory:');
  migrate(db);
  app = createApp({ db });

  const parent = createUser(db, {
    username: 'parent',
    displayName: 'Parent',
    role: 'parent',
    password: 'parentpw123',
  });
  parentUserId = parent.id;

  // Carol's local account is already linked to a different proxy identity.
  const carol = createUser(db, {
    username: 'carol',
    displayName: 'Carol',
    role: 'parent',
    password: 'carolpw123',
  });
  db.prepare('UPDATE users SET external_id = ? WHERE id = ?').run('someoneelse', carol.id);
});

after(() => {
  db?.close();
});

describe('proxy auth (AUTH_MODE=proxy)', () => {
  it('links an existing local account with a free username to the proxy identity', async () => {
    const res = await me({
      'Remote-User': 'parent',
      'Remote-Groups': 'parents',
    });

    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.user_id, parentUserId);
    assert.equal(res.body.username, 'parent');
    assert.equal(res.body.role, 'parent');

    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(parentUserId);
    assert.equal(row.external_id, 'parent');
    assert.equal(row.role, 'parent');
  });

  it('syncs the role from Remote-Groups on every request', async () => {
    const res = await me({
      'Remote-User': 'parent',
      'Remote-Groups': 'kids',
    });

    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.user_id, parentUserId);
    assert.equal(res.body.role, 'child');

    const row = db.prepare('SELECT role FROM users WHERE id = ?').get(parentUserId);
    assert.equal(row.role, 'child');
  });

  it('auto-provisions an unknown Remote-User with the inferred role', async () => {
    const res = await me({
      'Remote-User': 'alice',
      'Remote-Groups': 'parents',
    });

    assert.equal(res.status, 200, res.text);
    assert.ok(res.body.user_id > 0, 'user_id present');
    assert.notEqual(res.body.user_id, parentUserId);
    assert.equal(res.body.role, 'parent');

    const row = db
      .prepare('SELECT * FROM users WHERE external_id = ?')
      .get('alice');
    assert.ok(row, 'row with external_id alice exists');
    assert.equal(row.role, 'parent');
  });

  it('creates a shadow user when the username is taken by another identity', async () => {
    const res = await me({
      'Remote-User': 'carol',
      'Remote-Groups': 'parents',
    });

    assert.equal(res.status, 200, res.text);
    assert.notEqual(res.body.user_id, db.prepare("SELECT id FROM users WHERE username = 'carol'").get().id);
    assert.ok(res.body.username.startsWith('carol'), `unexpected username "${res.body.username}"`);

    const row = db
      .prepare('SELECT * FROM users WHERE external_id = ?')
      .get('carol');
    assert.ok(row, 'shadow row with external_id carol exists');
    assert.equal(row.role, 'parent');
    assert.ok(row.username.startsWith('carol'));
  });

  it('accepts Authentik proxy outpost headers (X-authentik-username / X-authentik-groups)', async () => {
    const countBefore = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

    const res = await me({
      'X-authentik-username': 'alice',
      'X-authentik-groups': 'parents',
    });

    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.role, 'parent');
    assert.equal(res.body.username, 'alice');

    const row = db
      .prepare('SELECT * FROM users WHERE external_id = ?')
      .get('alice');
    assert.ok(row, 'row with external_id alice exists');
    assert.equal(row.role, 'parent');

    // No second alice user should have been created.
    const countAfter = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    assert.equal(countAfter, countBefore, 'user count unchanged');
  });
});
