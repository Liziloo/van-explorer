export function startTracking(routePoints, onLocationUpdate) {
    const intervalMs = 2000;
    let index = 0;

    const intervalId = setInterval(() => {
        if (!routePoints || routePoints.length === 0) {
            return;
        }
        if (index >= routePoints.length) {
            // stay at last point
            const last = routePoints[routePoints.length - 1];
            onLocationUpdate({ latitude: last.lat, longitude: last.lng });
            return;
        }
        const pt = routePoints[index];
        onLocationUpdate({ latitude: pt.lat, longitude: pt.lng });
        index++;
    }, intervalMs);

    return () => clearInterval(intervalId);
}
