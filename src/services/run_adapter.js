/**
 * run_adapter.js — adapt a hydrated active run (GET /api/runs/active) to the
 * view shape consumed by map_service.js / geographic_service.js /
 * time_engine.js (data.trip.legs, data.stops, data.pois, data.timeReferences,
 * discoveredIds, userChoices), plus the no-active-run card. Vanilla ES6+.
 */
import { apiGet } from './api_client.js';
import { createOfflineStore } from './offline_store.js';

// offline_store.js exposes a factory (no singleton); lazily build one store
// and rebuild it if globalThis.indexedDB changes (e.g. test doubles).
let cachedStore = null;
let cachedIndexedDB = undefined;
function getOfflineStore() {
    const indexedDBImpl = globalThis.indexedDB;
    if (!cachedStore || cachedIndexedDB !== indexedDBImpl) {
        cachedStore = createOfflineStore(indexedDBImpl);
        cachedIndexedDB = indexedDBImpl;
    }
    return cachedStore;
}

function setOfflineBannerVisible(visible) {
    try {
        const banner = globalThis.document?.getElementById?.('offline-banner');
        if (banner) banner.hidden = !visible;
    } catch {
        // No DOM (e.g. Node tests) — banner toggling is best-effort.
    }
}

/**
 * Decode a Google encoded polyline into [{ lat, lng }, ...].
 * Returns [] for empty/non-string input; stops at a truncated tail.
 * @param {string} encoded
 * @returns {Array<{lat:number,lng:number}>}
 */
export function decodePolyline(encoded) {
    if (typeof encoded !== 'string' || encoded.length === 0) return [];
    const points = [];
    let index = 0, lat = 0, lng = 0;
    const nextDelta = () => {
        let value = 0, shift = 0, component;
        do {
            if (index >= encoded.length) return null;
            component = encoded.charCodeAt(index++) - 63;
            value += (component & 0x1f) << shift;
            shift += 5;
        } while (component >= 0x20);
        return value & 1 ? (value + 1) / -2 : value / 2;
    };
    let dLat;
    while (index < encoded.length && (dLat = nextDelta()) !== null) {
        lat += dLat;
        const dLng = nextDelta();
        if (dLng === null) break;
        lng += dLng;
        points.push({ lat: lat / 1e5, lng: lng / 1e5 });
    }
    return points;
}

/**
 * GET /api/runs/active; resolves null when no run is active (404).
 * Caches every successful response via saveActiveRun() and hides
 * #offline-banner. On network (status 0) / 5xx failure, falls back to
 * loadActiveRun() and shows #offline-banner. 401 (and other statuses) rethrow.
 */
export async function fetchActiveRunData() {
    try {
        const run = await apiGet('/api/runs/active');
        try {
            await getOfflineStore().saveActiveRun(run);
        } catch {
            // Caching is best-effort; a failed save must not break the live run.
        }
        setOfflineBannerVisible(false);
        return run;
    } catch (err) {
        if (err && err.status === 404) {
            try { await getOfflineStore().clearActiveRun(); } catch {}
            return null;
        }
        if (err && (err.status === 0 || err.status >= 500)) {
            const cachedRun = await getOfflineStore().loadActiveRun();
            setOfflineBannerVisible(true);
            if (cachedRun) {
                const pending = await getOfflineStore().listMutations().catch(() => []);
                for (const m of pending) {
                    const url = m?.url || '';
                    const body = m?.body || {};
                    if (/\/discoveries$/.test(url) && body?.poi_id != null) {
                        const poi = (cachedRun.pois || []).find((p) => p && p.id === body.poi_id);
                        if (poi) poi.status = 'discovered';
                        if (!Array.isArray(cachedRun.discoveries)) cachedRun.discoveries = [];
                        cachedRun.discoveries.push({ poi_id: body.poi_id });
                    }
                    const match = /\/choice-groups\/(\d+)\/select$/.exec(url);
                    if (match) {
                        const groupId = Number(match[1]);
                        if (!Array.isArray(cachedRun.choice_states)) cachedRun.choice_states = [];
                        let state = cachedRun.choice_states.find((s) => s && s.group_id === groupId);
                        if (state) {
                            state.selected_choice_id = body.choice_id;
                            state.status = 'selected';
                        } else {
                            state = {
                                group_id: groupId,
                                selected_choice_id: body.choice_id,
                                status: 'selected',
                            };
                            cachedRun.choice_states.push(state);
                        }
                    }
                }
            }
            return cachedRun;
        }
        throw err;
    }
}

/**
 * Convert a hydrated run (legs[].run_stops[].run_choice_groups[].run_choices[],
 * pois, choice_states, discoveries, time_references, route_geom) into the
 * shape the child services expect. Returns null for a null/undefined run.
 */
export function normalizeRunToTripView(run) {
    if (!run) return null;
    const runLegs = Array.isArray(run.legs) ? run.legs : [];
    const runPois = Array.isArray(run.pois) ? run.pois : [];

    const stops = runLegs.flatMap((leg) => (leg.run_stops || []).filter((s) => s.status !== 'skipped').map((s) => ({
        ...s,
        kind: 'stop',
        type: s.stop_type || 'destination',
        description: s.description || '',
        location: { latitude: s.lat, longitude: s.lng },
        choiceGroups: (s.run_choice_groups || []).map((g) => ({
            id: g.id, title: g.name, name: g.name, prompt_text: g.prompt_text ?? null,
            choices: (g.run_choices || []).map((c) => ({
                id: c.id, name: c.label, label: c.label, image_id: c.image_id ?? null,
            })),
        })),
    })));

    const pois = runPois.map((p) => ({
        ...p,
        kind: 'poi',
        legId: p.leg_id ?? null,
        description: p.description || '',
        trivia: p.trivia || '',
        location: { latitude: p.lat, longitude: p.lng },
    }));

    const legs = runLegs.map((leg) => {
        const legStops = (leg.run_stops || []).filter((s) => s.status !== 'skipped');
        return {
            id: leg.id, name: leg.name ?? null,
            startStopId: legStops[0]?.id ?? null,
            endStopId: legStops[legStops.length - 1]?.id ?? null,
            poiIds: runPois.filter((p) => p.leg_id === leg.id || p.leg_id == null).map((p) => p.id),
        };
    });

    const discoveredIds = new Set();
    for (const p of runPois) if (p.status === 'discovered') discoveredIds.add(p.id);
    for (const d of run.discoveries || []) if (d?.poi_id != null) discoveredIds.add(d.poi_id);

    // Map by group_id; also bracket-accessible ([groupId]) for object callers.
    const choiceStatesByGroup = new Map();
    const userChoices = {};
    for (const state of run.choice_states || []) {
        if (state?.group_id == null) continue;
        choiceStatesByGroup.set(state.group_id, state);
        choiceStatesByGroup[state.group_id] = state;
        if (state.selected_choice_id != null) userChoices[state.group_id] = state.selected_choice_id;
    }

    let routePoints = [];
    try { routePoints = decodePolyline(run.route_geom); } catch { routePoints = []; }

    const timeReferences = (run.time_references || []).map((ref) => ({
        ...ref,
        id: ref.id ?? ref.name,
        name: ref.name,
        durationSeconds: Number.isFinite(ref.minutes) ? ref.minutes * 60 : (ref.durationSeconds ?? 0),
    }));

    const data = {
        trip: {
            id: run.trip_id ?? run.id,
            name: run.title || run.name || '',
            start: stops[0]?.id ?? null,
            destination: stops[stops.length - 1]?.id ?? null,
            legs,
        },
        stops, pois, timeReferences,
    };

    return {
        run, data, legs, stops, pois, timeReferences,
        id: run.id, tripId: run.trip_id ?? null,
        title: run.title || '', status: run.status ?? null,
        progress: Number.isFinite(run.progress) ? run.progress : 0,
        curLegId: run.cur_leg_id ?? null, curStopId: run.cur_stop_id ?? null,
        currentLegIndex: Math.max(0, legs.findIndex((l) => l.id === run.cur_leg_id)),
        discoveredIds, choiceStatesByGroup, userChoices,
        routePoints, routeGeom: run.route_geom ?? null,
        lastLat: run.last_lat ?? null, lastLng: run.last_lng ?? null,
        lastGpsAt: run.last_gps_at ?? null,
        gpsSource: run.gps_source === 'shared' ? 'shared' : 'device',
    };
}

/** Kid-friendly empty state; parents also get an "Open Parent Manager" button. */
export function renderNoActiveRun(container, { isParent = false, onOpenParent } = {}) {
    if (!container) return;
    container.innerHTML = `
        <div class="no-active-run-card" role="status">
            <h2>🚐 No active trip started yet</h2>
            <p>Ask a grown-up to start a trip, then hop in and explore!</p>
            ${isParent ? '<button type="button" class="no-active-run-btn" data-open-parent>Open Parent Manager</button>' : ''}
        </div>`;
    if (isParent && typeof onOpenParent === 'function') {
        container.querySelector?.('[data-open-parent]')
            ?.addEventListener('click', () => onOpenParent());
    }
}

