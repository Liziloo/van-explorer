import { showLocationCard } from '../ui/location_card.js';

export function initMap(containerId, center) {
    const coords = Array.isArray(center) ? center : [center.latitude, center.longitude];
    const map = L.map(containerId).setView(coords, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    return map;
}

export function addMarkers(map, data) {
    const allPoints = [...data.stops, ...data.pois];
    allPoints.forEach(pt => {
        const coords = [pt.location.latitude, pt.location.longitude];
        const marker = L.marker(coords).addTo(map);
        marker.on('click', () => {
            showLocationCard(pt);
        });
    });
}

export function drawRoute(map, data) {
    const stopCoords = data.stops.map(s => [s.location.latitude, s.location.longitude]);
    L.polyline(stopCoords, { color: 'blue', weight: 3 }).addTo(map);
}

let vanMarker = null;

export function updateVanMarker(map, coords) {
    console.log('Map: Drawing van at', coords);
    const latlng = [coords.latitude, coords.longitude];
    if (vanMarker) {
        vanMarker.setLatLng(latlng);
    } else {
        vanMarker = L.marker(latlng, {
            zIndexOffset: 1000
        }).addTo(map);
    }
}
