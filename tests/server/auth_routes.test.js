import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createUser } from '../../server/services/auth_service.js';

let db;
let app;

function seedUsers() {
  const parent = createUser(db, {
    username: 'parent1',
    displayName: 'Parent One',
    role: 'parent',
    password: 'parentpw123',
  });
  const child = createUser(db, {
    username: 'child1',
    displayName: 'Child One',
    role: 'child',
    password: 'childpw123',
  });
  return { parent, child };
}

describe('auth_routes', () => {
  before(() => {
    db = openDb(':memory:');
    migrate(db);
    seedUsers();
    app = createApp({ db });
  });

  after(() => {
    db.close();
  });

  // ------------------------------------------------------------------ login
  describe('POST /api/auth/login', () => {
    it('returns 200 with cookie and token for valid credentials', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'parent1', password: 'parentpw123' });

      assert.equal(res.status, 200);
      assert.ok(res.body.token, 'token present');
      assert.equal(res.body.role, 'parent');

      const setCookie = res.headers['set-cookie'];
      assert.ok(Array.isArray(setCookie), 'set-cookie header present');
      const sessionCookie = setCookie.find(c => c.startsWith('van_session='));
      assert.ok(sessionCookie, 'van_session cookie is set');
      assert.ok(sessionCookie.includes('Max-Age='), 'cookie sets Max-Age');
      assert.ok(sessionCookie.includes('HttpOnly'), 'cookie is HttpOnly');
    });

    it('returns 401 for wrong password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'parent1', password: 'wrong' });
      assert.equal(res.status, 401);
      assert.equal(res.body.error, 'unauthorized');
    });

    it('returns 401 for nonexistent user', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'ghost', password: 'whatever' });
      assert.equal(res.status, 401);
    });

    it('returns 400 when username is missing', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ password: 'x' });
      assert.equal(res.status, 400);
      assert.equal(res.body.field, 'username');
    });
  });

  // --------------------------------------------------------------------- me
  describe('GET /api/auth/me', () => {
    let token;
    let userId;

    before(async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'parent1', password: 'parentpw123' });
      token = res.body.token;
      userId = res.body.user_id;
    });

    it('returns user object when authenticated via cookie', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'parent1', password: 'parentpw123' });
      const cookieStr = loginRes.headers['set-cookie'].find(c => c.startsWith('van_session='));
      const cookieVal = cookieStr.split(';')[0];

      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', cookieVal);

      assert.equal(res.status, 200);
      assert.equal(res.body.user_id, userId);
      assert.equal(res.body.username, 'parent1');
      assert.equal(res.body.role, 'parent');
    });

    it('returns user object when authenticated via Bearer token', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.user_id, userId);
      assert.equal(res.body.username, 'parent1');
      assert.equal(res.body.role, 'parent');
    });

    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/auth/me');
      assert.equal(res.status, 401);
    });

    it('returns 401 for a garbage Bearer token', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not-a-real-token');
      assert.equal(res.status, 401);
    });
  });

  // ------------------------------------------------------------------ logout
  describe('POST /api/auth/logout', () => {
    it('returns 200 and invalidates the token', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'parent1', password: 'parentpw123' });
      assert.equal(loginRes.status, 200);
      const token = loginRes.body.token;

      const res = await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${token}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);

      // Token should now be invalid — /me returns 401
      const me = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      assert.equal(me.status, 401);
    });

    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).post('/api/auth/logout');
      assert.equal(res.status, 401);
    });
  });

  // --------------------------------------------------------------- POST /api/users
  describe('POST /api/users', () => {
    it('parent can create a child (201)', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'parent1', password: 'parentpw123' });
      const token = loginRes.body.token;

      const res = await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${token}`)
        .send({
          username: 'newchild',
          display_name: 'New Child',
          role: 'child',
          password: 'childpw123',
        });

      assert.equal(res.status, 201);
      assert.ok(res.body.user_id > 0);

      const row = db.prepare('SELECT * FROM users WHERE username = ?').get('newchild');
      assert.ok(row);
      assert.equal(row.role, 'child');
    });

    it('child gets 403 when trying to create a user', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'child1', password: 'childpw123' });
      const token = loginRes.body.token;

      const res = await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${token}`)
        .send({
          username: 'hacker',
          display_name: 'Hacker',
          role: 'child',
          password: 'x12345678',
        });

      assert.equal(res.status, 403);
      assert.equal(res.body.error, 'forbidden');
      assert.equal(res.body.reason, 'role');
    });

    it('unauthenticated request gets 401', async () => {
      const res = await request(app)
        .post('/api/users')
        .send({
          username: 'nope',
          display_name: 'Nope',
          role: 'child',
          password: 'x12345678',
        });
      assert.equal(res.status, 401);
    });
  });

  // ------------------------------------------------------------- GET /api/config
  describe('GET /api/config', () => {
    it('returns 200 with env, appVersion and tileUrl (public, no auth needed)', async () => {
      const res = await request(app).get('/api/config');
      assert.equal(res.status, 200);
      assert.ok('env' in res.body);
      assert.ok('appVersion' in res.body);
      assert.equal(typeof res.body.tileUrl, 'string');
      assert.ok(res.body.tileUrl.includes('{z}'));
      assert.ok(!('googleRoutesApiKey' in res.body));
      assert.ok(!('photonUrl' in res.body));
    });
  });

  // -------------------------------------------------------- login rate limiting
  describe('POST /api/auth/login rate limiting', () => {
    it('returns 401 for the first 5 failed attempts and 429 for the 6th', async () => {
      for (let i = 1; i <= 5; i += 1) {
        const res = await request(app)
          .post('/api/auth/login')
          .send({ username: 'throttleuser', password: `wrong${i}` });
        assert.equal(res.status, 401, `attempt ${i} should be 401`);
        assert.equal(res.body.error, 'unauthorized', `attempt ${i} error should be 'unauthorized'`);
      }

      const locked = await request(app)
        .post('/api/auth/login')
        .send({ username: 'throttleuser', password: 'wrong6' });
      assert.equal(locked.status, 429, '6th attempt should be 429');
      assert.equal(locked.body.error, 'too_many_requests');
    });

    it('still returns 401 for a wrong-password login of another user (separate key)', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'parent1', password: 'wrong' });
      assert.equal(res.status, 401);
      assert.equal(res.body.error, 'unauthorized');
    });
  });
});
