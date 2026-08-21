export function initMap(containerId, centerCoords) {
  const [lat, lng] = Array.isArray(centerCoords) ? centerCoords : [centerCoords.latitude, centerCoords.longitude];
  const map = L.map(containerId).setView([lat, lng], 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  return map;
}

/**
 * Place a marker for every Stop and POI in the data.
 * Binds a popup showing the name.
 * @param {object} data - The loaded trip data (contains stops and pois arrays)
 */
export function addMarkers(data) {
  const map = L.map('map'); // not ideal, but we need a reference; we'll store it globally or pass it
  // For simplicity, we'll assume the map is stored on window.__map
  const mapRef = window.__map;
  if (!mapRef) return;

  // Add markers for stops
  if (data.stops) {
    data.stops.forEach(stop => {
      const marker = L.marker([stop.location.latitude, stop.location.longitude])
        .addTo(mapRef)
        .bindPopup(`<b>${stop.name}</b>`);
    });
  }

  // Add markers for POIs
  if (data.pois) {
    data.pois.forEach(poi => {
      const marker = L.marker([poi.location.latitude, poi.location.longitude])
        .addTo(mapRef)
        .bindPopup(`<b>${poi.name}</b>`);
    });
  }
}

/**
 * Draw a blue polyline connecting the stops in order.
 * @param {object} data - The loaded trip data (contains stops array)
 */
export function drawRoute(data) {
  const mapRef = window.__map;
  if (!mapRef) return;

  if (!data.stops || data.stops.length < 2) return;

  const latLngs = data.stops.map(stop => [stop.location.latitude, stop.location.longitude]);

  L.polyline(latLngs, { color: 'blue', weight: 3 }).addTo(mapRef);
}
