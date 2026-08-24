/**
 * Geographic Context Service
 *
 * Provides town/county/state information based on the current leg's start stop.
 *
 * @param {number} latitude - The current latitude (unused currently).
 * @param {number} longitude - The current longitude (unused currently).
 * @param {Object} currentLeg - The current leg object from the trip data.
 * @param {Object} data - The full trip data object.
 * @returns {{ town: string, county: string, state: string }}
 */
export function getGeographicContext(lat, lng, currentLeg, data) {
  // Find the start stop of the current leg
  if (!currentLeg || !currentLeg.startStopId || !data || !data.stops) {
    return { town: "Traveling", county: "Unknown", state: "Unknown" };
  }
  const stop = data.stops.find(s => s.id === currentLeg.startStopId);
  if (!stop) {
    return { town: "Traveling", county: "Unknown", state: "Unknown" };
  }
  return {
    town: stop.name,
    county: stop.county || "Traveling through...",
    state: stop.state || ""
  };
}
