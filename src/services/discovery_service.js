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
