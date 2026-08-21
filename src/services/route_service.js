export function getRouteMetadata(origin, destination) {
    // Hardcoded metadata for now – will be replaced by Google Routes API
    return {
        distanceKm: 15.5,
        durationSeconds: 2700,   // 45 minutes
    };
}
