/**
 * Calculate distance between two geographic points in meters using the Haversine formula.
 */
function haversineDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000; // Earth radius in meters
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

/**
 * Check if current location is near any undiscovered POI.
 * @param {Object} currentLocation - { latitude, longitude }
 * @param {Array} pois - Array of POI objects (from tripData.pois)
 * @param {Function} onDiscover - Callback triggered when a new POI is discovered.
 * The callback receives the discovered POI data.
 * @param {Set} discoveredIds - (optional) Set of already-discovered POI ids. Defaults to empty.
 */
export function checkDiscoveries(currentLocation, pois, onDiscover, discoveredIds = new Set()) {
    if (!currentLocation || !pois) return;
    const { latitude: curLat, longitude: curLng } = currentLocation;

    for (const poi of pois) {
        if (!poi.id) continue;
        if (discoveredIds.has(poi.id)) continue;

        const poiLat = poi.location.latitude;
        const poiLng = poi.location.longitude;
        const distance = haversineDistance(curLat, curLng, poiLat, poiLng);

        if (distance <= 500) {
            // Add to discovered set, trigger callback
            discoveredIds.add(poi.id);
            onDiscover(poi);
        }
    }
}
