import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'module';
import { config } from './config.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth_routes.js';
import { createImageRouter } from './routes/image_routes.js';
import { createImageService } from './services/image_service.js';
import { createTripRouter } from './routes/trip_routes.js';
import { createTripContentRouter } from './routes/trip_content_routes.js';
import { createRunRouter } from './routes/run_routes.js';
import { createThemeRouter } from './routes/theme_routes.js';
import { createGpsSourceRouter } from './routes/gps_source_routes.js';
import { createLocationHookRouter } from './routes/location_hook_routes.js';
import { createRouteService } from './services/route_service.js';

const require_ = createRequire(import.meta.url);
const appVersion = require_('../package.json').version;

/**
 * Typed API error matching the JSON error shapes from docs/spec-api.md:
 *   400 {"error":"invalid","field":"<name>"}
 *   401 {"error":"unauthorized"}
 *   403 {"error":"forbidden","reason":"role|owner"}
 *   404 {"error":"not_found"}
 */
export class ApiError extends Error {
  constructor(status, error, extra = {}) {
    super(extra.reason ? `${error}: ${extra.reason}` : error);
    this.status = status;
    this.error = error;
    this.field = extra.field;
    this.reason = extra.reason;
  }

  static badRequest(field, message) {
    return new ApiError(400, 'invalid', { field, message });
  }

  static unauthorized() {
    return new ApiError(401, 'unauthorized');
  }

  static forbidden(reason) {
    return new ApiError(403, 'forbidden', { reason });
  }

  static notFound() {
    return new ApiError(404, 'not_found');
  }
}

/**
 * Build the Express app (kept separate from index.js so tests can import
 * the app without binding a port).
 *
 * @param {{ db?: import('better-sqlite3').Database, uploadDir?: string, routeService?: { computeRoute: Function } }} [options]
 */
export function createApp({ db, uploadDir, routeService } = {}) {
  const app = express();

  app.disable('x-powered-by');

  // When identity may come from a trusted proxy, trust only the configured
  // proxy IPs so req.ip reflects the real client address.
  if (config.authMode !== 'local' && config.trustedProxyIps.length > 0) {
    app.set('trust proxy', config.trustedProxyIps.join(','));
  }

  // Security + parsing middleware (JSON bodies, urlencoded forms, cookies).
  // CSP is tuned so the vanilla front end works: 'self' scripts plus the CDN
  // host index.html pulls Leaflet from, inline + CDN styles,
  // local/data/blob/external images (map tiles, favicons, POI photos), and
  // same-origin fetches.
  app.use(
    helmet({
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", 'https://unpkg.com'],
          'style-src': ["'self'", "'unsafe-inline'", 'https://unpkg.com'],
          'img-src': [
            "'self'",
            'data:',
            'blob:',
            'https://*.tile.openstreetmap.org',
            'https://unpkg.com',
            'https:',
          ],
          'connect-src': ["'self'"],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'frame-ancestors': ["'none'"],
          'form-action': ["'self'"],
        },
      },
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // ---------------------------------------------------------------- routes

  // GET /api/health — public; spec response: { status: "ok", db: "ok" }
  app.get('/api/health', (req, res) => {
    if (!db) {
      return res.status(503).json({ status: 'error', db: 'unavailable' });
    }
    try {
      db.prepare('SELECT 1').get();
      res.status(200).json({ status: 'ok', db: 'ok' });
    } catch (err) {
      res.status(503).json({ status: 'error', db: 'unavailable' });
    }
  });

  // GET /api/config — public; returns environment, app version and tile URL
  // (never secrets or other server-side config values).
  app.get('/api/config', (req, res) => {
    res.status(200).json({ env: config.env, appVersion, tileUrl: config.tileUrl });
  });

  // --------------------------------------------------------- auth (db required)
  if (db) {
    const { authenticateRequest } = createAuthMiddleware(db);
    app.use(authenticateRequest);
    app.use(createAuthRouter(db));
    app.use(createImageRouter(db, { uploadDir }));
    app.use(createTripRouter(db, { uploadDir }));
    app.use(createTripContentRouter(db));
    app.use(createRunRouter(db, { routeService: routeService ?? createRouteService(db) }));
    app.use(createThemeRouter(db));
    app.use(createGpsSourceRouter(db));
    app.use(createLocationHookRouter(db));
  }

  // ------------------------------------------------------------- static front end
  // Mounted before the 404 handler and served explicitly (no express.static at
  // the project root) so only front-end files are exposed: index.html, src/,
  // styles/, shared/, and service-worker.js. server/, data/, .env, and
  // package.json are never served.
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(projectRoot, 'index.html')));
  // App modules are no-store so browsers and reverse proxies always re-fetch
  // the current file after a deploy (the service worker also treats /src/ as
  // network-first with a cache fallback for offline use).
  app.use('/src', express.static(path.join(projectRoot, 'src'), {
    index: false,
    setHeaders: (res) => res.setHeader('Cache-Control', 'no-store'),
  }));
  app.use('/styles', express.static(path.join(projectRoot, 'styles'), { index: false }));
  app.use('/shared', express.static(path.join(projectRoot, 'shared'), { index: false }));
  app.get('/service-worker.js', (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' https://unpkg.com https://cdn.jsdelivr.net",
    );
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(projectRoot, 'service-worker.js'));
  });

  // 404 for anything unknown — JSON, per spec.
  app.use((req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  // ------------------------------------------------- centralized error handling
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // Malformed JSON body from express.json()
    if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res.status(400).json({ error: 'invalid', field: 'body' });
    }
    // Payload over the 1mb body limit
    if (err.type === 'entity.too.large') {
      return res.status(400).json({ error: 'invalid', field: 'body' });
    }

    const status = Number.isInteger(err.status) ? err.status : 500;
    const payload = { error: err.error || (status === 400 ? 'invalid' : 'internal_error') };
    if (err.field) payload.field = err.field;
    if (err.reason) payload.reason = err.reason;

    if (status >= 500) {
      console.error(`[van-explorer] ${req.method} ${req.originalUrl} failed:`, err);
    }

    if (res.headersSent) {
      return;
    }
    res.status(status).json(payload);
  });

  return app;
}

export default createApp;