export function interpolatePoints(points, stepDeg = 0.0005) {
    if (!points || points.length < 2) return points || [];
    const result = [];
    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        const latDiff = b.lat - a.lat;
        const lngDiff = b.lng - a.lng;
        const dist = Math.sqrt(latDiff * latDiff + lngDiff * lngDiff);
        const steps = Math.max(1, Math.floor(dist / stepDeg));
        for (let s = 0; s < steps; s++) {
            const t = s / steps;
            result.push({
                lat: a.lat + latDiff * t,
                lng: a.lng + lngDiff * t
            });
        }
    }
    // include last point
    result.push(points[points.length - 1]);
    return result;
}

export function startTracking(routePoints, onLocationUpdate, options = {}) {
    const speedMultiplier = options.speedMultiplier || 10;
    const stepDeg = options.stepDeg || 0.0005;
    const baseIntervalMs = 2000;
    const intervalMs = Math.max(50, baseIntervalMs / speedMultiplier);

    const interpolated = interpolatePoints(routePoints, stepDeg);
    let index = 0;

    const intervalId = setInterval(() => {
        if (!interpolated || interpolated.length === 0) {
            return;
        }
        if (index >= interpolated.length) {
            // stay at last point
            const last = interpolated[interpolated.length - 1];
            onLocationUpdate({ latitude: last.lat, longitude: last.lng });
            return;
        }
        console.log("Advancing to point:", index);
        const pt = interpolated[index];
        onLocationUpdate({ latitude: pt.lat, longitude: pt.lng });
        index++;
    }, intervalMs);

    return () => clearInterval(intervalId);
}
