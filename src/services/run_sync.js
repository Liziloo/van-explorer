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
 * Mutations (discovery, choice selection, runtime state) go through the
 * offline outbox sync service (`syncService.executeOrQueue`): they are sent
 * immediately when online and queued for replay on network/5xx failures.
 * A successful poll triggers `syncService.flushOutbox()` so queued mutations
 * replay once connectivity is confirmed.
 *
 * All requests go through api_client.js / route_service.js — authorization
 * (parent vs child) is enforced server-side; there are no direct routing
 * URLs or API keys in this module.
 */

import { apiGet, apiPatch, apiPost } from './api_client.js';
import { createDeviationDetector } from './deviation_detector.js';
import { createOfflineStore } from './offline_store.js';
import { fetchRunRoute } from './route_service.js';
import { createSyncService } from './sync_service.js';
import { SHARED_POSITION_POLL_MS } from './location_source.js';

const STATE_THROTTLE_MS = 25000;
const DEFAULT_POLL_INTERVAL_MS = 45000;

/**
 * Generate a client mutation id. Uses crypto.randomUUID() when available, and
 * falls back to a time + random based id on non-secure origins (plain-HTTP LAN)
 * where crypto.randomUUID is undefined.
 * @param {Crypto} [cryptoObj]
 * @returns {string}
 */
export function newMutationId(cryptoObj = globalThis.crypto) {
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  return 'mut-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/**
 * Default outbox sync service: dispatches queued mutations through
 * api_client.js, keyed on the mutation method.
 */
function createDefaultSyncService() {
  return createSyncService({
    store: createOfflineStore(),
    sendFn: ({ method, url, body }) => {
      if (method === 'PATCH') return apiPatch(url, body);
      return apiPost(url, body);
    },
  });
}

/**
 * @param {number|string} runId
 * @param {{ onRunUpdated?: (run: object) => void,
 *           onRouteUpdated?: (route: object) => void,
 *           onPositionUpdated?: (position: object) => void,
 *           apiGetFn?: (path: string) => Promise<any>,
 *           syncService?: { executeOrQueue: (item: object) => Promise<object>,
 *             flushOutbox: () => Promise<object> } }} [callbacks]
 * @returns {{
 *   sendDiscovery: (poiId: number|string) => Promise<object>,
 *   sendChoiceSelection: (groupId: number|string, choiceId: number|string) => Promise<object>,
 *   syncRuntimeState: (state: object) => Promise<object|null>,
 *   checkDeviationAndReroute: (loc: object, routePoints: Array) => Promise<object|null>,
 *   startPolling: (intervalMs?: number) => void,
 *   stopPolling: () => void,
 *   startPositionPolling: (intervalMs?: number) => void,
 *   stopPositionPolling: () => void,
 * }}
 */
export function createRunSync(
  runId,
  {
    onRunUpdated,
    onRouteUpdated,
    onPositionUpdated,
    apiGetFn = apiGet,
    syncService: injectedSyncService,
  } = {},
) {
  const deviationDetector = createDeviationDetector();
  const syncService = injectedSyncService ?? createDefaultSyncService();

  let lastStateSentAtMs = null;
  let lastSentCurLeg;
  let lastSentCurStop;
  let pollTimer = null;
  let positionPollTimer = null;

  async function sendDiscovery(poiId) {
    const clientMutationId = newMutationId();
    return syncService.executeOrQueue({
      method: 'POST',
      url: '/api/runs/' + runId + '/discoveries',
      body: {
        run_poi_id: poiId,
        client_mutation_id: clientMutationId,
      },
      clientMutationId,
    });
  }

  async function sendChoiceSelection(groupId, choiceId) {
    const clientMutationId = newMutationId();
    return syncService.executeOrQueue({
      method: 'POST',
      url: '/api/runs/' + runId + '/choice-groups/' + groupId + '/select',
      body: {
        run_choice_id: choiceId,
        client_mutation_id: clientMutationId,
      },
      clientMutationId,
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
      return await syncService.executeOrQueue({
        method: 'PATCH',
        url: '/api/runs/' + runId + '/state',
        body: state,
      });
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
      // Poll succeeded => connectivity is back; replay any queued mutations.
      try {
        void syncService.flushOutbox()?.catch?.(() => {});
      } catch {
        // Background poll: a flush failure must not break the poll cycle.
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

  // Lightweight shared-position poll (GET /api/runs/active/position): used
  // only while shared GPS mode is active so follower devices move within ~5 s.
  async function positionPollOnce() {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    try {
      const position = await apiGetFn('/api/runs/active/position');
      if (position && typeof onPositionUpdated === 'function') {
        onPositionUpdated(position);
      }
    } catch (err) {
      // 404 means the run ended / no active run: stop polling.
      if (err && err.status === 404) {
        stopPositionPolling();
      }
      // Other failures are transient; the next tick retries.
    }
  }

  function startPositionPolling(intervalMs = SHARED_POSITION_POLL_MS) {
    if (positionPollTimer !== null) return;
    positionPollOnce();
    positionPollTimer = setInterval(positionPollOnce, intervalMs);
  }

  function stopPositionPolling() {
    if (positionPollTimer !== null) {
      clearInterval(positionPollTimer);
      positionPollTimer = null;
    }
  }

  return {
    sendDiscovery,
    sendChoiceSelection,
    syncRuntimeState,
    checkDeviationAndReroute,
    startPolling,
    stopPolling,
    startPositionPolling,
    stopPositionPolling,
  };
}

export default createRunSync;
