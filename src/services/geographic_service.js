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
  { threshold: 0.00, town: "Finneytown", county: "Hamilton", state: "OH" },
  { threshold: 0.01, town: "Wyoming", county: "Hamilton", state: "OH" },
  { threshold: 0.02, town: "Reading", county: "Hamilton", state: "OH" },
  { threshold: 0.03, town: "Sharonville", county: "Hamilton", state: "OH" },
  { threshold: 0.04, town: "Mason", county: "Warren", state: "OH" },
  { threshold: 0.05, town: "Kings Mills", county: "Warren", state: "OH" },
  { threshold: 0.06, town: "Lebanon", county: "Warren", state: "OH" },
  { threshold: 0.10, town: "Wilmington", county: "Clinton", state: "OH" },
  { threshold: 0.20, town: "Washington Court House", county: "Fayette", state: "OH" },
  { threshold: 0.30, town: "Columbus", county: "Franklin", state: "OH" },
  { threshold: 0.50, town: "Hershey", county: "Dauphin", state: "PA" }
];

export function getGeographicContext(lat, lng, progress) {
  // Sort thresholds descending to find the highest one passed
  const sorted = [...MOCK_THRESHOLDS].sort((a, b) => b.threshold - a.threshold);
  const match = sorted.find(t => progress >= t.threshold);
  return match || MOCK_THRESHOLDS[0];
}
