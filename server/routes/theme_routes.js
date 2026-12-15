/**
 * theme_routes.js — app theme routes.
 *
 * Mount with:
 *   import { createThemeRouter } from './routes/theme_routes.js';
 *   app.use(createThemeRouter(db));
 *
 * GET    /api/theme — public; returns { theme, presets, customPresets }
 * PUT    /api/theme — parent only; validating and saving via saveTheme,
 *                     returns { theme }. Body is the theme object itself
 *                     ({ bgDark, secondary, accent, accentWarm, danger },
 *                     each a #rrggbb hex string); a wrapped { theme: {...} }
 *                     body is also accepted.
 * POST   /api/theme/presets — parent only; creates a custom preset via
 *                             createCustomTheme, returns 201
 *                             { preset, customPresets }.
 * DELETE /api/theme/presets/:id — parent only; deletes a custom preset via
 *                                 deleteCustomTheme, returns 200
 *                                 { customPresets }.
 */

import { Router } from 'express';
import { createAuthMiddleware } from '../middleware/auth.js';
import {
  getTheme,
  saveTheme,
  listCustomThemes,
  createCustomTheme,
  deleteCustomTheme,
  THEME_PRESETS,
} from '../services/theme_service.js';

export function createThemeRouter(db) {
  const router = Router();
  const { requireParent } = createAuthMiddleware(db);

  // ---------------------------------------------------------- GET /api/theme
  router.get('/api/theme', (req, res, next) => {
    try {
      res.status(200).json({
        theme: getTheme(db),
        presets: THEME_PRESETS,
        customPresets: listCustomThemes(db),
      });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------- PUT /api/theme
  router.put('/api/theme', requireParent, (req, res, next) => {
    const body = req.body ?? {};
    const input =
      body.theme && typeof body.theme === 'object' && !Array.isArray(body.theme)
        ? body.theme
        : body;

    try {
      const theme = saveTheme(db, input);
      res.status(200).json({ theme });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------------- POST /api/theme/presets
  router.post('/api/theme/presets', requireParent, (req, res, next) => {
    try {
      const { preset, customPresets } = createCustomTheme(db, req.body ?? {});
      res.status(201).json({ preset, customPresets });
    } catch (err) {
      next(err);
    }
  });

  // ------------------------------------------ DELETE /api/theme/presets/:id
  router.delete('/api/theme/presets/:id', requireParent, (req, res, next) => {
    try {
      const customPresets = deleteCustomTheme(db, req.params.id);
      res.status(200).json({ customPresets });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
