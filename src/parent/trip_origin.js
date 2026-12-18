/**
 * trip_origin.js — shared "where does this trip start?" helpers for the parent
 * UI. Van Explorer routes from the FIRST STOP OF THE FIRST LEG: that stop is
 * the trip's starting point for the map route, live progress and Demo Mode.
 * Parents who drive from home first must add home as that stop.
 */

/** Legs sorted by sort_order (works for trip legs and run legs). */
export function sortedLegs(trip) {
    return [...(trip?.legs || [])].sort((a, b) =>
        ((a?.sort_order ?? 0) - (b?.sort_order ?? 0)) || ((a?.id ?? 0) - (b?.id ?? 0)));
}

/** Stops of a leg sorted by sort_order (supports trip stops and run_stops). */
export function sortedStops(leg) {
    const stops = Array.isArray(leg?.stops) ? leg.stops : (Array.isArray(leg?.run_stops) ? leg.run_stops : []);
    return [...stops].sort((a, b) =>
        ((a?.sort_order ?? 0) - (b?.sort_order ?? 0)) || ((a?.id ?? 0) - (b?.id ?? 0)));
}

/**
 * Look up the trip's starting point: the first stop of the first leg.
 * @param {object|null|undefined} trip Hydrated trip or hydrated active run.
 * @returns {{ firstLeg: object|null, firstStop: object|null, stopCount: number, startsAtOvernight: boolean }}
 */
export function getTripOrigin(trip) {
    const legs = sortedLegs(trip);
    const firstLeg = legs[0] || null;
    const firstStop = firstLeg ? (sortedStops(firstLeg)[0] || null) : null;
    const stopCount = legs.reduce((n, leg) => {
        const stops = Array.isArray(leg?.stops) ? leg.stops : (Array.isArray(leg?.run_stops) ? leg.run_stops : []);
        return n + stops.length;
    }, 0);
    return {
        firstLeg,
        firstStop,
        stopCount,
        startsAtOvernight: firstStop?.stop_type === 'overnight',
    };
}
