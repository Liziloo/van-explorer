import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const AUTH_MODES = ['local', 'proxy', 'both'];

function envString(name, fallback) {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

function envPort(name, fallback) {
  const parsed = Number.parseInt(envString(name, String(fallback)), 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) return fallback;
  return parsed;
}

function parseTrustedProxyIps(raw) {
  return raw
    .split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);
}

const rawAuthMode = envString('AUTH_MODE', 'local').toLowerCase();
const authMode = AUTH_MODES.includes(rawAuthMode) ? rawAuthMode : 'local';

/**
 * Server configuration, loaded from environment variables with the safe
 * defaults from docs/spec-api.md ("Environment Variables").
 *
 * Note: `GOOGLE_ROUTES_API_KEY` is server-side only and must never be
 * returned to the client (e.g. via /api/config) or embedded in client files.
 */
const config = {
  env: envString('NODE_ENV', 'development'),
  isProduction: envString('NODE_ENV', 'development') === 'production',
  port: envPort('PORT', 3000),

  // Resolved relative to the project root so the server behaves the same
  // no matter where it is launched from.
  dbPath: path.resolve(rootDir, envString('DB_PATH', './data/app.db')),
  uploadDir: path.resolve(rootDir, envString('UPLOAD_DIR', './data/uploads')),

  authMode,
  trustedProxyIps: parseTrustedProxyIps(envString('TRUSTED_PROXY_IPS', '127.0.0.1')),

  // Server-side only; never expose via /api/config or any client bundle.
  googleRoutesApiKey: process.env.GOOGLE_ROUTES_API_KEY || '',

  // Server-side only; can point at a self-hosted Photon instance.
  photonUrl: envString('PHOTON_URL', 'https://photon.komoot.io/api'),

  // Server-side only User-Agent for Nominatim requests. Nominatim's usage
  // policy asks for a valid contact (URL or email) here, so deployments
  // should set GEOCODE_USER_AGENT to include their own contact info.
  geocodeUserAgent: envString('GEOCODE_USER_AGENT', 'VanExplorer/2.0 (self-hosted road-trip app)'),

  // Public config value. Must be an OSM-compliant tile URL template; the
  // default is the canonical tile.openstreetmap.org host (see the OSM tile
  // usage policy).
  tileUrl: envString('TILE_URL', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
};

export default config;
export { config };