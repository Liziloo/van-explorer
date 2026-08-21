export function initMap(containerId, centerCoords) {
  const [lat, lng] = Array.isArray(centerCoords) ? centerCoords : [centerCoords.latitude, centerCoords.longitude];
  const map = L.map(containerId).setView([lat, lng], 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  return map;
}
