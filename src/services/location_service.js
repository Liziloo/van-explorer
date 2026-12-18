import { haversineMeters } from '../../shared/geo_utils.js';

let lastKnownPosition = null;

const DEFAULT_MAX_STALE_MS = 120000;
const DEFAULT_MAX_DURATION_MS = 300000;
// Coarse fixes (e.g. cell/Wi-Fi positioning) are still useful; only reject
// fixes whose reported accuracy radius is worse than this.
const MAX_ACCEPTABLE_ACCURACY_M = 10000;

function resolveNonNegativeMs(value, fallback) {
    return (typeof value === 'number' && Number.isFinite(value) && value >= 0)
        ? value
        : fallback;
}

export function getLastKnownPosition() {
    return lastKnownPosition;
}

export function setLastKnownPosition(pos) {
    lastKnownPosition = pos;
}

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

export function startTracking(routePoints, onLocationUpdate, options = {}, startPoint = null) {
    // Determine effective start point
    if (!startPoint) {
        const known = getLastKnownPosition();
        if (known) {
            startPoint = { lat: known.latitude, lng: known.longitude };
        } else {
            // No known position – cannot start dead reckoning
            return () => {};
        }
    }

    const speedMultiplier = options.speedMultiplier || 10;
    const stepDeg = options.stepDeg || 0.0005;
    const safeSpeed = Math.max(1, speedMultiplier);
    const safeStep = Math.max(0.0001, stepDeg);
    // Dead reckoning is only trustworthy for a bounded outage; after
    // maxDurationMs it stops advancing (and clears itself) instead of
    // drifting indefinitely along the route. Demo Mode may pass Infinity to
    // run without a cap.
    const maxDurationMs = options.maxDurationMs === Number.POSITIVE_INFINITY
        ? Number.POSITIVE_INFINITY
        : resolveNonNegativeMs(options.maxDurationMs, DEFAULT_MAX_DURATION_MS);
    const startedAt = Date.now();
    const baseIntervalMs = 2000;
    const intervalMs = Math.max(50, baseIntervalMs / safeSpeed);

    // Build route starting from startPoint
    const fullRoute = [startPoint, ...routePoints];
    const interpolated = interpolatePoints(fullRoute, safeStep);
    // Cumulative distance along the interpolated route so callers can derive
    // distance-based progress instead of a raw point-count ratio.
    const cumulative = [0];
    for (let i = 1; i < interpolated.length; i++) {
        cumulative.push(cumulative[i - 1] + haversineMeters(
            interpolated[i - 1].lat, interpolated[i - 1].lng,
            interpolated[i].lat, interpolated[i].lng,
        ));
    }
    const totalDistance = cumulative.length > 0 ? cumulative[cumulative.length - 1] : 0;
    let index = 0;

    const intervalId = setInterval(() => {
        if (Date.now() - startedAt >= maxDurationMs) {
            clearInterval(intervalId);
            return;
        }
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
            totalPoints: interpolated.length,
            distanceFraction: totalDistance > 0 ? cumulative[idx] / totalDistance : 0
        });
    }, intervalMs);

    return () => clearInterval(intervalId);
}

export function reconcileWithGpsFix(deadReckonedPos, realFix) {
    // GPS has recovered: discard the dead-reckoned estimate entirely and
    // return the real fix cleanly (as a fresh object, normalised to the
    // shape used elsewhere in this service). Falls back to the
    // dead-reckoned position only when no usable real fix is supplied.
    if (!realFix) return deadReckonedPos;
    const latitude = realFix.latitude !== undefined ? realFix.latitude : realFix.lat;
    const longitude = realFix.longitude !== undefined ? realFix.longitude : realFix.lng;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return deadReckonedPos;
    }
    const reconciled = { latitude, longitude };
    if (realFix.accuracy !== undefined) reconciled.accuracy = realFix.accuracy;
    if (realFix.timestamp !== undefined) reconciled.timestamp = realFix.timestamp;
    return reconciled;
}

export function startRealTracking(onLocationUpdate, onError, options = {}) {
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
            // Accept coarse fixes (accuracy <= 10000 m); ignore anything
            // worse, and ignore fixes older than maxStaleMs so a cached,
            // long-outdated position is never treated as current.
            if (typeof accuracy === 'number' && accuracy > MAX_ACCEPTABLE_ACCURACY_M) {
                return;
            }
            const maxStaleMs = resolveNonNegativeMs(options.maxStaleMs, DEFAULT_MAX_STALE_MS);
            if (typeof timestamp === 'number' && Date.now() - timestamp > maxStaleMs) {
                return;
            }
            // Preserve the last known position for later use by dead reckoning
            setLastKnownPosition({ latitude, longitude, accuracy, timestamp });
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
