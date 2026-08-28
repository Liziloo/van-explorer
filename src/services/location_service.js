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
            pt = interpolated[index];
            idx = index;
            index++;
        }
        onLocationUpdate({
            latitude: pt.lat,
            longitude: pt.lng,
            index: idx,
            totalPoints: interpolated.length
        });
    }, intervalMs);

    return () => clearInterval(intervalId);
}

export function startRealTracking(onLocationUpdate, onError) {
    // Use the Geolocation API to watch the user's real position
    if (!navigator.geolocation) {
        // Geolocation not available
        if (onError) {
            onError(new Error('Geolocation is not supported by this browser.'));
        }
        return () => {};
    }

    const watchId = navigator.geolocation.watchPosition(
        (position) => {
            const { latitude, longitude, accuracy } = position.coords;
            const timestamp = position.timestamp;
            onLocationUpdate({
                latitude,
                longitude,
                accuracy,
                timestamp
            });
        },
        (error) => {
            if (onError) {
                onError(error);
            }
        },
        {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 30000
        }
    );

    // Return a cleanup function to stop watching
    return () => {
        navigator.geolocation.clearWatch(watchId);
    };
}
