/**
 * Geographic Context Service
 *
 * Provides town/county/state information based on latitude/longitude and progress.
 * Currently uses a mock threshold-based lookup.
 * TODO: Replace with a real reverse geocoding API (e.g., Google Maps Geocoding API).
 *
 * @param {number} latitude - The current latitude.
 * @param {number} longitude - The current longitude.
 * @param {number} progress - A value between 0 and 1 representing trip progress.
 * @returns {{ town: string, county: string, state: string }}
 */
const MOCK_THRESHOLDS = [
  { threshold: 0.0, town: "Finneytown", county: "Hamilton", state: "OH" },
  { threshold: 0.1, town: "Wyoming", county: "Hamilton", state: "OH" },
  { threshold: 0.2, town: "Mason", county: "Warren", state: "OH" },
  { threshold: 0.3, town: "Kings Mills", county: "Warren", state: "OH" },
  { threshold: 0.4, town: "Lebanon", county: "Warren", state: "OH" },
  { threshold: 0.5, town: "Oregonia", county: "Warren", state: "OH" },
  { threshold: 0.6, town: "Caesar Creek", county: "Clinton", state: "OH" },
  { threshold: 0.7, town: "New Jasper", county: "Greene", state: "OH" },
  { threshold: 0.8, town: "Jeffersonville", county: "Fayette", state: "OH" },
  { threshold: 0.9, town: "Grove City", county: "Franklin", state: "OH" },
  { threshold: 0.95, town: "Columbus", county: "Franklin", state: "OH" }
];

export function getGeographicContext(latitude, longitude, progress) {
    const thresholds = [...MOCK_THRESHOLDS].sort((a, b) => b.threshold - a.threshold);
    const match = thresholds.find(t => progress >= t.threshold);
    const ctx = match || MOCK_THRESHOLDS[0];

    return {
        town: ctx.town,
        county: ctx.county,
        state: ctx.state
    };
}
