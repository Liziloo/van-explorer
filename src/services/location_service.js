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
    const safeSpeed = Math.max(1, speedMultiplier);
    const safeStep = Math.max(0.0001, stepDeg);
    const baseIntervalMs = 2000;
    const intervalMs = Math.max(50, baseIntervalMs / safeSpeed);

    const interpolated = interpolatePoints(routePoints, safeStep);
    let index = 0;

    const intervalId = setInterval(() => {
        if (!interpolated || interpolated.length === 0) {
            return;
        }
        let pt;
        let idx;
        if (index >= interpolated.length) {
            // stay at last point
            pt = interpolated[interpolated.length - 1];
            idx = interpolated.length - 1;
        } else {
            console.log("Advancing to point:", index);
            pt = interpolated[index];
            idx = index;
            index++;
        }
        console.log("GPS Service: Sending update for index", idx);
        onLocationUpdate({
            latitude: pt.lat,
            longitude: pt.lng,
            index: idx,
            totalPoints: interpolated.length
        });
    }, intervalMs);

    return () => clearInterval(intervalId);
}
