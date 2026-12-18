/**
 * auth_setup_both.test.js
 *
 * In AUTH_MODE=both local login is available, so a fresh install must still
 * offer first-run setup on an empty database.
 *
 * Run:  node --test tests/server/auth_setup_both.test.js
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.AUTH_MODE = 'both';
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

describe('first-run setup in both mode', () => {
  it('GET /api/auth/status reports setup_required on an empty database', async () => {
    const res = await request(app).get('/api/auth/status');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { setup_required: true });
  });

  it('POST /api/auth/setup creates the first parent', async () => {
    const res = await request(app)
      .post('/api/auth/setup')
      .send({ username: 'parent', display_name: 'Parent', password: 'parentpw123' });

    assert.equal(res.status, 201);
    assert.equal(res.body.role, 'parent');

    const row = db.prepare('SELECT * FROM users WHERE username = ?').get('parent');
    assert.ok(row);
    assert.equal(row.display_name, 'Parent');

    const status = await request(app).get('/api/auth/status');
    assert.deepEqual(status.body, { setup_required: false });
  });
});
