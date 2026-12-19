import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createApp } from '../../server/app.js';

/**
 * Static front-end serving: the app should serve the vanilla front end
 * (index.html, src/, styles/, service-worker.js) and nothing from the
 * server internals (server/, data/, .env, package.json).
 *
 * Each test file gets its own :memory: database, closed at the end.
 */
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

describe('static front end', () => {
  it('GET / returns 200 with the index.html markup', async () => {
    const res = await request(app).get('/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.text, /<title>Van Explorer<\/title>/);
    assert.match(res.text, /src="src\/app_bootstrap\.js"/);
    assert.match(res.text, /href="styles\/main\.css"/);
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
  });

  it('GET /styles/main.css returns 200 no-store', async () => {
    const res = await request(app).get('/styles/main.css');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/css/);
    assert.match(res.headers['cache-control'], /no-store/);
    assert.ok(res.text.length > 0, 'expected a non-empty stylesheet body');
  });

  it('GET /src/main.js returns 200 no-store', async () => {
    const res = await request(app).get('/src/main.js');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /javascript/);
    assert.match(res.headers['cache-control'], /no-store/);
  });

  it('GET /shared/geo_utils.js returns 200 no-store', async () => {
    const res = await request(app).get('/shared/geo_utils.js');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /javascript/);
    assert.match(res.headers['cache-control'], /no-store/);
    assert.ok(res.text.includes('export function haversineMeters'));
  });

  it('GET /service-worker.js returns 200 no-store', async () => {
    const res = await request(app).get('/service-worker.js');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /javascript/);
    assert.match(res.headers['cache-control'], /no-store/);
  });

  it('GET /server/config.js returns 404 (server internals are not exposed)', async () => {
    const res = await request(app).get('/server/config.js');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'not_found' });
  });

  it('GET /data/sample-trip.json returns 404 (data directory is not exposed)', async () => {
    const res = await request(app).get('/data/sample-trip.json');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'not_found' });
  });

  it('GET /.env returns 404 (dotfiles are not exposed)', async () => {
    const res = await request(app).get('/.env');
    assert.equal(res.status, 404);
  });

  it('GET /package.json returns 404 (package.json is not exposed)', async () => {
    const res = await request(app).get('/package.json');
    assert.equal(res.status, 404);
  });

  it('GET /index.html returns 200 with the index.html markup', async () => {
    const res = await request(app).get('/index.html');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.text, /<title>Van Explorer<\/title>/);
  });

  it('GET /service-worker.js allows Leaflet CDNs via CSP but GET / does not', async () => {
    const swRes = await request(app).get('/service-worker.js');
    assert.equal(swRes.status, 200);
    assert.match(swRes.headers['content-security-policy'], /https:\/\/unpkg\.com/);

    const indexRes = await request(app).get('/');
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.headers['content-security-policy'], /connect-src 'self'/);
    // The global CSP allows unpkg.com for script/style/img (Leaflet), but
    // connect-src for pages must remain 'self' only — the relaxed
    // connect-src is scoped to the service-worker script alone.
    const connectSrc = indexRes.headers['content-security-policy']
      .split(';')
      .map((directive) => directive.trim())
      .find((directive) => directive.startsWith('connect-src'));
    assert.ok(connectSrc);
    assert.doesNotMatch(connectSrc, /https:\/\/unpkg\.com/);
  });

  it('GET / sets restrictive CSP directives for plugins, base URI, framing and forms', async () => {
    const res = await request(app).get('/');
    assert.equal(res.status, 200);
    const csp = res.headers['content-security-policy'];
    assert.ok(csp, 'expected a content-security-policy header');
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /base-uri 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /form-action 'self'/);
  });

  it('GET / does not load polyline-encoded or allow jsDelivr scripts', async () => {
    const res = await request(app).get('/');
    assert.equal(res.status, 200);
    assert.doesNotMatch(res.text, /polyline-encoded/);
    assert.doesNotMatch(res.text, /cdn\.jsdelivr\.net/);

    const csp = res.headers['content-security-policy'];
    assert.ok(csp, 'expected a content-security-policy header');
    const scriptSrc = csp
      .split(';')
      .map((directive) => directive.trim())
      .find((directive) => directive.startsWith('script-src'));
    assert.ok(scriptSrc, 'expected a script-src directive');
    assert.doesNotMatch(scriptSrc, /cdn\.jsdelivr\.net/);
    assert.match(scriptSrc, /https:\/\/unpkg\.com/);
  });
});