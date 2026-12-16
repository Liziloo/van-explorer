import { haversineMeters } from '../../shared/geo_utils.js';

const DEFAULT_UNLOCK_RADIUS_M = 500;

export function isPoiWithinUnlockRadius(poi, location) {
    if (!poi || !location || location.estimated === true) return false;

    const locLat = location.latitude ?? location.lat;
    const locLng = location.longitude ?? location.lng;
    const poiLat = poi.location?.latitude ?? poi.location?.lat ?? poi.lat;
    const poiLng = poi.location?.longitude ?? poi.location?.lng ?? poi.lng;

    if (![locLat, locLng, poiLat, poiLng].every((v) => Number.isFinite(v))) return false;

    const radius = (Number.isInteger(poi.unlock_radius_m) && poi.unlock_radius_m > 0)
        ? poi.unlock_radius_m
        : DEFAULT_UNLOCK_RADIUS_M;

    return haversineMeters(locLat, locLng, poiLat, poiLng) <= radius;
}

export function checkDiscoveries(currentLocation, pois, discoveredIds, onDiscover) {
    pois.forEach(poi => {
        if (discoveredIds.has(poi.id)) return;

        const dLat = Math.abs(currentLocation.latitude - poi.location.latitude);
        const dLng = Math.abs(currentLocation.longitude - poi.location.longitude);

        // Determine radius based on importance or category
        const radius = (poi.importance === 'major' || poi.category === 'highway_visible')
            ? 0.18
            : 0.03;

        if (dLat < radius && dLng < radius) {
            // Notification‑only: do NOT mark the POI as discovered yet
            // The mystery spot will be revealed when the kid taps it.
            onDiscover(poi, { notificationOnly: true });
        }
    });
}
