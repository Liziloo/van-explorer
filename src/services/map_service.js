import { showLocationCard } from '../ui/location_card.js';
import { getTileConfig } from './map_config.js';

let currentVanCoords = null;

export function setCurrentVanCoords(coords) {
    currentVanCoords = coords;
}

let currentLegRoute = null;
let ghostRoute = null;
// Latest state handed to map rendering, so marker click handlers (which are
// bound once at creation time) always read the freshest discovery/choice
// state instead of the stale closure values captured on first render.
let latestDiscoveredIds = null;
let latestUserChoices = null;
const poiMarkers = {};
let markers = [];
let vanMarker = null;
let lastVanCoords = null;
let vanFacingEast = true;

let mapResizeObserver = null;
let mapResizeListeners = [];

// True while the app itself is moving the map (fitBounds / setView). Leaflet
// fires the same dragstart/zoomstart events for programmatic moves as for
// user gestures, so the child view checks this to avoid mistaking its own
// moves for manual input and cancelling Find Van auto-follow.
let programmaticMapMove = false;

function runProgrammaticMove(map, action) {
    const previous = programmaticMapMove;
    programmaticMapMove = true;
    try {
        // Leaflet silently ignores setView/fitBounds while a zoom transition
        // is in flight (`_animatingZoom` early-returns true). Finish any
        // in-progress transition first so the new app view always applies
        // (e.g. Show Journey clicked right after a zoom gesture).
        if (map && map._animatingZoom && typeof map._onZoomTransitionEnd === 'function') {
            try { map._onZoomTransitionEnd(); } catch { /* ignore */ }
        }
        return action();
    } finally {
        programmaticMapMove = previous;
    }
}

// App-initiated view changes never animate: an animated zoom fires zoomstart
// asynchronously (requestAnimationFrame), after programmaticMapMove has been
// reset, which would make the child view mistake it for a user gesture and
// cancel Find Van auto-follow.
const NO_ANIMATE = { animate: false };

/** True while an app-initiated map move (setView/fitBounds) is running. */
export function isProgrammaticMapMove() {
    return programmaticMapMove;
}

/**
 * Center the map on the van at the given zoom (app-initiated move).
 * Accepts { latitude, longitude } or { lat, lng }; returns false when the
 * coordinates are missing/invalid.
 */
export function centerOnVan(map, coords, zoom = 15) {
    if (!map || !coords) return false;
    const lat = coords.latitude ?? coords.lat;
    const lng = coords.longitude ?? coords.lng;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    runProgrammaticMove(map, () => map.setView([lat, lng], zoom, NO_ANIMATE));
    return true;
}

function clearMapResizeHandlers() {
    if (mapResizeObserver) {
        try { mapResizeObserver.disconnect(); } catch { /* ignore */ }
        mapResizeObserver = null;
    }
    for (const [target, type, handler] of mapResizeListeners) {
        try { target.removeEventListener(type, handler); } catch { /* ignore */ }
    }
    mapResizeListeners = [];
}

export function initMap(containerId, center) {
    const coords = Array.isArray(center) ? center : [center.latitude, center.longitude];
    // Use Cincinnati coordinates as default to avoid flickering to London
    const defaultCoords = [39.2031, -84.5120];
    const map = L.map(containerId).setView(defaultCoords, 13);
    const tile = getTileConfig();
    L.tileLayer(tile.url, { attribution: tile.attribution }).addTo(map);

    // Keep Leaflet's cached size in sync with mobile layout changes:
    // browser toolbar show/hide, orientation changes, and the dashboard /
    // GPS-status / offline-banner rows appearing or wrapping all resize the
    // map container after Leaflet has initialised. Without invalidateSize()
    // Leaflet keeps its old size and never requests tiles for newly revealed
    // areas (leaving blank strips of map).
    clearMapResizeHandlers();
    let resizeScheduled = false;
    const refreshSize = () => {
        if (resizeScheduled) return;
        resizeScheduled = true;
        const run = () => {
            resizeScheduled = false;
            try {
                map.invalidateSize();
            } catch {
                // Map was torn down; nothing to refresh.
            }
        };
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(run);
        } else {
            run();
        }
    };

    const container = (typeof document !== 'undefined' && typeof document.getElementById === 'function')
        ? document.getElementById(containerId)
        : null;
    if (container && typeof ResizeObserver !== 'undefined') {
        mapResizeObserver = new ResizeObserver(refreshSize);
        mapResizeObserver.observe(container);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('orientationchange', refreshSize);
        mapResizeListeners.push([window, 'orientationchange', refreshSize]);
        const viewport = window.visualViewport;
        if (viewport && typeof viewport.addEventListener === 'function') {
            const onViewportResize = () => {
                // Ignore pinch-zoom (scale != 1): Leaflet handles that itself.
                if (viewport.scale && viewport.scale !== 1) return;
                refreshSize();
            };
            viewport.addEventListener('resize', onViewportResize);
            mapResizeListeners.push([viewport, 'resize', onViewportResize]);
        }
    }
    refreshSize();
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
        // Route layers are marked with `isRoute = true`.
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

function discoveredIcon() {
    return L.divIcon({ className: 'discovered-poi-icon', html: '⭐', iconSize: [60, 60], iconAnchor: [30, 30] });
}

function mysteryIcon() {
    return L.divIcon({ className: 'mystery-icon', html: '❓', iconSize: [60, 60], iconAnchor: [30, 30] });
}

function vanIcon(facingEast = true) {
    return L.divIcon({
        className: 'van-marker-icon',
        html: `<span class="van-marker-glyph${facingEast ? ' van-marker-glyph--east' : ''}">🚐</span>`,
        iconSize: [48, 48],
        iconAnchor: [24, 24]
    });
}

function stopIcon(stop) {
    let emoji = '📍';
    if (stop.type === 'destination') emoji = '🏁';
    else if (stop.type === 'overnight') emoji = '🏨';
    else if (stop.type === 'break') emoji = '☕';
    return L.divIcon({ className: 'stop-marker-icon', html: emoji, iconSize: [40, 40], iconAnchor: [20, 20] });
}

export function refreshPoiMarkers(map, data, legIndex, discoveredIds, userChoices = {}, currentLocation = null, onDiscover = null, onSelectChoice = null) {
    if (!map || !data) return;
    const leg = data.trip?.legs?.[legIndex];
    if (!leg) return;
    latestDiscoveredIds = discoveredIds;
    latestUserChoices = userChoices;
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
            showLocationCard(poi, latestDiscoveredIds ?? discoveredIds, latestUserChoices ?? userChoices, currentVanCoords, onDiscover, onSelectChoice);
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

export function updateMapView(map, data, legIndex, discoveredIds, routePoints, legPoints, userChoices = {}, currentLocation = null, onDiscover = null, onSelectChoice = null, shouldFitBounds = true) {
    clearMarkers(map);
    const leg = data.trip.legs[legIndex];
    if (!leg) return;
    latestDiscoveredIds = discoveredIds;
    latestUserChoices = userChoices;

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
        const marker = L.marker(coords, { icon: stopIcon(stop), title: stop.name || 'Stop' }).addTo(map);
        marker.on('click', () => {
            showLocationCard(stop, latestDiscoveredIds ?? discoveredIds, latestUserChoices ?? userChoices, currentVanCoords, onDiscover, onSelectChoice);
        });
        markers.push(marker);
    });

    // Draw the road line for this leg using legPoints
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
    if (shouldFitBounds && startStop && endStop) {
        const bounds = L.latLngBounds(
            [startStop.location.latitude, startStop.location.longitude],
            [endStop.location.latitude, endStop.location.longitude]
        );
        runProgrammaticMove(map, () => map.fitBounds(bounds, { padding: [70, 70], animate: false }));
    }
}

function routePointToLatLng(point) {
    if (!point) return null;
    if (Array.isArray(point)) return [point[0], point[1]];
    if (point.latitude !== undefined) return [point.latitude, point.longitude];
    if (point.lat !== undefined) return [point.lat, point.lng];
    return null;
}

function isValidLatLng(ll) {
    return Array.isArray(ll) && Number.isFinite(ll[0]) && Number.isFinite(ll[1]);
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
    runProgrammaticMove(map, () => map.fitBounds(bounds, { padding: [70, 70], animate: false }));
}

/**
 * Frame the whole journey on the map: every point of the run's route
 * geometry (or every stop when no geometry is available), plus the van's
 * current position so the child always sees where they are on the trip.
 *
 * Returns false when there is nothing to fit (no map / no valid coordinates)
 * and true once the view has been updated.
 */
export function fitToJourney(map, data, routePoints = null, currentLocation = null) {
    if (!map) return false;
    const coords = [];
    if (Array.isArray(routePoints)) {
        for (const point of routePoints) {
            const ll = routePointToLatLng(point);
            if (isValidLatLng(ll)) coords.push(ll);
        }
    }
    if (coords.length === 0 && Array.isArray(data?.stops)) {
        for (const stop of data.stops) {
            const ll = routePointToLatLng(stop?.location);
            if (isValidLatLng(ll)) coords.push(ll);
        }
    }
    const van = routePointToLatLng(currentLocation);
    if (isValidLatLng(van)) coords.push(van);
    if (coords.length === 0) return false;
    if (coords.length === 1) {
        runProgrammaticMove(map, () => map.setView(coords[0], 15, NO_ANIMATE));
        return true;
    }
    runProgrammaticMove(map, () => map.fitBounds(L.latLngBounds(coords), { padding: [70, 70], animate: false }));
    return true;
}

export function markAsDiscovered(poiId) {
    const marker = poiMarkers[poiId];
    if (!marker) return;
    // Change marker icon to a gold star
    marker.setIcon(discoveredIcon());
}

export function updateVanMarker(map, coords, targetLng = null) {
    const latlng = [coords.latitude, coords.longitude];
    if (lastVanCoords && Math.abs(coords.longitude - lastVanCoords.longitude) > 1e-5) {
        vanFacingEast = coords.longitude > lastVanCoords.longitude;
    } else if (Number.isFinite(targetLng) && Math.abs(targetLng - coords.longitude) > 1e-5) {
        vanFacingEast = targetLng > coords.longitude;
    }
    lastVanCoords = { latitude: coords.latitude, longitude: coords.longitude };
    // Ensure we only move the existing van marker, not remove other layers
    if (vanMarker) {
        vanMarker.setLatLng(latlng);
        vanMarker.setIcon(vanIcon(vanFacingEast));
    } else {
        vanMarker = L.marker(latlng, {
            icon: vanIcon(vanFacingEast),
            zIndexOffset: 1000,
            interactive: false,
            title: 'Our Van'
        }).addTo(map);
    }
}
