import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { createUser } from '../../server/services/auth_service.js';

let db;
let app;
let uploadDir;

/** Seeded definition rows owned by imgparent, used as image targets. */
let stopId;
let poiId;

/** A tiny 8x8 red PNG, generated once in setup via sharp. */
let pngBuffer;

/** Auth helper: log in and return the bearer token. */
async function login(username, password) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ username, password });
  if (res.status !== 200) throw new Error(`login failed for ${username}: ${res.status}`);
  return res.body.token;
}

function seedUsers() {
  const parent = createUser(db, {
    username: 'imgparent',
    displayName: 'Image Parent',
    role: 'parent',
    password: 'parentpw123',
  });
  const child = createUser(db, {
    username: 'imgchild',
    displayName: 'Image Child',
    role: 'child',
    password: 'childpw123',
  });
  return { parent, child };
}

describe('image_routes', () => {
  before(async () => {
    db = openDb(':memory:');
    migrate(db);
    const { parent } = seedUsers();

    // Seed a trip/leg/stop and a POI owned by imgparent for image targets.
    const tripId = db.prepare(
      "INSERT INTO trips (owner, name, description, sort_order, created_at, updated_at) VALUES (?, 'Image Trip', '', 0, '', '')"
    ).run(parent.id).lastInsertRowid;
    const legId = db.prepare("INSERT INTO legs (trip_id, name, sort_order) VALUES (?, 'Leg A', 0)").run(tripId).lastInsertRowid;
    stopId = db.prepare(
      "INSERT INTO stops (leg_id, name, lat, lng, description, sort_order) VALUES (?, 'Stop A', 40.0, -73.0, '', 0)"
    ).run(legId).lastInsertRowid;
    poiId = db.prepare(
      "INSERT INTO pois (trip_id, leg_id, name, lat, lng, description, category, unlock_radius_m, sort_order) VALUES (?, ?, 'Poi A', 41.0, -74.0, '', 'other', 500, 0)"
    ).run(tripId, legId).lastInsertRowid;

    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'van-explorer-img-'));
    app = createApp({ db, uploadDir });

    // Generate a tiny valid PNG (8x8) with sharp.
    pngBuffer = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
  });

  after(() => {
    db.close();
    fs.rmSync(uploadDir, { recursive: true, force: true });
  });

  // ------------------------------------------------------ POST /api/images (parent)
  describe('POST /api/images (parent upload)', () => {
    it('returns 201 and creates a stored image row', async () => {
      const token = await login('imgparent', 'parentpw123');

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .field('ext_url', '')
        .field('stop_id', String(stopId))
        .attach('image', pngBuffer, { filename: 'test.png', contentType: 'image/png' });

      assert.equal(res.status, 201);
      assert.ok(res.body.image_id > 0, 'image_id present');
      assert.equal(res.body.content_type, 'image/webp');
      assert.ok(res.body.width > 0, 'width present');
      assert.ok(res.body.height > 0, 'height present');

      const row = db.prepare('SELECT * FROM images WHERE id = ?').get(res.body.image_id);
      assert.ok(row);
      const parentUser = db.prepare('SELECT id FROM users WHERE username = ?').get('imgparent');
      assert.equal(row.owner, parentUser.id);
      assert.ok(row.web, 'web filename set');
      assert.ok(row.thumb, 'thumb filename set');

      assert.ok(fs.existsSync(path.join(uploadDir, row.web)));
      assert.ok(fs.existsSync(path.join(uploadDir, row.thumb)));
    });
  });

  // ------------------------------------------------------ POST /api/images (missing target)
  describe('POST /api/images (missing target)', () => {
    it('returns 400 when no target is provided', async () => {
      const token = await login('imgparent', 'parentpw123');

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .attach('image', pngBuffer, { filename: 'no-target.png', contentType: 'image/png' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid');
      assert.equal(res.body.field, 'target');
    });
  });

  // ------------------------------------------------------ POST /api/images (child blocked)
  describe('POST /api/images (child blocked)', () => {
    it('returns 403 for a child user', async () => {
      const token = await login('imgchild', 'childpw123');

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .field('ext_url', '')
        .field('stop_id', String(stopId))
        .attach('image', pngBuffer, { filename: 'test.png', contentType: 'image/png' });

      assert.equal(res.status, 403);
      assert.equal(res.body.error, 'forbidden');
    });
  });

  // ------------------------------------------------------ GET /api/images/:id (child)
  describe('GET /api/images/:id (child read)', () => {
    let imageId;
    let childToken;

    before(async () => {
      const parentToken = await login('imgparent', 'parentpw123');
      const up = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${parentToken}`)
        .field('stop_id', String(stopId))
        .attach('image', pngBuffer, { filename: 'child-read.png', contentType: 'image/png' });
      imageId = up.body.image_id;
      childToken = await login('imgchild', 'childpw123');
    });

    it('returns 200 with the image body', async () => {
      const res = await request(app)
        .get(`/api/images/${imageId}`)
        .set('Authorization', `Bearer ${childToken}`);

      assert.equal(res.status, 200);
      assert.ok(res.headers['content-type'].includes('image/webp'));
      assert.ok(res.body.length > 0, 'non-empty body');
    });

    it('returns 200 for the thumb variant', async () => {
      const res = await request(app)
        .get(`/api/images/${imageId}/thumb`)
        .set('Authorization', `Bearer ${childToken}`);

      assert.equal(res.status, 200);
      assert.ok(res.headers['content-type'].includes('image/webp'));
      assert.ok(res.body.length > 0, 'non-empty body');
    });

    it('returns 200 for /meta with image metadata', async () => {
      const res = await request(app)
        .get(`/api/images/${imageId}/meta`)
        .set('Authorization', `Bearer ${childToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.id, imageId);
      assert.equal(res.body.content_type, 'image/webp');
      assert.ok(res.body.width > 0);
      assert.ok(res.body.height > 0);
      assert.equal(res.body.ext_url, null);
    });
  });

  // ------------------------------------------------------ invalid MIME
  describe('POST /api/images (invalid MIME)', () => {
    it('returns 400 for an unsupported MIME type', async () => {
      const token = await login('imgparent', 'parentpw123');

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .field('stop_id', String(stopId))
        .attach('image', Buffer.from('not an image'), {
          filename: 'malicious.txt',
          contentType: 'text/plain',
        });

      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid');
      assert.equal(res.body.field, 'mimeType');
    });
  });

  // ------------------------------------------------------ invalid image bytes
  describe('POST /api/images (invalid image bytes)', () => {
    it('returns 400 when an allowed MIME type contains invalid bytes', async () => {
      const token = await login('imgparent', 'parentpw123');
      const before = db.prepare('SELECT COUNT(*) AS count FROM images').get().count;

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .field('stop_id', String(stopId))
        .attach('image', Buffer.from('definitely not an image'), {
          filename: 'bad.png',
          contentType: 'image/png',
        });

      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid');
      assert.equal(res.body.field, 'image');

      const after = db.prepare('SELECT COUNT(*) AS count FROM images').get().count;
      assert.equal(after, before, 'no images row created for the rejected upload');
    });
  });

  // ------------------------------------------------------ multiple FK targets
  describe('POST /api/images (multiple FK targets)', () => {
    it('returns 400 when both stop_id and poi_id are provided', async () => {
      const token = await login('imgparent', 'parentpw123');

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .field('stop_id', String(stopId))
        .field('poi_id', String(poiId))
        .attach('image', pngBuffer, { filename: 'fk-test.png', contentType: 'image/png' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid');
      assert.equal(res.body.field, 'target');
    });
  });

  // ------------------------------------------------------ ext_url
  describe('POST /api/images (ext_url)', () => {
    it('returns 201 for a valid external URL', async () => {
      const token = await login('imgparent', 'parentpw123');

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .field('ext_url', 'https://example.com/photo.jpg')
        .field('poi_id', String(poiId));

      assert.equal(res.status, 201);
      assert.ok(res.body.image_id > 0);
      assert.equal(res.body.content_type, 'image/external');

      const row = db.prepare('SELECT * FROM images WHERE id = ?').get(res.body.image_id);
      assert.equal(row.ext_url, 'https://example.com/photo.jpg');
      assert.equal(row.file, '');
    });

    it('redirects (302) to the external URL when GET /api/images/:id is called', async () => {
      const parentToken = await login('imgparent', 'parentpw123');
      const extUrl = 'https://example.com/redirect-test.jpg';

      const create = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${parentToken}`)
        .field('ext_url', extUrl)
        .field('poi_id', String(poiId));
      const imageId = create.body.image_id;

      const childToken = await login('imgchild', 'childpw123');
      const res = await request(app)
        .get(`/api/images/${imageId}`)
        .set('Authorization', `Bearer ${childToken}`);

      assert.equal(res.status, 302);
      assert.equal(res.headers.location, extUrl);
    });

    it('accepts a JSON ext_url body with a target', async () => {
      const token = await login('imgparent', 'parentpw123');

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .send({ ext_url: 'https://example.com/json.jpg', poi_id: poiId });

      assert.equal(res.status, 201);
      assert.ok(res.body.image_id > 0);
      assert.equal(res.body.content_type, 'image/external');
    });

    it('returns 400 for an http (non-https) external URL', async () => {
      const token = await login('imgparent', 'parentpw123');

      const res = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .send({ ext_url: 'http://example.com/photo.jpg', poi_id: poiId });

      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid');
      assert.equal(res.body.field, 'ext_url');
    });
  });

  // ------------------------------------------------------ DELETE /api/images/:id
  describe('DELETE /api/images/:id', () => {
    it('parent can delete their own image (200), then 404 on second delete', async () => {
      const token = await login('imgparent', 'parentpw123');

      const up = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${token}`)
        .field('stop_id', String(stopId))
        .attach('image', pngBuffer, { filename: 'delete-test.png', contentType: 'image/png' });
      const imageId = up.body.image_id;

      const del = await request(app)
        .delete(`/api/images/${imageId}`)
        .set('Authorization', `Bearer ${token}`);
      assert.equal(del.status, 200);
      assert.equal(del.body.success, true);

      const row = db.prepare('SELECT * FROM images WHERE id = ?').get(imageId);
      assert.equal(row, undefined);

      const delAgain = await request(app)
        .delete(`/api/images/${imageId}`)
        .set('Authorization', `Bearer ${token}`);
      assert.equal(delAgain.status, 404);
    });

    it('child gets 403 when trying to delete a parent-owned image', async () => {
      const parentToken = await login('imgparent', 'parentpw123');
      const up = await request(app)
        .post('/api/images')
        .set('Authorization', `Bearer ${parentToken}`)
        .field('stop_id', String(stopId))
        .attach('image', pngBuffer, { filename: 'child-del.png', contentType: 'image/png' });
      const imageId = up.body.image_id;

      const childToken = await login('imgchild', 'childpw123');
      const res = await request(app)
        .delete(`/api/images/${imageId}`)
        .set('Authorization', `Bearer ${childToken}`);

      assert.equal(res.status, 403);
      assert.equal(res.body.error, 'forbidden');
    });
  });
});
