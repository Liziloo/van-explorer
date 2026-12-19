// service-worker.js — production caching for Van Explorer.
//
// Strategy:
//   - Precache only the core app shell: index.html, styles/, and every
//     served src/ module (entry: src/app_bootstrap.js -> src/main.js).
//     No static trip JSON: trip/run data comes from /api/* at runtime.
//   - Network-first for page navigations (fresh index.html when online,
//     cached shell as the offline fallback) so a new deploy is picked up
//     as soon as the device is online instead of being pinned to an old
//     cached page.
//   - Network-first for same-origin app shell assets (/src/, /shared/,
//     /styles/) with a cache fallback when offline, so an upgraded deploy
//     always serves fresh modules/styles online even if a cache holds
//     stale copies.
//   - Cache-first for other static assets (same-origin styles, CDN
//     Leaflet scripts & styles) and for GET /api/images/* binary
//     responses, so visited images work offline.
//   - Network-only for all other /api/* JSON (including
//     /api/images/:id/meta): never served from cache, so auth,
//     parent/child authorization and run state stay current.
//   - On activate, delete every cache that is not the current one.
//
// CACHE_NAME is stamped at build time by `npm run build`
// (server/scripts/stamp_sw.js) with the package.json version + a
// deterministic content hash of the worker source and every APP_SHELL
// file, so each deploy gets a fresh cache. The value committed here is
// only a placeholder: the service worker is registered in production
// only, and the Docker build stamps the real value into the image.
const CACHE_NAME = 'van-explorer-dev';

const APP_SHELL = [
  './',
  './index.html',
  './shared/geo_utils.js',
  './styles/main.css',
  './styles/parent.css',
  './src/app_bootstrap.js',
  './src/main.js',
  './src/auth/auth_ui.js',
  './src/model/Constants.js',
  './src/parent/address_search.js',
  './src/parent/choice_editor.js',
  './src/parent/gps_source_panel.js',
  './src/parent/image_picker.js',
  './src/parent/leg_editor.js',
  './src/parent/live_run_panel.js',
  './src/parent/map_picker.js',
  './src/parent/poi_editor.js',
  './src/parent/stop_editor.js',
  './src/parent/theme_editor.js',
  './src/parent/time_ref_editor.js',
  './src/parent/trip_editor.js',
  './src/parent/trip_list.js',
  './src/parent/trip_origin.js',
  './src/parent/user_manager.js',
  './src/services/api_client.js',
  './src/services/deviation_detector.js',
  './src/services/discovery_service.js',
  './src/services/geographic_service.js',
  './src/services/location_service.js',
  './src/services/location_source.js',
  './src/services/map_config.js',
  './src/services/map_service.js',
  './src/services/offline_store.js',
  './src/services/route_progress.js',
  './src/services/route_service.js',
  './src/services/run_adapter.js',
  './src/services/run_sync.js',
  './src/services/sync_service.js',
  './src/services/theme_client.js',
  './src/services/time_engine.js',
  './src/ui/location_card.js',
];

// CDN libraries used by index.html. Runtime-cached on first successful
// fetch rather than precached, so a CDN outage cannot abort install.
const CDN_HOSTS = new Set(['unpkg.com']);
const STATIC_EXTENSIONS = new Set([
  'js', 'css', 'html', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'woff', 'woff2',
]);

function isImageRequest(url) {
  return url.pathname.startsWith('/api/images/') && !url.pathname.endsWith('/meta');
}

// App shell assets (/src/, /shared/, /styles/) are network-first with a cache
// fallback, so a stale cached copy can never keep an old panel/style alive
// online after a deploy.
function isNetworkFirstAssetRequest(url) {
  return url.origin === self.location.origin && (
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/shared/') ||
    url.pathname.startsWith('/styles/')
  );
}

function isCacheFirstRequest(url, request) {
  if (url.origin !== self.location.origin) {
    return CDN_HOSTS.has(url.hostname) &&
      (request.destination === 'script' || request.destination === 'style');
  }
  if (url.pathname.startsWith('/api/')) return false;
  if (url.pathname === '/' || url.pathname === '/index.html') {
    return true;
  }
  const ext = url.pathname.split('.').pop().toLowerCase();
  return STATIC_EXTENSIONS.has(ext);
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  // Only cache successful (or opaque cross-origin) responses; never cache
  // redirected responses (cache.put rejects them), and ignore write errors.
  if (response && ((response.ok && !response.redirected) || response.type === 'opaque')) {
    try {
      await cache.put(request, response.clone());
    } catch {
      /* ignore cache write errors */
    }
  }
  return response;
}

async function networkFirstShell(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && !response.redirected) {
      try {
        await cache.put(request, response.clone());
      } catch {
        /* ignore cache write errors */
      }
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request)
      || await cache.match('./index.html')
      || await cache.match('./');
    if (cached) return cached;
    throw err;
  }
}

async function networkFirstImage(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && !response.redirected) {
      try {
        await cache.put(request, response.clone());
      } catch {
        /* ignore cache write errors */
      }
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

async function networkFirstAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && !response.redirected) {
      try {
        await cache.put(request, response.clone());
      } catch {
        /* ignore cache write errors */
      }
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(APP_SHELL);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // /api/* JSON is network-only: do not intercept, cache, or serve stale.
  // (GET /api/images/* binaries are the sole, cache-first exception above.)
  if (url.origin === self.location.origin &&
      url.pathname.startsWith('/api/') && !isImageRequest(url)) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstShell(request));
    return;
  }

  if (isImageRequest(url)) {
    event.respondWith(networkFirstImage(request));
    return;
  }

  // Serve app shell assets network-first (cache fallback offline) so deploys
  // take effect on the next online load.
  if (isNetworkFirstAssetRequest(url)) {
    event.respondWith(networkFirstAsset(request));
    return;
  }

  if (!isCacheFirstRequest(url, request)) return;

  event.respondWith(cacheFirst(request));
});
