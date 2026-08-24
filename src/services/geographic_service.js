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
    return { town: "Unknown", county: "Traveling through...", state: "Unknown" };
  }
  const startStop = data.stops.find(s => s.id === currentLeg.startStopId);
  if (!startStop) {
    return { town: "Unknown", county: "Traveling through...", state: "Unknown" };
  }
  const town = startStop.name || "Unknown";
  let county = startStop.county;
  let state = startStop.state;
  if (!county || !state) {
    county = "Traveling through...";
    state = startStop.name || "Unknown";
  }
  return { town, county, state };
}
