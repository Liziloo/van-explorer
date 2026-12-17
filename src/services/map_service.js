import { showLocationCard } from '../ui/location_card.js';
import { getTileConfig } from './map_config.js';

let currentVanCoords = null;

export function setCurrentVanCoords(coords) {
    currentVanCoords = coords;
}

let currentLegRoute = null;
let ghostRoute = null;
const poiMarkers = {};
let markers = [];
let vanMarker = null;

export function initMap(containerId, center) {
    const coords = Array.isArray(center) ? center : [center.latitude, center.longitude];
    // Use Cincinnati coordinates as default to avoid flickering to London
    const defaultCoords = [39.2031, -84.5120];
    const map = L.map(containerId).setView(defaultCoords, 13);
    const tile = getTileConfig();
    L.tileLayer(tile.url, { attribution: tile.attribution }).addTo(map);
    return map;
}

export function clearMarkers(map) {
    const layersToRemove = [];

    map.eachLayer(layer => {
        // Remove marker layers, except the moving van marker
        if (layer instanceof L.Marker && layer !== vanMarker) {
            layersToRemove.push(layer);
        }

        // Remove stale non-route vector layers, but keep the full route layer.
        // The route layer is marked with `isRoute = true` in `drawRoute`.
        if ((layer instanceof L.Polyline || layer instanceof L.Polygon) && !layer.isRoute) {
            layersToRemove.push(layer);
        }
    });

    layersToRemove.forEach(layer => {
        if (map.hasLayer(layer)) {
            map.removeLayer(layer);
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
        if (startIdx === -1 && latLng.distanceTo(startLatLng) < 0.01) {
            startIdx = i;
        }
        if (startIdx !== -1 && latLng.distanceTo(endLatLng) < 0.01) {
            endIdx = i;
            break;
        }
    }

    if (startIdx === -1 || endIdx === -1) return null;
    return routePoints.slice(startIdx, endIdx + 1);
}

export function drawLegRoute(map, points) {
    // Remove previous leg route line
    if (currentLegRoute) {
        if (map.hasLayer(currentLegRoute)) {
            map.removeLayer(currentLegRoute);
        }
        currentLegRoute = null;
    }

    if (!points || points.length === 0) return;

    const polyline = L.polyline(points.map(p => p.lat ? L.latLng(p.lat, p.lng) : p), {
        color: '#007bff',
        weight: 6,
        opacity: 0.7
    }).addTo(map);

    // Mark so clearMarkers() won’t delete it
    polyline.isRoute = true;
    currentLegRoute = polyline;
}

export function drawLegMarkers(legIdx, map, data, discoveredIds, userChoices = {}) {
    // Always show stops
    data.stops.forEach(stop => {
        const coords = [stop.location.latitude, stop.location.longitude];
        const marker = L.marker(coords).addTo(map);
        marker.on('click', () => {
            showLocationCard(stop, discoveredIds, userChoices, currentLocation, onDiscover);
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
                showLocationCard(poi, discoveredIds, userChoices, currentLocation, onDiscover);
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

function discoveredIcon() {
    return L.divIcon({ className: 'discovered-poi-icon', html: '⭐', iconSize: [60, 60], iconAnchor: [30, 30] });
}

function mysteryIcon() {
    return L.divIcon({ className: 'mystery-icon', html: '❓', iconSize: [60, 60], iconAnchor: [30, 30] });
}

export function refreshPoiMarkers(map, data, legIndex, discoveredIds, userChoices = {}, currentLocation = null, onDiscover = null, onSelectChoice = null) {
    if (!map || !data) return;
    const leg = data.trip?.legs?.[legIndex];
    if (!leg) return;
    const wanted = new Set();
    for (const poiId of (leg.poiIds || [])) {
        const poi = data.pois.find(p => p.id === poiId);
        if (!poi || !poi.location) continue;
        const isDiscovered = discoveredIds.has(poi.id);
        wanted.add(String(poi.id));
        const existing = poiMarkers[poi.id];
        if (existing) {
            if (isDiscovered) existing.setIcon(discoveredIcon());
            if (!map.hasLayer(existing)) existing.addTo(map);
            continue;
        }
        // Every POI on the current leg shows, however far away it is: a
        // generic ❓ until discovered (tap shows the locked card), ⭐ after.
        // Discovery itself is gated by distance in showLocationCard.
        const marker = L.marker([poi.location.latitude, poi.location.longitude], isDiscovered ? { icon: discoveredIcon() } : { icon: mysteryIcon(), title: 'Mystery Spot' }).addTo(map);
        marker.on('click', () => {
            showLocationCard(poi, discoveredIds, userChoices, currentVanCoords, onDiscover, onSelectChoice);
        });
        poiMarkers[poi.id] = marker;
        markers.push(marker);
    }
    for (const key of Object.keys(poiMarkers)) {
        if (!wanted.has(key)) {
            const marker = poiMarkers[key];
            if (map.hasLayer(marker)) map.removeLayer(marker);
            delete poiMarkers[key];
            markers = markers.filter(m => m !== marker);
        }
    }
}

export function updateMapView(map, data, legIndex, discoveredIds, routePoints, legPoints, userChoices = {}, currentLocation = null, onDiscover = null, onSelectChoice = null) {
    clearMarkers(map);
    const leg = data.trip.legs[legIndex];
    if (!leg) return;

    const startStop = data.stops.find(s => s.id === leg.startStopId);
    const endStop = data.stops.find(s => s.id === leg.endStopId);


    // Draw ghost route for entire trip
    if (ghostRoute) {
        if (map.hasLayer(ghostRoute)) {
            map.removeLayer(ghostRoute);
        }
        ghostRoute = null;
    }
    if (routePoints && routePoints.length > 0) {
        const leafletPoints = routePoints.map(p => {
            if (Array.isArray(p)) return p;
            if (p.latitude !== undefined) return [p.latitude, p.longitude];
            if (p.lat !== undefined) return [p.lat, p.lng];
            return p;
        });
        ghostRoute = L.polyline(leafletPoints, {
            color: '#666666',
            weight: 4,
            opacity: 0.6,
            dashArray: '10, 10'
        }).addTo(map);
        ghostRoute.isRoute = true;
    }

    refreshPoiMarkers(map, data, legIndex, discoveredIds, userChoices, currentLocation ?? currentVanCoords, onDiscover, onSelectChoice);

    // Add markers for all stops
    data.stops.forEach(stop => {
        if (!stop) return;
        const coords = [stop.location.latitude, stop.location.longitude];
        const marker = L.marker(coords).addTo(map);
        marker.on('click', () => {
            showLocationCard(stop, discoveredIds, userChoices, currentVanCoords, onDiscover, onSelectChoice);
        });
        markers.push(marker);
    });

    // Draw the road line for this leg using legPoints
    console.log("MapService: Received legPoints count:", legPoints ? legPoints.length : 0);
    if (legPoints && legPoints.length > 0) {
        // Remove previous leg route line if exists
        if (currentLegRoute) {
            if (map.hasLayer(currentLegRoute)) {
                map.removeLayer(currentLegRoute);
            }
            currentLegRoute = null;
        }
        // Map points to Leaflet-compatible format
        const leafletPoints = legPoints.map(p => {
            if (Array.isArray(p)) return p;
            if (p.latitude !== undefined) return [p.latitude, p.longitude];
            if (p.lat !== undefined) return [p.lat, p.lng];
            return p;
        });
        console.log("MapService: Drawing polyline with", leafletPoints.length, "points");
        let routeColor = '#7678ed';
        try {
            routeColor = getComputedStyle(document.documentElement).getPropertyValue('--ve-secondary').trim() || routeColor;
        } catch (e) {
            // Fall back to --ve-secondary default (#7678ed) when CSS variables are unavailable
        }
        const routeLine = L.polyline(leafletPoints, {
            color: routeColor,
            weight: 6,
            opacity: 0.7
        }).addTo(map);
        routeLine.isRoute = true;
        currentLegRoute = routeLine;
    }

    // Zoom to leg bounds — this is the ONLY zoom control
    if (startStop && endStop) {
        const bounds = L.latLngBounds(
            [startStop.location.latitude, startStop.location.longitude],
            [endStop.location.latitude, endStop.location.longitude]
        );
        map.fitBounds(bounds, { padding: [70, 70], animate: true });
    }
}

export function fitToLeg(map, data, legIndex) {
    const leg = data.trip.legs[legIndex];
    if (!leg) return;
    const startStop = data.stops.find(s => s.id === leg.startStopId);
    const endStop = data.stops.find(s => s.id === leg.endStopId);
    if (!startStop || !endStop) return;
    const bounds = L.latLngBounds(
        [startStop.location.latitude, startStop.location.longitude],
        [endStop.location.latitude, endStop.location.longitude]
    );
    map.fitBounds(bounds, { padding: [70, 70], animate: true });
}

export function markAsDiscovered(poiId) {
    const marker = poiMarkers[poiId];
    if (!marker) return;
    // Change marker icon to a gold star
    marker.setIcon(discoveredIcon());
}

export function drawRoute(map, routeData) {
    if (routeData.polyline) {
        const polyline = L.Polyline.fromEncoded(routeData.polyline, {
            color: '#007bff',
            weight: 6,
            opacity: 0.7
        }).addTo(map);

        polyline.isRoute = true;
        return polyline.getLatLngs();
    } else if (routeData.stops) {
        const stopCoords = routeData.stops.map(s => L.latLng(s.location.latitude, s.location.longitude));
        const polyline = L.polyline(stopCoords, {
            color: 'blue',
            weight: 3
        }).addTo(map);

        polyline.isRoute = true;
        return stopCoords;
    }

    return [];
}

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
