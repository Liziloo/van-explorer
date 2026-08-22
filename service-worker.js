self.registration.unregister();
const CACHE_NAME = 'van-explorer-v2';

const FILES_TO_CACHE = [
  '/',
  'styles/main.css',
  'src/main.js',
  'src/data_loader.js',
  'src/services/map_service.js',
  'src/services/location_service.js',
  'src/services/route_service.js',
  'src/services/time_engine.js',
  'src/services/discovery_service.js',
  'src/ui/location_card.js',
  'data/real-trip.json',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(FILES_TO_CACHE);
    })
  );
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request).then((response) => {
      return response || fetch(event.request).then((networkResponse) => {
        return caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, networkResponse.clone());
          return networkResponse;
        });
      });
    })
  );
});
