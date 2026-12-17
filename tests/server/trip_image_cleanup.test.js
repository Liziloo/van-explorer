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
import { createTrip, createLeg, createStop } from '../../server/repositories/trip_repository.js';

let db;
let app;
let uploadDir;

let parentUser;
let trip;
let leg;
let stop;

/** A tiny 8x8 blue PNG, generated once in setup via sharp. */
let pngBuffer;

/** Auth helper: log in and return the bearer token. */
async function login(username, password) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ username, password });
  if (res.status !== 200) throw new Error(`login failed for ${username}: ${res.status}`);
  return res.body.token;
}

describe('trip_image_cleanup', () => {
  before(async () => {
    db = openDb(':memory:');
    migrate(db);

    parentUser = createUser(db, {
      username: 'cleanupparent',
      displayName: 'Cleanup Parent',
      role: 'parent',
      password: 'parentpw123',
    });

    trip = createTrip(db, parentUser.id, { name: 'Cleanup Trip', description: '' });
    leg = createLeg(db, trip.id, parentUser.id, { name: 'Leg A', sort_order: 0 });
    stop = createStop(db, leg.id, parentUser.id, {
      name: 'Stop A',
      lat: 40.0,
      lng: -73.0,
      description: '',
    });

    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'van-explorer-cleanup-'));
    app = createApp({ db, uploadDir });

    pngBuffer = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 0, g: 128, b: 255 } },
    })
      .png()
      .toBuffer();
  });

  after(() => {
    db.close();
    fs.rmSync(uploadDir, { recursive: true, force: true });
  });

  it('removes image rows and WebP files when the parent deletes the trip', async () => {
    const token = await login('cleanupparent', 'parentpw123');

    // Upload a PNG to the stop.
    const up = await request(app)
      .post('/api/images')
      .set('Authorization', `Bearer ${token}`)
      .field('stop_id', String(stop.id))
      .attach('image', pngBuffer, { filename: 'stop.png', contentType: 'image/png' });

    assert.equal(up.status, 201);
    const imageId = up.body.image_id;
    assert.ok(imageId > 0, 'image_id present');

    const row = db.prepare('SELECT * FROM images WHERE id = ?').get(imageId);
    assert.ok(row, 'image row exists');
    assert.ok(row.web, 'web filename set');
    assert.ok(row.thumb, 'thumb filename set');

    const webPath = path.join(uploadDir, row.web);
    const thumbPath = path.join(uploadDir, row.thumb);
    assert.ok(fs.existsSync(webPath), 'web file exists before delete');
    assert.ok(fs.existsSync(thumbPath), 'thumb file exists before delete');

    // Delete the trip as the parent.
    const del = await request(app)
      .delete(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(del.status, 200);
    assert.equal(del.body.success, true);

    // The image row is cascaded away by migration 0004's FK constraints.
    const rowAfter = db.prepare('SELECT * FROM images WHERE id = ?').get(imageId);
    assert.equal(rowAfter, undefined, 'image row removed');

    // Both WebP files are cleaned up from disk.
    assert.equal(fs.existsSync(webPath), false, 'web file removed');
    assert.equal(fs.existsSync(thumbPath), false, 'thumb file removed');
  });
});
