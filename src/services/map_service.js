import { showLocationCard } from '../ui/location_card.js';

const poiMarkers = {};
let markers = [];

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

export function clearMarkers(map) {
    markers.forEach(m => {
        if (map.hasLayer(m)) {
            map.removeLayer(m);
        }
    });
    markers = [];
}

function getLegRouteCoordinates(leg, data, routePoints) {
    if (!routePoints || routePoints.length === 0) return null;
    const startStop = data.stops.find(s => s.id === leg.startStopId);
    const endStop = data.stops.find(s => s.id === leg.endStopId);
    if (!startStop || !endStop) return null;

    const startLatLng = L.latLng(startStop.location.latitude, startStop.location.longitude);
    const endLatLng = L.latLng(endStop.location.latitude, endStop.location.longitude);

    let startIdx = -1;
    let endIdx = -1;

    for (let i = 0; i < routePoints.length; i++) {
        const pt = routePoints[i];
        const latLng = pt.lat ? L.latLng(pt.lat, pt.lng) : pt;
        if (startIdx === -1 && latLng.distanceTo(startLatLng) < 0.001) {
            startIdx = i;
        }
        if (startIdx !== -1 && latLng.distanceTo(endLatLng) < 0.001) {
            endIdx = i;
            break;
        }
    }

    if (startIdx === -1 || endIdx === -1) return null;
    return routePoints.slice(startIdx, endIdx + 1);
}

export function drawLegMarkers(legIdx, map, data, discoveredIds) {
    // Always show stops
    data.stops.forEach(stop => {
        const coords = [stop.location.latitude, stop.location.longitude];
        const marker = L.marker(coords).addTo(map);
        marker.on('click', () => {
            showLocationCard(stop, discoveredIds);
        });
        markers.push(marker);
    });

    // Show POIs for the current leg only
    const leg = data.trip.legs[legIdx];
    if (leg && leg.poiIds) {
        leg.poiIds.forEach(poiId => {
            const poi = data.pois.find(p => p.id === poiId);
            if (!poi) return;
            const coords = [poi.location.latitude, poi.location.longitude];
            const marker = L.marker(coords).addTo(map);
            marker.on('click', () => {
                showLocationCard(poi, discoveredIds);
            });
            markers.push(marker);
            poiMarkers[poi.id] = marker;
        });
    }

    // Zoom to the current leg's start and end stops
    if (leg) {
        const startStop = data.stops.find(s => s.id === leg.startStopId);
        const endStop = data.stops.find(s => s.id === leg.endStopId);
        if (startStop && endStop) {
            const bounds = L.latLngBounds(
                [startStop.location.latitude, startStop.location.longitude],
                [endStop.location.latitude, endStop.location.longitude]
            );
            map.fitBounds(bounds, { padding: [30, 30] });
        }
    }
}

export function updateMapView(map, data, legIndex, discoveredIds, routePoints) {
    clearMarkers(map);
    const leg = data.trip.legs[legIndex];
    if (!leg) return;

    const startStop = data.stops.find(s => s.id === leg.startStopId);
    const endStop = data.stops.find(s => s.id === leg.endStopId);

    // Draw route for current leg only
    if (routePoints && routePoints.length > 0) {
        const legCoords = getLegRouteCoordinates(leg, data, routePoints);
        if (legCoords && legCoords.length > 0) {
            L.polyline(legCoords, { color: '#007bff', weight: 6, opacity: 0.7 }).addTo(map);
        } else if (startStop && endStop) {
            // Fallback: straight line between leg stops
            L.polyline([
                [startStop.location.latitude, startStop.location.longitude],
                [endStop.location.latitude, endStop.location.longitude]
            ], { color: '#007bff', weight: 6, opacity: 0.7 }).addTo(map);
        }
    }

    // Add POI markers for current leg
    if (leg.poiIds) {
        leg.poiIds.forEach(poiId => {
            const poi = data.pois.find(p => p.id === poiId);
            if (!poi) return;
            const coords = [poi.location.latitude, poi.location.longitude];
            const marker = L.marker(coords).addTo(map);
            marker.on('click', () => {
                showLocationCard(poi, discoveredIds);
            });
            markers.push(marker);
            poiMarkers[poi.id] = marker;
        });
    }

    // Add start and end stop markers
    [startStop, endStop].forEach(stop => {
        if (!stop) return;
        const coords = [stop.location.latitude, stop.location.longitude];
        const marker = L.marker(coords).addTo(map);
        marker.on('click', () => {
            showLocationCard(stop, discoveredIds);
        });
        markers.push(marker);
    });

    // Zoom to leg bounds — this is the ONLY zoom control
    if (startStop && endStop) {
        const bounds = L.latLngBounds(
            [startStop.location.latitude, startStop.location.longitude],
            [endStop.location.latitude, endStop.location.longitude]
        );
        map.fitBounds(bounds, { padding: [70, 70], animate: true });
    }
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
}
