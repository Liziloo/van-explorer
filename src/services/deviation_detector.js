// src/services/deviation_detector.js — sustained off-route detection.
// True only after staying > thresholdMeters from the route for >= sustainedMs
// while moving >= minSpeedMps; back on route or slow/stopped resets the timer.

import { distanceToPolylineMeters } from '../../shared/geo_utils.js';

const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);

function toTimestampMs(value) { // ms number, Date, or parseable string -> ms/null
  if (value instanceof Date) return value.getTime();
  if (isFiniteNumber(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function nonNegativeOr(value, fallback) { // finite, non-negative value or fallback
  return isFiniteNumber(value) && value >= 0 ? value : fallback;
}

// options: { thresholdMeters = 1000, sustainedMs = 120000, minSpeedMps = 3 }
export function createDeviationDetector(
  { thresholdMeters = 1000, sustainedMs = 120000, minSpeedMps = 3 } = {},
) {
  const threshold = nonNegativeOr(thresholdMeters, 1000);
  const sustained = nonNegativeOr(sustainedMs, 120000);
  const minSpeed = nonNegativeOr(minSpeedMps, 3);

  let deviatedSinceMs = null; // first sample (ms) of current off-route streak, or null

  function reset() {
    deviatedSinceMs = null;
  }

  // position: { latitude, longitude, timestamp, speedMps } (lat/lng and
  // speed accepted as aliases); routePoints in any format geo_utils accepts.
  function evaluate(position, routePoints) {
    const latitude = position?.latitude ?? position?.lat;
    const longitude = position?.longitude ?? position?.lng;
    const speedMps = position?.speedMps ?? position?.speed;
    const timestampMs = toTimestampMs(position?.timestamp);

    const { distanceMeters } = distanceToPolylineMeters(
      latitude, longitude, routePoints,
    );
    const offRoute = Number.isFinite(distanceMeters) && distanceMeters > threshold; // Infinity = no valid route/position
    const moving = isFiniteNumber(speedMps) && speedMps >= minSpeed;

    if (!offRoute || !moving || timestampMs === null) {
      reset();
      return false;
    }
    if (deviatedSinceMs === null || timestampMs < deviatedSinceMs) {
      deviatedSinceMs = timestampMs;
    }
    return timestampMs - deviatedSinceMs >= sustained;
  }

  return { evaluate, reset };
}

export default createDeviationDetector;
