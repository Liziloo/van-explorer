export function checkDiscoveries(currentLocation, pois, discoveredIds, onDiscover) {
    pois.forEach(poi => {
        if (discoveredIds.has(poi.id)) return;

        // Simple distance check (approx 500m)
        const dLat = Math.abs(currentLocation.latitude - poi.location.latitude);
        const dLng = Math.abs(currentLocation.longitude - poi.location.longitude);
        
        if (dLat < 0.005 && dLng < 0.005) {
            discoveredIds.add(poi.id);
            onDiscover(poi);
        }
    });
}
