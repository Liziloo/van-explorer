const CACHE_NAME = 'van-explorer-v1';

const FILES_TO_CACHE = [
  './',
  './index.html',
  './styles/main.css',
  './src/main.js',
  './src/data_loader.js',
  './src/config.js',
  './src/services/map_service.js',
  './src/services/location_service.js',
  './src/services/route_service.js',
  './src/services/time_engine.js',
  './src/services/discovery_service.js',
  './src/services/geographic_service.js',
  './src/ui/location_card.js',
  './data/real-trip.json',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdn.jsdelivr.net/npm/polyline-encoded@0.0.9/Polyline.encoded.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(FILES_TO_CACHE))
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        // Check if we received a valid response
        // Note: Map tiles (cross-origin) often return type 'opaque' (status 0)
        // We cache them anyway so they are available offline.
        if (!networkResponse || (networkResponse.status !== 200 && networkResponse.type !== 'opaque')) {
          return networkResponse;
        }

        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseToCache);
        });

        return networkResponse;
      })
      .catch(() => {
        // Network failed, try the cache
        return caches.match(event.request);
      })
  );
});