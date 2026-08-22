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
export function getGeographicContext(latitude, longitude, progress) {
    // Mock geographic context based on progress thresholds
    const geographicContext = [
        { threshold: 0.0, town: "Finneytown", county: "Hamilton", state: "OH" },
        { threshold: 0.2, town: "Mason", county: "Warren", state: "OH" },
        { threshold: 0.4, town: "Lebanon", county: "Warren", state: "OH" },
        { threshold: 0.6, town: "Caesar Creek", county: "Clinton", state: "OH" },
        { threshold: 0.8, town: "Jeffersonville", county: "Fayette", state: "OH" },
        { threshold: 0.9, town: "Columbus", county: "Franklin", state: "OH" }
    ];

    let ctx = geographicContext[0];
    for (const entry of geographicContext) {
        if (progress >= entry.threshold) {
            ctx = entry;
        }
    }
    return {
        town: ctx.town,
        county: ctx.county,
        state: ctx.state
    };
}
