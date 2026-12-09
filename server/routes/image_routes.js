/**
 * image_routes.js — image upload / retrieval routes.
 *
 * Mount with:
 *   import { createImageRouter } from './routes/image_routes.js';
 *   app.use(createImageRouter(db, { uploadDir }));
 */

import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { ApiError } from '../app.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { createImageService } from '../services/image_service.js';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Parse an optional positive-integer target ID (stop_id / poi_id / choice_id).
 * Accepts undefined, null, or a positive integer (also a clean numeric string,
 * since multipart fields always arrive as strings). Anything else is a 400.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {number | undefined}
 */
function parseTargetId(value, field) {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw ApiError.badRequest(field, 'must be a positive integer');
  }
  return num;
}

/**
 * Build the image router.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {{ uploadDir?: string }} [options]
 */
export function createImageRouter(db, { uploadDir } = {}) {
  const router = Router();
  const { requireAuth, requireParent } = createAuthMiddleware(db);
  const images = createImageService(db, { uploadDir });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES },
  });

  const singleImage = upload.single('image');

  /** Wrap the multer middleware: forward any MulterError as a 400 on 'image'. */
  function uploadImage(req, res, next) {
    singleImage(req, res, (err) => {
      if (err) {
        return next(ApiError.badRequest('image', err.message));
      }
      next();
    });
  }

  /** Shared handler for GET /api/images/:id and /api/images/:id/thumb. */
  function serveImage(req, res, next, variant) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return next(ApiError.badRequest('id', 'must be an integer'));
    }

    let filePath;
    try {
      filePath = images.resolveImagePath(id, variant);
    } catch (err) {
      return next(err);
    }

    if (
      filePath.startsWith('http://') ||
      filePath.startsWith('https://')
    ) {
      return res.redirect(302, filePath);
    }

    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.sendFile(path.resolve(filePath), (err) => {
      if (err) {
        return next(ApiError.notFound());
      }
      return undefined;
    });
  }

  // ---------------------------------------------------------- POST /api/images
  router.post(
    '/api/images',
    requireParent,
    uploadImage,
    async (req, res, next) => {
      let target = {
        stop_id: parseTargetId(req.body?.stop_id, 'stop_id'),
        poi_id: parseTargetId(req.body?.poi_id, 'poi_id'),
        choice_id: parseTargetId(req.body?.choice_id, 'choice_id'),
      };

      const ownerId = req.user.user_id;

      try {
        let row;
        if (req.file) {
          row = await images.saveUploadedImage(
            ownerId,
            req.file.buffer,
            req.file.mimetype,
            target,
          );
        } else if (typeof req.body?.ext_url === 'string' && req.body.ext_url !== '') {
          row = images.saveExternalImage(ownerId, req.body.ext_url, target);
        } else {
          throw ApiError.badRequest('image', 'multipart upload or ext_url is required');
        }

        res.status(201).json({
          image_id: row.id,
          width: row.width,
          height: row.height,
          content_type: row.content_type,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // ----------------------------------------------------- GET /api/images/:id/meta
  router.get('/api/images/:id/meta', requireAuth, (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return next(ApiError.badRequest('id', 'must be an integer'));
    }
    try {
      res.json(images.getImageMeta(id));
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------- GET /api/images/:id
  router.get('/api/images/:id', requireAuth, (req, res, next) =>
    serveImage(req, res, next, 'web'),
  );

  // ----------------------------------------------- GET /api/images/:id/thumb
  router.get('/api/images/:id/thumb', requireAuth, (req, res, next) =>
    serveImage(req, res, next, 'thumb'),
  );

  // ------------------------------------------------------ DELETE /api/images/:id
  router.delete('/api/images/:id', requireParent, (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return next(ApiError.badRequest('id', 'must be an integer'));
    }
    images.deleteImage(id, req.user.user_id)
      .then(() => res.json({ success: true }))
      .catch(next);
  });

  return router;
}

export default createImageRouter;