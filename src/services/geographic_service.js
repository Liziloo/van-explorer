/**
 * Geographic Context Service
 *
 * Provides town/county/state information based on the van's actual GPS coordinates.
 *
 * @param {number} latitude - The current latitude.
 * @param {number} longitude - The current longitude.
 * @param {Object} currentLeg - The current leg object from the trip data.
 * @param {Object} data - The full trip data object.
 * @returns {{ town: string, county: string, state: string }}
 */
export function getGeographicContext(lat, lng, currentLeg, data) {
  // Use the van's actual coordinates to find the nearest stop.
  if (!data || !data.stops || data.stops.length === 0) {
    // fallback to leg start stop's data
    if (currentLeg && currentLeg.startStopId) {
      const stop = data && data.stops ? data.stops.find(s => s.id === currentLeg.startStopId) : null;
      if (stop) {
        return {
          town: stop.name,
          county: stop.county || "Traveling through...",
          state: stop.state || ""
        };
      }
    }
    return { town: "Traveling", county: "Unknown", state: "Unknown" };
  }

  let nearestStop = data.stops[0];
  let nearestDist = Infinity;

  for (const stop of data.stops) {
    const stopLat = stop.location.latitude;
    const stopLng = stop.location.longitude;
    // Simple squared distance in degrees (good enough for nearby stops)
    const dLat = lat - stopLat;
    const dLng = lng - stopLng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < nearestDist) {
      nearestDist = distSq;
      nearestStop = stop;
    }
  }

  return {
    town: nearestStop.name,
    county: nearestStop.county || "Traveling through...",
    state: nearestStop.state || ""
  };
}
