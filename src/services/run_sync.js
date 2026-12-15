/**
 * run_sync.js — client-side synchronization for an active run.
 *
 * Bundles the kid-device run mutations and background refreshes:
 * - discovery / choice-selection POSTs, each with a fresh
 *   `client_mutation_id` (crypto.randomUUID()) so the server can treat a
 *   resend of the same mutation idempotently (docs/spec-api.md).
 * - runtime-state PATCHes, throttled to one per 25000 ms unless the
 *   current leg/stop changed (then the update is sent immediately).
 * - sustained-deviation checks that trigger a server-side reroute.
 * - visibility-gated polling of the active run.
 *
 * All requests go through api_client.js / route_service.js — authorization
 * (parent vs child) is enforced server-side; there are no direct routing
 * URLs or API keys in this module.
 */

import { apiGet, apiPatch, apiPost } from './api_client.js';
import { createDeviationDetector } from './deviation_detector.js';
import { fetchRunRoute } from './route_service.js';

const STATE_THROTTLE_MS = 25000;
const DEFAULT_POLL_INTERVAL_MS = 45000;

/**
 * @param {number|string} runId
 * @param {{ onRunUpdated?: (run: object) => void,
 *           onRouteUpdated?: (route: object) => void }} [callbacks]
 * @returns {{
 *   sendDiscovery: (poiId: number|string) => Promise<object>,
 *   sendChoiceSelection: (groupId: number|string, choiceId: number|string) => Promise<object>,
 *   syncRuntimeState: (state: object) => Promise<object|null>,
 *   checkDeviationAndReroute: (loc: object, routePoints: Array) => Promise<object|null>,
 *   startPolling: (intervalMs?: number) => void,
 *   stopPolling: () => void,
 * }}
 */
export function createRunSync(runId, { onRunUpdated, onRouteUpdated } = {}) {
  const deviationDetector = createDeviationDetector();

  let lastStateSentAtMs = null;
  let lastSentCurLeg;
  let lastSentCurStop;
  let pollTimer = null;

  async function sendDiscovery(poiId) {
    return apiPost('/api/runs/' + runId + '/discoveries', {
      run_poi_id: poiId,
      client_mutation_id: crypto.randomUUID(),
    });
  }

  async function sendChoiceSelection(groupId, choiceId) {
    return apiPost('/api/runs/' + runId + '/choice-groups/' + groupId + '/select', {
      run_choice_id: choiceId,
      client_mutation_id: crypto.randomUUID(),
    });
  }

  // Throttled to one PATCH per 25000 ms, unless cur_leg / cur_stop changed
  // since the last sent state. Throttled calls resolve to null without sending.
  async function syncRuntimeState(state = {}) {
    const hasLeg = Object.prototype.hasOwnProperty.call(state, 'cur_leg');
    const hasStop = Object.prototype.hasOwnProperty.call(state, 'cur_stop');
    const legOrStopChanged =
      (hasLeg && state.cur_leg !== lastSentCurLeg) ||
      (hasStop && state.cur_stop !== lastSentCurStop);

    const now = Date.now();
    if (
      !legOrStopChanged &&
      lastStateSentAtMs !== null &&
      now - lastStateSentAtMs < STATE_THROTTLE_MS
    ) {
      return null;
    }

    lastStateSentAtMs = now;
    if (hasLeg) lastSentCurLeg = state.cur_leg;
    if (hasStop) lastSentCurStop = state.cur_stop;

    try {
      return await apiPatch('/api/runs/' + runId + '/state', state);
    } catch (err) {
      lastStateSentAtMs = null; // allow the next call to retry immediately
      throw err;
    }
  }

  async function checkDeviationAndReroute(loc, routePoints) {
    if (!deviationDetector.evaluate(loc, routePoints)) {
      return null;
    }
    const route = await fetchRunRoute(runId, loc);
    if (typeof onRouteUpdated === 'function') {
      onRouteUpdated(route);
    }
    return route;
  }

  async function pollOnce() {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    try {
      const run = await apiGet('/api/runs/active');
      if (run && typeof onRunUpdated === 'function') {
        onRunUpdated(run);
      }
    } catch {
      // Background poll: ignore transient failures; the next tick retries.
    }
  }

  function startPolling(intervalMs = DEFAULT_POLL_INTERVAL_MS) {
    if (pollTimer !== null) return;
    pollOnce();
    pollTimer = setInterval(pollOnce, intervalMs);
  }

  function stopPolling() {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  return {
    sendDiscovery,
    sendChoiceSelection,
    syncRuntimeState,
    checkDeviationAndReroute,
    startPolling,
    stopPolling,
  };
}

export default createRunSync;
