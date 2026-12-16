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

