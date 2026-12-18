/**
 * auth_setup_proxy.test.js
 *
 * In AUTH_MODE=proxy, users are provisioned from trusted proxy headers, so
 * first-run setup must never be offered or accepted — even on an empty DB.
 *
 * Run:  node --test tests/server/auth_setup_proxy.test.js
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.AUTH_MODE = 'proxy';
process.env.TRUSTED_PROXY_IPS = '127.0.0.1';

const { openDb } = await import('../../server/db/connection.js');
const { migrate } = await import('../../server/db/migrate.js');
const { createApp } = await import('../../server/app.js');
const request = (await import('supertest')).default;

let db;
let app;

before(() => {
  db = openDb(':memory:');
  migrate(db);
  app = createApp({ db });
});

after(() => {
  db.close();
});

describe('first-run setup in proxy mode', () => {
  it('GET /api/auth/status reports setup_required false even with no users', async () => {
    const res = await request(app).get('/api/auth/status');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { setup_required: false });
  });

  it('POST /api/auth/setup is rejected and creates no user', async () => {
    const res = await request(app)
      .post('/api/auth/setup')
      .send({ username: 'parent', display_name: 'Parent', password: 'parentpw123' });

    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'forbidden');
    assert.equal(res.body.reason, 'setup_unavailable');

    const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    assert.equal(count, 0);
  });
});
