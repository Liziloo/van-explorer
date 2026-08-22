import { showLocationCard } from '../ui/location_card.js';

const poiMarkers = {};

export function initMap(containerId, center) {
    const coords = Array.isArray(center) ? center : [center.latitude, center.longitude];
    // Use Cincinnati coordinates as default to avoid flickering to London
    const defaultCoords = [39.2031, -84.5120];
    const map = L.map(containerId).setView(defaultCoords, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    return map;
}

export function addMarkers(map, data, discoveredIds) {
    const allPoints = [...data.stops, ...data.pois];
    allPoints.forEach(pt => {
        const coords = [pt.location.latitude, pt.location.longitude];
        const marker = L.marker(coords).addTo(map);
        marker.on('click', () => {
            showLocationCard(pt, discoveredIds);
        });
        // Store POI markers for later discovery styling
        if (data.pois && data.pois.includes(pt)) {
            poiMarkers[pt.id] = marker;
        }
    });
}

export function markAsDiscovered(poiId) {
    const marker = poiMarkers[poiId];
    if (!marker) return;
    // Change marker icon to a gold star
    const starIcon = L.divIcon({
        className: 'discovered-poi-icon',
        html: '⭐',
        iconSize: [30, 30],
        iconAnchor: [15, 15]
    });
    marker.setIcon(starIcon);
}

export function drawRoute(map, routeData) {
    if (routeData.polyline) {
        const polyline = L.Polyline.fromEncoded(routeData.polyline, { color: '#007bff', weight: 6, opacity: 0.7 }).addTo(map);
        // The polyline has been drawn; return the decoded LatLng objects
        return polyline.getLatLngs();
    } else if (routeData.stops) {
        const stopCoords = routeData.stops.map(s => L.latLng(s.location.latitude, s.location.longitude));
        L.polyline(stopCoords, { color: 'blue', weight: 3 }).addTo(map);
        return stopCoords;
    }
    return [];
}

let vanMarker = null;

export function updateVanMarker(map, coords) {
    console.log('Map: Drawing van at', coords);
    const latlng = [coords.latitude, coords.longitude];
    // Ensure we only move the existing van marker, not remove other layers
    if (vanMarker) {
        vanMarker.setLatLng(latlng);
    } else {
        vanMarker = L.marker(latlng, {
            zIndexOffset: 1000
        }).addTo(map);
    }
    map.panTo(latlng, { animate: true, duration: 0.5 });
}
