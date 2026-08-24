export function checkDiscoveries(currentLocation, pois, discoveredIds, onDiscover) {
    pois.forEach(poi => {
        if (discoveredIds.has(poi.id)) return;

        const dLat = Math.abs(currentLocation.latitude - poi.location.latitude);
        const dLng = Math.abs(currentLocation.longitude - poi.location.longitude);

        // Determine radius based on importance or category
        const radius = (poi.importance === 'major' || poi.category === 'highway_visible')
            ? 0.07
            : 0.02;

        if (dLat < radius && dLng < radius) {
            discoveredIds.add(poi.id);
            onDiscover(poi);
        }
    });
}
