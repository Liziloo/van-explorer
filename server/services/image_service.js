// server/services/image_service.js
// Image service — handles image uploads (WebP), external image registration,
// retrieval, and deletion. Server-side only: never exposes Google keys.

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

import { ApiError } from '../app.js';
import { insertImage, getImageById, deleteImageById, assertImageTargetOwner } from '../repositories/image_repository.js';
import config from '../config.js';

// Allowed upload MIME types (anything else is rejected before we touch the disk).
const UPLOAD_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/tiff',
  'image/avif',
  'image/heic',
];

// WebP output sizes. `withoutEnlargement` keeps small source images at their
// original size so we never upscale (and never lose quality).
const WEB_MAX_WIDTH = 1200;
const THUMB_MAX_WIDTH = 300;

const IMAGE_VARIANTS = ['web', 'thumb'];

/**
 * Factory for the image service.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {{ uploadDir?: string }} [options]
 */
export function createImageService(db, { uploadDir = config.uploadDir } = {}) {
  return {
    saveUploadedImage,
    saveExternalImage,
    getImageMeta,
    resolveImagePath,
    deleteImage,
  };

  // ---------------------------------------------------------------------------
  // Upload (stored as WebP: `<uuid>.web.webp` + `<uuid>.thumb.webp`)
  // ---------------------------------------------------------------------------

  /**
   * Validate, convert, and persist an uploaded image, then insert an image row.
   *
   * @param {number}   ownerId
   * @param {Buffer}   fileBuffer
   * @param {string}   mimeType
   * @param {{ stop_id?: number, poi_id?: number, choice_id?: number }} target
   * @returns {object} the inserted image row
   */
  async function saveUploadedImage(ownerId, fileBuffer, mimeType, target) {
    if (!UPLOAD_MIME_TYPES.includes(mimeType)) {
      throw ApiError.badRequest('mimeType', 'unsupported image type');
    }
    assertImageTargetOwner(db, ownerId, target);

    await fs.mkdir(uploadDir, { recursive: true });

    const uuid = crypto.randomUUID();
    const webName = `${uuid}.web.webp`;
    const thumbName = `${uuid}.thumb.webp`;

    let webMetadata;
    try {
      [webMetadata] = await Promise.all([
        sharp(fileBuffer)
          .resize({ width: WEB_MAX_WIDTH, withoutEnlargement: true })
          .webp()
          .toFile(path.join(uploadDir, webName)),
        sharp(fileBuffer)
          .resize({ width: THUMB_MAX_WIDTH, withoutEnlargement: true })
          .webp()
          .toFile(path.join(uploadDir, thumbName)),
      ]);
    } catch {
      // Invalid bytes (or any sharp failure): best-effort remove partial files.
      try {
        await fs.rm(path.join(uploadDir, webName), { force: true });
      } catch {
        // ignore cleanup failure
      }
      try {
        await fs.rm(path.join(uploadDir, thumbName), { force: true });
      } catch {
        // ignore cleanup failure
      }
      throw ApiError.badRequest('image', 'image could not be decoded');
    }

    return insertImage(db, {
      owner: ownerId,
      ...target,
      file: webName,
      web: webName,
      thumb: thumbName,
      ext_url: null,
      content_type: 'image/webp',
      width: webMetadata.width,
      height: webMetadata.height,
    });
  }

  // ---------------------------------------------------------------------------
  // External image (URL only — not stored on disk)
  // ---------------------------------------------------------------------------

  /**
   * Register an external image by URL.
   *
   * @param {number}   ownerId
   * @param {string}   extUrl
   * @param {{ stop_id?: number, poi_id?: number, choice_id?: number }} target
   * @returns {object} the inserted image row
   */
  function saveExternalImage(ownerId, extUrl, target) {
    let parsed;
    try {
      parsed = new URL(extUrl);
    } catch {
      parsed = null;
    }
    if (!parsed || parsed.protocol !== 'https:') {
      throw ApiError.badRequest('ext_url', 'must be an https URL');
    }
    assertImageTargetOwner(db, ownerId, target);

    return insertImage(db, {
      owner: ownerId,
      ...target,
      file: '',
      web: null,
      thumb: null,
      ext_url: extUrl,
      content_type: 'image/external',
      width: 0,
      height: 0,
    });
  }

  // ---------------------------------------------------------------------------
  // Lookup
  // ---------------------------------------------------------------------------

  /**
   * Return the public metadata for an image.
   *
   * @param {number} id
   * @returns {object}
   * @throws {ApiError}
   */
  function getImageMeta(id) {
    const row = getImageById(db, id);
    if (!row) throw ApiError.notFound();
    return {
      id: row.id,
      owner: row.owner,
      stop_id: row.stop_id,
      poi_id: row.poi_id,
      choice_id: row.choice_id,
      content_type: row.content_type,
      width: row.width,
      height: row.height,
      ext_url: row.ext_url,
      created_at: row.created_at,
    };
  }

  /**
   * Resolve the served URL/path for an image variant.
   *
   * External images return their `ext_url` directly; stored images return a
   * filesystem path under `uploadDir` (the basename is used so no directory
   * traversal is possible).
   *
   * @param {number} id
   * @param {'web' | 'thumb'} variant
   * @returns {string}
   * @throws {ApiError}
   */
  function resolveImagePath(id, variant) {
    if (!IMAGE_VARIANTS.includes(variant)) {
      throw ApiError.badRequest('variant', "must be 'web' or 'thumb'");
    }
    const row = getImageById(db, id);
    if (!row) throw ApiError.notFound();

    if (row.content_type === 'image/external') {
      return row.ext_url;
    }

    const name = row[variant];
    if (!name) throw ApiError.notFound();
    return path.join(uploadDir, path.basename(name));
  }

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------

  /**
   * Delete an image row (owner-checked) and remove its on-disk WebP files
   * if present.
   *
   * @param {number} id
   * @param {number} callerId
   * @throws {ApiError}
   */
  async function deleteImage(id, callerId) {
    const img = deleteImageById(db, id, callerId);

    for (const name of [img.web, img.thumb]) {
      if (!name) continue;
      const filePath = path.join(uploadDir, path.basename(name));
      try {
        await fs.unlink(filePath);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }

    return img;
  }
}

/**
 * Collect the stored image filenames for every image attached to a trip —
 * whether directly on a stop, on a trip POI, or on a choice inside a stop's
 * choice group. Used to clean up files on disk after a trip delete has
 * cascaded the image rows.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {number} tripId
 * @returns {Array<{ web: string | null, thumb: string | null }>}
 */
export function collectTripImageFiles(db, tripId) {
  return db.prepare(`
    SELECT i.web AS web, i.thumb AS thumb
    FROM images i
    LEFT JOIN stops s ON i.stop_id = s.id
    LEFT JOIN legs l ON s.leg_id = l.id
    LEFT JOIN pois p ON i.poi_id = p.id
    LEFT JOIN choices c ON i.choice_id = c.id
    LEFT JOIN choice_groups g ON c.group_id = g.id
    LEFT JOIN stops cs ON g.stop_id = cs.id
    LEFT JOIN legs cl ON cs.leg_id = cl.id
    WHERE l.trip_id = ? OR p.trip_id = ? OR cl.trip_id = ?
  `).all(tripId, tripId, tripId);
}

/**
 * Best-effort removal of image files from `uploadDir`. Missing files (ENOENT)
 * are ignored so cleanup is idempotent; any other filesystem error propagates
 * to the caller (which decides whether to swallow it).
 *
 * @param {string} uploadDir
 * @param {Array<{ web?: string | null, thumb?: string | null }>} rows
 * @returns {Promise<void>}
 */
export async function removeImageFiles(uploadDir, rows) {
  for (const row of rows ?? []) {
    for (const name of [row.web, row.thumb]) {
      if (!name) continue;
      const filePath = path.join(uploadDir, path.basename(name));
      try {
        await fs.unlink(filePath);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
  }
}

export default createImageService;
