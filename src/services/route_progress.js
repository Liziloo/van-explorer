/**
 * route_progress.js — pure distance-based route progress helpers.
 *
 * Shared by the child view (main.js) and unit tests. No DOM, no Leaflet.
 * Progress and leg boundaries are measured by distance along the route
 * geometry, not by raw point counts (which vary wildly with geometry density).
 */
import { haversineMeters } from '../../shared/geo_utils.js';

/**
 * Normalise any supported route point shape to [lat, lng], or null.
 * @param {{lat?:number,lng?:number,latitude?:number,longitude?:number}|number[]|null|undefined} point
 * @returns {[number, number]|null}
 */
export function routePointLatLng(point) {
    if (!point) return null;
    if (Array.isArray(point)) {
        const [lat, lng] = point;
        return (Number.isFinite(lat) && Number.isFinite(lng)) ? [lat, lng] : null;
    }
    if (point.lat !== undefined || point.lng !== undefined) {
        return (Number.isFinite(point.lat) && Number.isFinite(point.lng)) ? [point.lat, point.lng] : null;
    }
    if (point.latitude !== undefined || point.longitude !== undefined) {
        return (Number.isFinite(point.latitude) && Number.isFinite(point.longitude))
            ? [point.latitude, point.longitude]
            : null;
    }
    return null;
}

/**
 * Cumulative distance (metres) from routePoints[0] to every point.
 * Invalid points contribute zero length; the returned array always matches
 * the route length (a single entry [0] for an empty/one-point route).
 * @param {Array} routePoints
 * @returns {number[]}
 */
export function cumulativeDistances(routePoints) {
    const pts = Array.isArray(routePoints) ? routePoints : [];
    const cumulative = [0];
    for (let i = 1; i < pts.length; i++) {
        const prev = routePointLatLng(pts[i - 1]);
        const curr = routePointLatLng(pts[i]);
        const dist = prev && curr
            ? haversineMeters(prev[0], prev[1], curr[0], curr[1])
            : 0;
        cumulative.push(cumulative[i - 1] + dist);
    }
    return cumulative;
}

/**
 * Distance fraction (0..1) along the route at a route index.
 * @param {number[]} cumulative
 * @param {number} index
 * @returns {number}
 */
export function progressAtDistance(cumulative, index) {
    if (!Array.isArray(cumulative) || cumulative.length === 0) return 0;
    const total = cumulative[cumulative.length - 1];
    if (!(total > 0)) return 0;
    const clamped = Math.max(0, Math.min(cumulative.length - 1, Math.round(index)));
    const value = cumulative[clamped];
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value / total));
}

/**
 * Closest route point to (latitude, longitude) within [startIdx, endIdx].
 * @returns {{ index: number, distanceMeters: number }} index -1 when no valid points
 */
export function closestRouteIndex(routePoints, latitude, longitude, startIdx = 0, endIdx = null) {
    const pts = Array.isArray(routePoints) ? routePoints : [];
    if (pts.length === 0) return { index: -1, distanceMeters: Infinity };
    const from = Math.max(0, Math.round(startIdx));
    const to = Math.min(pts.length - 1, endIdx === null ? pts.length - 1 : Math.round(endIdx));
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = from; i <= to; i++) {
        const ll = routePointLatLng(pts[i]);
        if (!ll) continue;
        const d = haversineMeters(latitude, longitude, ll[0], ll[1]);
        if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    return { index: bestIdx, distanceMeters: bestDist };
}

/**
 * Slice the route into per-leg ranges and compute distance-based end
 * fractions. The leg boundary index is shared with the next leg's start so
 * drawn leg lines connect; fractions use cumulative distance so the boundary
 * point is not double counted and the final fraction is exactly 1.
 *
 * @returns {{ legFractions: number[], legRanges: Array<{startIdx:number,endIdx:number}>, cumulativeDistances: number[] }}
 */
export function computeLegMetrics(routePoints, stops, legs) {
    const pts = Array.isArray(routePoints) ? routePoints : [];
    const cumulative = cumulativeDistances(pts);
    const total = cumulative.length > 0 ? cumulative[cumulative.length - 1] : 0;
    const stopList = Array.isArray(stops) ? stops : [];
    const legList = Array.isArray(legs) ? legs : [];
    const legFractions = [];
    const legRanges = [];
    let legStartIdx = 0;

    for (const leg of legList) {
        const endStop = stopList.find((s) => s && s.id === leg.endStopId);
        let endIdx = pts.length - 1;
        if (endStop && endStop.location) {
            const match = closestRouteIndex(
                pts,
                endStop.location.latitude,
                endStop.location.longitude,
                legStartIdx,
                pts.length - 1,
            );
            if (match.index >= 0) endIdx = match.index;
        }
        if (endIdx < legStartIdx && pts.length > 0) endIdx = legStartIdx;
        legRanges.push({ startIdx: legStartIdx, endIdx });
        legStartIdx = endIdx;

        const endDist = (total > 0 && endIdx >= 0 && Number.isFinite(cumulative[endIdx]))
            ? cumulative[endIdx]
            : total;
        legFractions.push(total > 0 ? Math.max(0, Math.min(1, endDist / total)) : 1);
    }

    return { legFractions, legRanges, cumulativeDistances: cumulative };
}

/**
 * Leg index for an overall progress fraction (fractions are cumulative end
 * distances, ascending, ending at 1).
 * @param {number} progress
 * @param {number[]} legFractions
 * @returns {number}
 */
export function legIndexForProgress(progress, legFractions) {
    if (!Array.isArray(legFractions) || legFractions.length === 0) return 0;
    for (let i = 0; i < legFractions.length; i++) {
        if (progress < legFractions[i]) return i;
    }
    return legFractions.length - 1;
}

/**
 * Straight-line route through the stops in journey order (consecutive
 * duplicate points removed). Used as the deterministic Demo Mode route when
 * the stored route geometry does not cover the trip from its origin (e.g.
 * after a mid-trip reroute, or when no geometry exists).
 * @param {Array<{location?:{latitude:number,longitude:number}}>} stops
 * @returns {Array<{lat:number,lng:number}>}
 */
export function buildStopRoute(stops) {
    const points = [];
    for (const stop of (Array.isArray(stops) ? stops : [])) {
        const loc = stop && stop.location;
        if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) continue;
        const last = points[points.length - 1];
        if (last && last.lat === loc.latitude && last.lng === loc.longitude) continue;
        points.push({ lat: loc.latitude, lng: loc.longitude });
    }
    return points;
}

/**
 * True when the route's first point is within maxMeters of `location`
 * (accepts {latitude, longitude} or {lat, lng}; falls back to the route's
 * second point if the first is invalid).
 */
export function routeStartsNear(routePoints, location, maxMeters = 1000) {
    if (!Array.isArray(routePoints) || routePoints.length === 0) return false;
    const target = routePointLatLng(location);
    if (!target) return false;
    let first = routePointLatLng(routePoints[0]);
    if (!first) first = routePointLatLng(routePoints[1] ?? null);
    if (!first) return false;
    const limit = Number.isFinite(maxMeters) && maxMeters >= 0 ? maxMeters : 1000;
    return haversineMeters(first[0], first[1], target[0], target[1]) <= limit;
}
