import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createUser } from '../../server/services/auth_service.js';
import { DEFAULT_THEME, THEME_PRESETS } from '../../server/services/theme_service.js';

let db;
let app;
let parentToken;
let childToken;

const UPDATED_THEME = {
  bgDark: '#102030',
  secondary: '#405060',
  accent: '#a0b0c0',
  accentWarm: '#d0e0f0',
  danger: '#123456',
};

async function login(username, password) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ username, password });
  assert.equal(res.status, 200, `login for ${username}`);
  return res.body.token;
}

describe('theme_routes', () => {
  before(async () => {
    db = openDb(':memory:');
    migrate(db);
    createUser(db, {
      username: 'parent1',
      displayName: 'Parent One',
      role: 'parent',
      password: 'parentpw123',
    });
    createUser(db, {
      username: 'child1',
      displayName: 'Child One',
      role: 'child',
      password: 'childpw123',
    });
    app = createApp({ db });
    parentToken = await login('parent1', 'parentpw123');
    childToken = await login('child1', 'childpw123');
  });

  after(() => {
    db.close();
  });

  // ------------------------------------------------------------- GET /api/theme
  describe('GET /api/theme', () => {
    it('returns the default theme and presets without auth (public)', async () => {
      const res = await request(app).get('/api/theme');

      assert.equal(res.status, 200);
      assert.deepEqual(res.body.theme, DEFAULT_THEME);
      assert.deepEqual(res.body.presets, THEME_PRESETS);
      assert.deepEqual(res.body.presets['sunset-indigo'], DEFAULT_THEME);
    });
  });

  // ------------------------------------------------------------- PUT /api/theme
  describe('PUT /api/theme', () => {
    it('rejects a child with 403', async () => {
      const res = await request(app)
        .put('/api/theme')
        .set('Authorization', `Bearer ${childToken}`)
        .send(UPDATED_THEME);

      assert.equal(res.status, 403);
      assert.equal(res.body.error, 'forbidden');
      assert.equal(res.body.reason, 'role');
    });

    it('rejects an invalid hex color with 400', async () => {
      const res = await request(app)
        .put('/api/theme')
        .set('Authorization', `Bearer ${parentToken}`)
        .send({ ...UPDATED_THEME, accent: 'not-a-hex' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid');
      assert.equal(res.body.field, 'accent');
    });

    it('parent update is returned and persisted across GET', async () => {
      const res = await request(app)
        .put('/api/theme')
        .set('Authorization', `Bearer ${parentToken}`)
        .send(UPDATED_THEME);

      assert.equal(res.status, 200);
      assert.deepEqual(res.body.theme, UPDATED_THEME);

      const after = await request(app).get('/api/theme');
      assert.equal(after.status, 200);
      assert.deepEqual(after.body.theme, UPDATED_THEME);
      assert.deepEqual(after.body.presets, THEME_PRESETS);
    });
  });
});
