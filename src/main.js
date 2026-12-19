import { initMap, updateVanMarker, markAsDiscovered, updateMapView, fitToJourney, centerOnVan, isProgrammaticMapMove, setCurrentVanCoords, refreshPoiMarkers } from './services/map_service.js';
import { startTracking, startRealTracking } from './services/location_service.js';
import { routePointLatLng, computeLegMetrics, progressAtDistance, closestRouteIndex, legIndexForProgress, buildStopRoute, routeStartsNear } from './services/route_progress.js';
import { fetchRunRoute } from './services/route_service.js';
import { fetchActiveRunData, normalizeRunToTripView, decodePolyline, renderNoActiveRun } from './services/run_adapter.js';
import { formatClockTime, formatKidTime } from './services/time_engine.js';
import { showLocationCard } from './ui/location_card.js';
import { getGeographicContext } from './services/geographic_service.js';
import { createRunSync } from './services/run_sync.js';
import { normalizeSharedFix, resolveActiveSource } from './services/location_source.js';
import { escapeHtml } from './auth/auth_ui.js';

/**
 * The app no longer self-starts on `DOMContentLoaded`. Instead it exposes a
 * single async entry point, `startChildApp()`, that the bootstrap script
 * (`src/app_bootstrap.js`) calls once the session has been confirmed as
 * `child`. This lets the parent flow render the role bar + parent workspace
 * first and switch to the child view on demand, while the child flow
 * (straight-into-the-map) is preserved via the same function.
 */

let USE_REAL_GPS = true;
// Populated from the active run in runChildApp() (normalizeRunToTripView);
// the server-side run state is the source of truth, not localStorage.
let discoveredIds = new Set();
let userChoices = {};
let milestonesRendered = false;
let isTrackingVan = false;
let lastAutoOpenedStopId = null;
// True while the simulated Demo Mode tracker is driving location updates.
// Demo Mode must never write runtime state or trigger reroutes on the server.
let isDemoMode = false;
// Per-leg progress fractions, (re)built by recomputeRouteMetrics() in
// runChildApp() and kept current by onRouteUpdated.
let legFractions = [];
// Set in runChildApp() once the active run loads (see createRunSync below).
let runSync = null;
// Shared GPS source mode from the active run: 'device' | 'shared'. Kept at
// module scope so setGpsWaiting() can pick the right waiting-bar text.
let gpsSource = 'device';

function setGpsWaiting(visible) {
    const el = document.getElementById('gps-status');
    if (el) el.hidden = !visible;
    const textEl = document.getElementById('gps-status-text');
    if (textEl) {
        textEl.textContent = gpsSource === 'shared'
            ? 'Waiting for shared GPS…'
            : 'Waiting for GPS…';
    }
}

function handlePoiDiscovery(poi) {
    discoveredIds.add(poi.id);
    if (isDemoMode) {
        // Demo Mode is local-only: never push simulated discoveries to the server.
        markAsDiscovered(poi.id);
        return;
    }
    localStorage.setItem('van_explorer_discoveries', JSON.stringify([...discoveredIds]));
    markAsDiscovered(poi.id);
    if (runSync) {
        runSync.sendDiscovery(poi.id).catch(err => console.warn('Discovery sync failed:', err));
    }
}

function onSelectChoice(groupId, choiceId) {
    if (isDemoMode) {
        // Demo Mode is local-only: keep the choice in the UI state only.
        userChoices[groupId] = choiceId;
        return;
    }
    if (runSync) {
        runSync.sendChoiceSelection(groupId, choiceId).catch(err => console.warn('Choice sync failed:', err));
    }
}

function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371000; // metres
    const toRad = x => x * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

function renderRibbonMilestones(data, legFractions) {
    const track = document.querySelector('.ribbon-track');
    if (!track) return;

    // Remove existing milestones
    track.querySelectorAll('.milestone').forEach(m => m.remove());

    const stops = data.stops;
    const legs = data.trip.legs;

    // Build array of stop IDs: [startStopId, ...legEndStopIds]
    const stopsToRender = [data.trip.start, ...legs.map(l => l.endStopId)];

    for (let i = 0; i < stopsToRender.length; i++) {
        const stopId = stopsToRender[i];
        const stop = stops.find(s => s.id === stopId);
        if (!stop) continue;

        const container = document.createElement('div');
        container.className = 'milestone';

        // Determine left position
        let leftPct;
        if (i === 0) {
            leftPct = 0;
        } else {
            leftPct = legFractions[i - 1] * 100;
        }
        container.style.left = leftPct + '%';

        // Apply low/high based on index parity
        if (i % 2 === 0) {
            container.classList.add('milestone-low');
        } else {
            container.classList.add('milestone-high');
        }

        // Apply start/end classes
        if (i === 0) {
            container.classList.add('milestone-start');
        } else if (i === stopsToRender.length - 1) {
            container.classList.add('milestone-end');
        } else {
            container.style.transform = 'translateX(-50%)';
        }

        const stem = document.createElement('div');
        stem.className = 'milestone-stem';
        container.appendChild(stem);
        const label = document.createElement('div');
        label.className = 'milestone-label';
        label.textContent = stop.name;
        container.appendChild(label);
        track.appendChild(container);
    }
}

async function runChildApp(options = {}) {
    let map;
    let runReady = false;
    let lastCoords = null;
    let routeMetadata = null;
    let routePoints = null;
    let currentRouteIndex = 0;
    let estimatedSpeedMps = null;
    let lastGpsTimestamp = null;
    let lastRouteIndex = null;
    let deadReckoningTimerId = null;
    let cumulativeDistances = [];
    // Last trusted overall progress fraction (0..1). Used when a GPS fix is
    // too far from the route to trust for progress/leg updates.
    let lastProgress = 0;
    const DEAD_RECKONING_MAX_MS = 300000;
    const RECENT_SPEED_MAX_AGE_MS = 120000;
    // Fixes farther than this from the route geometry are treated as
    // off-route: they still move the van marker, but never update progress,
    // the current leg, or the shared run state.
    const OFF_ROUTE_TRUST_M = 5000;

    try {
        const run = await fetchActiveRunData();
        if (!run) {
            renderNoActiveRun(document.getElementById('map') || document.body, { isParent: options.isParent === true, onOpenParent: options.onOpenParent });
            return 'no_run';
        }

        const normalized = normalizeRunToTripView(run);
        const data = normalized.data;
        discoveredIds = normalized.discoveredIds;
        userChoices = normalized.userChoices;
        gpsSource = normalized.gpsSource === 'shared' ? 'shared' : 'device';
        const isParentDevice = options.isParent === true;
        // Latest shared fix (from the position poll or initial run payload) and
        // latest local GPS fix, used to resolve which source drives the display.
        let lastSharedFix = normalizeSharedFix(run);
        let lastLocalFix = null;

        // Rebuild every route-derived metric in one place: per-leg point
        // slices, ribbon legFractions, and cumulative distances for dead
        // reckoning. Called at initial setup and again whenever the route is
        // rerouted or the leg structure changes.
        const recomputeRouteMetrics = () => {
            const metrics = computeLegMetrics(routePoints, data.stops, data.trip.legs);
            cumulativeDistances = metrics.cumulativeDistances;
            legFractions = metrics.legFractions;
            data.trip.legs.forEach((leg, i) => {
                const range = metrics.legRanges[i];
                leg.points = (range && Array.isArray(routePoints))
                    ? routePoints.slice(range.startIdx, range.endIdx + 1)
                    : [];
            });
        };

        // Poll for server-side run updates (parent edits, reroutes) and let
        // run_sync trigger a reroute on sustained deviation. Callbacks are
        // no-ops until the map/route are ready (guarded below).
        runSync = createRunSync(run.id, {
            onPositionUpdated: (position) => {
                lastSharedFix = normalizeSharedFix(position);
                if (isDemoMode || !runReady || !map) return;
                const activeSource = resolveActiveSource({
                    gpsSource,
                    sharedFix: lastSharedFix,
                    localFix: lastLocalFix,
                    isParent: isParentDevice,
                    isDemo: isDemoMode,
                });
                if (activeSource === 'shared' && lastSharedFix) {
                    handleLocationUpdate(lastSharedFix);
                } else if (gpsSource === 'shared' && activeSource === 'none') {
                    setGpsWaiting(true);
                    startDeadReckoning();
                }
            },
            onRunUpdated: (updatedRun) => {
                if (!updatedRun) return;
                // Refresh the shared GPS mode from the full poll; start/stop the
                // lightweight position poll to match.
                const nextGpsSource = updatedRun.gps_source === 'shared' ? 'shared' : 'device';
                if (nextGpsSource !== gpsSource) {
                    gpsSource = nextGpsSource;
                    if (gpsSource === 'shared') {
                        runSync.startPositionPolling();
                    } else {
                        runSync.stopPositionPolling();
                        lastSharedFix = null;
                    }
                    const statusEl = document.getElementById('gps-status');
                    if (statusEl && !statusEl.hidden) setGpsWaiting(true);
                }
                if (!runReady || !map) return;
                try {
                    const next = normalizeRunToTripView(updatedRun);
                    if (!next) return;
                    // Mutate the discovery/choice state in place: map_service
                    // and marker click handlers hold references to these
                    // objects, so reassigning them would leave stale state.
                    for (const id of next.discoveredIds) discoveredIds.add(id);
                    for (const k of Object.keys(userChoices)) delete userChoices[k];
                    Object.assign(userChoices, next.userChoices);

                    // Refresh stops/legs; only recompute the route metrics when
                    // the leg structure (stop counts) actually changed.
                    const legShape = (d) =>
                        `${d.stops.length}|${d.trip.legs.map(l => `${l.startStopId}>${l.endStopId}`).join(',')}`;
                    const prevShape = legShape(data);
                    const prevLegPoints = data.trip.legs.map(l => l.points);
                    data.stops = next.data.stops;
                    data.trip.legs = next.data.trip.legs;
                    if (legShape(data) !== prevShape) {
                        recomputeRouteMetrics();
                    } else {
                        // Same structure: carry the existing per-leg slices over
                        // to the freshly normalized leg objects.
                        data.trip.legs.forEach((leg, i) => {
                            if (prevLegPoints[i]) leg.points = prevLegPoints[i];
                        });
                    }

                    discoveredIds.forEach(id => markAsDiscovered(id));
                    // shouldFitBounds=false: a background poll must never snap
                    // the map back to the leg bounds while the child is panning.
                    updateMapView(map, data, currentLegIndex, discoveredIds, routePoints, data.trip.legs[currentLegIndex]?.points, userChoices, lastCoords, handlePoiDiscovery, onSelectChoice, false);
                } catch (err) {
                    console.warn('Run update handling failed:', err);
                }
            },
            onRouteUpdated: (route) => {
                if (!runReady) return;
                try {
                    const pts = decodePolyline(route?.route_geom);
                    if (!pts.length || !map) return;
                    routePoints = pts;
                    recomputeRouteMetrics();
                    renderRibbonMilestones(data, legFractions);
                    // shouldFitBounds=false: a reroute refresh must not reset
                    // the child's current pan/zoom position.
                    updateMapView(map, data, currentLegIndex, discoveredIds, routePoints, data.trip.legs[currentLegIndex]?.points, userChoices, lastCoords, handlePoiDiscovery, onSelectChoice, false);
                } catch (err) {
                    console.warn('Route update handling failed:', err);
                }
            },
        });
        runSync.startPolling();
        // Start the lightweight shared-position poll immediately when shared
        // GPS mode is already active (it fetches right away).
        if (gpsSource === 'shared') {
            runSync.startPositionPolling();
        }

        // Mark already discovered POIs
        discoveredIds.forEach(id => markAsDiscovered(id));

        const stops = data.stops;
        const legs = data.trip.legs;
        const tripStartStop = data.stops.find(s => s.id === data.trip.start) || data.stops[0];
        const tripEndStop = data.stops.find(s => s.id === data.trip.destination) || data.stops[data.stops.length - 1];


        // The child view can be re-entered (e.g. after a no-run state), so the
        // map container must be emptied before Leaflet re-initializes on it.
        document.getElementById('map')?.replaceChildren();
        const m = initMap('map', { latitude: 39.2031, longitude: -84.5120 });
        // legFractions will be computed after the route points are resolved

        let currentLegIndex = normalized.currentLegIndex;
        runReady = true;

        // Initial markers for the first leg
        updateMapView(m, data, currentLegIndex, discoveredIds, undefined, undefined, userChoices, lastCoords, handlePoiDiscovery, onSelectChoice);

        // One whole-run route: prefer the geometry stored on the run, else a
        // single server-side route refresh from the trip's start stop.
        routePoints = decodePolyline(run.route_geom);
        if (!routePoints.length && tripStartStop) {
            try {
                const route = await fetchRunRoute(run.id, tripStartStop.location);
                routePoints = decodePolyline(route?.route_geom);
            } catch (err) {
                console.warn('Route API failed for active run:', err);
            }
        }
        if (!routePoints.length) {
            // Last resort: straight lines between stops, as before.
            routePoints = data.stops.map(s => ({
                lat: s.location.latitude,
                lng: s.location.longitude,
            }));
        }

        // Slice the whole-run route back into per-leg points, rebuild
        // legFractions and cumulativeDistances (all consumed by updateMapView,
        // the ribbon milestones and dead reckoning below).
        recomputeRouteMetrics();

        if (!milestonesRendered) {
            renderRibbonMilestones(data, legFractions);
            milestonesRendered = true;
        }

        // updateMapView with first leg's points
        const firstLeg = data.trip.legs[currentLegIndex];
        const firstLegPoints = firstLeg ? firstLeg.points : null;
        updateMapView(m, data, currentLegIndex, discoveredIds, routePoints, firstLegPoints, userChoices, lastCoords, handlePoiDiscovery, onSelectChoice);

        map = m;

        // Stop Find Van auto-follow as soon as the user manipulates the map
        // themselves (drag or any zoom gesture). App-initiated moves are
        // ignored so fitBounds/leg changes don't cancel following.
        map.on('dragstart', () => { isTrackingVan = false; });
        map.on('zoomstart', () => {
            if (!isProgrammaticMapMove()) isTrackingVan = false;
        });
        map.on('boxzoomstart', () => { isTrackingVan = false; });

        // Mark already discovered POIs
        discoveredIds.forEach(id => markAsDiscovered(id));

        // Determine next stop name
        const nextStop = data.stops[1] ? data.stops[1].name : 'Destination';

        const dashboardEl = document.getElementById('dashboard');
        const vanIcon = document.getElementById('van-icon');

        const totalPoints = routePoints ? routePoints.length : 0;
        const handleLocationUpdate = (loc) => {
                try {
                const isEstimate = loc.estimated === true;
                let index = loc.index;
                let totalPoints = loc.totalPoints;
                let progress;
                // False when a real GPS fix is too far from the route to be
                // trusted for progress / leg selection / server sync.
                let trustFixForProgress = true;
                if (index !== undefined && loc.routeIndex === undefined) {
                    // mock mode – distance-based progress along the simulated route
                    progress = Number.isFinite(loc.distanceFraction)
                        ? Math.max(0, Math.min(1, loc.distanceFraction))
                        : (totalPoints > 1 ? index / (totalPoints - 1) : 0);
                } else if (loc.routeIndex !== undefined) {
                    // dead reckoning – use provided routeIndex
                    index = loc.routeIndex;
                    totalPoints = routePoints ? routePoints.length : 0;
                    progress = progressAtDistance(cumulativeDistances, index);
                    currentRouteIndex = index;
                } else {
                    // real GPS – find the closest point on the route, but only
                    // trust it when the fix is actually near the route.
                    if (routePoints && routePoints.length > 0) {
                        const match = closestRouteIndex(routePoints, loc.latitude, loc.longitude);
                        const closestIdx = match.index >= 0 ? match.index : 0;
                        const offRoute = !(match.distanceMeters <= OFF_ROUTE_TRUST_M);
                        index = closestIdx;
                        totalPoints = routePoints.length;

                        if (offRoute) {
                            // A poor/cold/off-route fix must not jump the leg
                            // or write bogus progress to the server: keep the
                            // last trusted progress.
                            trustFixForProgress = false;
                            progress = lastProgress;
                        } else {
                            progress = progressAtDistance(cumulativeDistances, closestIdx);

                            // Update speed estimate
                            const now = loc.timestamp || Date.now();
                            if (lastGpsTimestamp !== null && lastRouteIndex !== null) {
                                const dist = cumulativeDistances[closestIdx] - cumulativeDistances[lastRouteIndex];
                                const dt = (now - lastGpsTimestamp) / 1000;
                                if (dt > 0 && dist >= 0) {
                                    const speed = dist / dt;
                                    const alpha = 0.3;
                                    if (estimatedSpeedMps === null) {
                                        estimatedSpeedMps = speed;
                                    } else {
                                        estimatedSpeedMps = alpha * speed + (1 - alpha) * estimatedSpeedMps;
                                    }
                                }
                            }
                            currentRouteIndex = closestIdx;
                            lastGpsTimestamp = now;
                            lastRouteIndex = closestIdx;
                        }

                        // Stop dead reckoning if running (real fixes are flowing)
                        if (deadReckoningTimerId !== null) {
                            clearInterval(deadReckoningTimerId);
                            deadReckoningTimerId = null;
                        }
                    } else {
                        index = 0;
                        totalPoints = 1;
                        progress = 0;
                    }
                }
                if (trustFixForProgress) lastProgress = progress;
                // Look ahead along the route (next point, else this leg's end stop) so the
                // van marker can face its direction of travel.
                let nextLng = null;
                const nextPoint = routePoints && index !== undefined ? routePoints[index + 1] : null;
                if (nextPoint) {
                    nextLng = nextPoint.lng !== undefined ? nextPoint.lng : (Array.isArray(nextPoint) ? nextPoint[1] : nextPoint.longitude);
                }
                if (!Number.isFinite(nextLng)) {
                    const legForLookahead = data.trip.legs[currentLegIndex];
                    const legEndStop = legForLookahead ? data.stops.find(s => s.id === legForLookahead.endStopId) : null;
                    if (legEndStop && legEndStop.location) {
                        nextLng = legEndStop.location.longitude;
                    }
                }
                updateVanMarker(map, loc, nextLng);
                // Auto-follow (app-initiated so zoom/drag listeners don't
                // mistake it for the user taking over the map).
                if (isTrackingVan) {
                    centerOnVan(map, loc, 15);
                }
                lastCoords = loc;
                setCurrentVanCoords(loc);
                const progressPercent = progress * 100;

                // Update ribbon van icon position
                if (vanIcon) {
                    vanIcon.style.left = progressPercent + '%';
                }

                // Determine current leg using progress fraction. An untrusted
                // (off-route) fix never changes the leg, and a single fix can
                // advance at most one leg forward / never move it backwards.
                let newLegIdx = legIndexForProgress(progress, legFractions);
                if (!trustFixForProgress) {
                    newLegIdx = currentLegIndex;
                } else if (newLegIdx < currentLegIndex) {
                    newLegIdx = currentLegIndex;
                } else if (newLegIdx > currentLegIndex + 1) {
                    newLegIdx = currentLegIndex + 1;
                }

                if (newLegIdx !== currentLegIndex) {
                    currentLegIndex = newLegIdx;
                    const legNew = data.trip.legs[currentLegIndex];
                    const legPointsNew = legNew ? legNew.points : null;
                    updateMapView(map, data, currentLegIndex, discoveredIds, routePoints, legPointsNew, userChoices, lastCoords, handlePoiDiscovery, onSelectChoice);
                }
                if (map) { refreshPoiMarkers(map, data, currentLegIndex, discoveredIds, userChoices, loc, handlePoiDiscovery, onSelectChoice); }

                const currentLeg = data.trip.legs[currentLegIndex];
                const targetStopId = currentLeg ? currentLeg.endStopId : data.trip.destination;
                const targetStop = data.stops.find(s => s.id === targetStopId);
                const targetLocation = targetStop ? targetStop.location : tripEndStop.location;
                const targetStopName = targetStop ? targetStop.name : 'Destination';
                const remainingDistanceMeters = haversine(
                    loc.latitude,
                    loc.longitude,
                    targetLocation.latitude,
                    targetLocation.longitude
                );
                const rawMiles = remainingDistanceMeters * 0.000621371;
                let distanceMiles;
                if (rawMiles < 1) {
                    distanceMiles = 'Just a tiny bit more!';
                } else {
                    distanceMiles = Math.round(rawMiles).toString();
                }
                const mockSpeedMPH = 60;
                const secondsRemaining = (rawMiles / mockSpeedMPH) * 3600;
                const clockStr = formatClockTime(secondsRemaining);
                const kidStr = formatKidTime(secondsRemaining, data.timeReferences);

                const ctx = getGeographicContext(loc.latitude, loc.longitude, currentLeg, data);

                const isArrivalMode = remainingDistanceMeters < 5000;
                // Auto‑open stop card when arriving
                if (remainingDistanceMeters < 300 && targetStop && targetStop.id !== lastAutoOpenedStopId) {
                    showLocationCard(targetStop, discoveredIds, userChoices, lastCoords, handlePoiDiscovery, onSelectChoice);
                    lastAutoOpenedStopId = targetStop.id;
                }
                if (dashboardEl) {
                    if (isArrivalMode) {
                        dashboardEl.classList.add('arrival-mode');
                    } else {
                        dashboardEl.classList.remove('arrival-mode');
                    }
                    dashboardEl.innerHTML = `
                        <div class="dashboard-section where-we-are" style="grid-column: 1 / span 2;">
                            <h2>Where we are: ${escapeHtml(ctx.town)}, ${escapeHtml(ctx.county)} County, ${escapeHtml(ctx.state)}</h2>
                        </div>
                        <div class="dashboard-section next-stop">
                            <h2>Next Stop: ${escapeHtml(targetStopName)} — ${escapeHtml(distanceMiles)}${distanceMiles === 'Just a tiny bit more!' ? '' : ' miles'} to go</h2>
                        </div>
                        <div class="dashboard-section how-long">
                            <h2>How long? ⏱ ${escapeHtml(clockStr)} — ${escapeHtml(kidStr)}</h2>
                        </div>
                    `;
                } else {
                    console.error("Dashboard element NOT FOUND in DOM");
                }

                if (!isEstimate && typeof setGpsWaiting === 'function') {
                    setGpsWaiting(false);
                }

                // Sync runtime state + sustained-deviation reroute (server-side).
                // Never write GPS state or trigger reroutes from dead-reckoned
                // estimates, simulated Demo Mode positions, or untrusted
                // off-route fixes (an off-route fix still feeds the deviation
                // detector so a sustained detour can trigger a reroute).
                if (runSync && !isEstimate && !isDemoMode) {
                    if (trustFixForProgress) {
                        const state = {
                            progress,
                            cur_leg: currentLeg?.id ?? null,
                            cur_stop: targetStop?.id ?? null,
                        };
                        // Followers of a shared fix must not write the run
                        // position (it came from the shared source); only the
                        // local device (including the parent beacon) posts GPS.
                        if (loc.source !== 'shared') {
                            const gpsAtMs = loc.timestamp || Date.now();
                            state.last_lat = loc.latitude;
                            state.last_lng = loc.longitude;
                            state.last_gps_at = new Date(gpsAtMs).toISOString();
                        }
                        runSync.syncRuntimeState(state).catch(err => console.warn('State sync failed:', err));
                    }
                    runSync.checkDeviationAndReroute(
                        { ...loc, speedMps: estimatedSpeedMps ?? loc.speedMps ?? loc.speed },
                        routePoints,
                    ).catch(err => console.warn('Reroute check failed:', err));
                }

                } catch (updateError) {
                    console.error('Location update error:', updateError);
                }
            };

function startDeadReckoning() {
    if (deadReckoningTimerId !== null) return false;
    if (estimatedSpeedMps === null || currentRouteIndex === null || cumulativeDistances.length === 0) return false;
    if (lastGpsTimestamp === null || Date.now() - lastGpsTimestamp > RECENT_SPEED_MAX_AGE_MS) return false;
    deadReckoningTimerId = setInterval(() => {
        const now = Date.now();
        if (now - lastGpsTimestamp >= DEAD_RECKONING_MAX_MS) {
            clearInterval(deadReckoningTimerId);
            deadReckoningTimerId = null;
            if (typeof setGpsWaiting === 'function') setGpsWaiting(true);
            return;
        }
        const elapsed = (now - lastGpsTimestamp) / 1000;
        if (elapsed < 0) return;
        const distance = estimatedSpeedMps * elapsed;
        // Advance along route
        let newIdx = currentRouteIndex;
        for (let i = currentRouteIndex + 1; i < cumulativeDistances.length; i++) {
            if (cumulativeDistances[i] - cumulativeDistances[currentRouteIndex] <= distance) {
                newIdx = i;
            } else {
                break;
            }
        }
        if (newIdx >= cumulativeDistances.length - 1) {
            newIdx = cumulativeDistances.length - 1;
        }
        const pt = routePoints[newIdx];
        if (!pt) return;
        const ptLat = pt.lat !== undefined ? pt.lat : (Array.isArray(pt) ? pt[0] : pt.latitude);
        const ptLng = pt.lng !== undefined ? pt.lng : (Array.isArray(pt) ? pt[1] : pt.longitude);
        const syntheticLoc = {
            latitude: ptLat,
            longitude: ptLng,
            accuracy: 0,
            timestamp: now,
            routeIndex: newIdx,
            estimated: true
        };
        currentRouteIndex = newIdx;
        handleLocationUpdate(syntheticLoc);
    }, 2000);
    return true;
}
let stopTracking;
const overlay = document.getElementById('gps-error-overlay');

function initMockTracking() {
    USE_REAL_GPS = false;
    isDemoMode = true;
    if (stopTracking) {
        stopTracking();
    }
    // Demo Mode is a deterministic simulation: always start at the beginning
    // of the trip (route origin), never from a possibly stale/off-route GPS
    // fix, and reset the leg/map view to match. startTracking refuses to run
    // without a position, so derive the origin from the trip's first stop (or
    // the route origin when geometry is unavailable).
    lastCoords = null;
    lastProgress = 0;
    currentRouteIndex = 0;
    isTrackingVan = false;
    const originSource = tripStartStop?.location
        || (Array.isArray(routePoints) && routePoints[0])
        || data?.stops?.[0]?.location
        || null;
    const origin = routePointLatLng(originSource);
    const startPoint = origin ? { lat: origin[0], lng: origin[1] } : null;

    // A mid-trip reroute can leave the stored route geometry starting after
    // the trip origin (or at the end of the first leg). Demo Mode must cover
    // the whole trip from the beginning, otherwise the first tick's leg
    // calculation jumps straight to a later leg. Fall back to a deterministic
    // stop-to-stop route when the stored geometry doesn't start at the origin.
    if (origin && !routeStartsNear(routePoints, { latitude: origin[0], longitude: origin[1] })) {
        const fallbackRoute = buildStopRoute(data?.stops);
        if (fallbackRoute.length > 1) {
            routePoints = fallbackRoute;
            recomputeRouteMetrics();
        }
    }

    currentLegIndex = 0;
    const startLoc = startPoint ? { latitude: startPoint.lat, longitude: startPoint.lng } : null;
    setCurrentVanCoords(startLoc);
    if (map && data) {
        if (startLoc) updateVanMarker(map, startLoc, null);
        updateMapView(
            map, data, 0, discoveredIds, routePoints,
            data.trip.legs[0]?.points, userChoices, startLoc,
            handlePoiDiscovery, onSelectChoice
        );
    }

    stopTracking = startTracking(
        routePoints,
        handleLocationUpdate,
        // Demo Mode runs the whole route: no dead-reckoning duration cap.
        { speedMultiplier: 20, maxDurationMs: Number.POSITIVE_INFINITY },
        startPoint
    );
}

const onLocalFix = (loc) => {
    lastLocalFix = loc;
    if (isDemoMode) {
        // Demo Mode keeps its existing local-only simulated behaviour.
        handleLocationUpdate({ ...loc, source: 'local' });
        return;
    }
    const activeSource = resolveActiveSource({
        gpsSource,
        sharedFix: lastSharedFix,
        localFix: lastLocalFix,
        isParent: isParentDevice,
    });
    if (activeSource === 'local') {
        // Device mode, parent beacon (shared mode + own GPS), or a follower
        // falling back to its own GPS when the shared fix is unavailable/stale.
        handleLocationUpdate({ ...loc, source: 'local' });
    } else if (gpsSource === 'shared' && activeSource === 'none') {
        setGpsWaiting(true);
        startDeadReckoning();
    }
    // Otherwise (shared mode follower with a fresh shared fix): ignore this
    // local fix for display; the shared fix drives the van marker.
};

if (USE_REAL_GPS) {
    stopTracking = startRealTracking(
        onLocalFix,
        (error) => {
            console.warn('GPS temporarily unavailable:', error.code, error.message);

            // Permission denied is a genuine configuration problem.
            // Position unavailable / timeout can be transient.
            if (error.code === 1 && overlay) {
                // A follower on shared GPS keeps following instead of showing
                // the error overlay while a fresh shared fix is available.
                if (gpsSource === 'shared' && normalizeSharedFix(lastSharedFix)) {
                    return;
                }
                overlay.style.display = 'flex';
            }
            // Transient errors: start dead reckoning if possible, else show waiting state.
            // If dead reckoning is already ticking, repeated timeouts must not
            // flash "Waiting for GPS" while the estimate keeps the van moving.
            if (error.code === 2 || error.code === 3) {
                if (deadReckoningTimerId === null && !startDeadReckoning()) {
                    setGpsWaiting(true);
                }
            }
        }
    );
} else {
    initMockTracking();
}

// Shared GPS mode: show the initial shared fix right away (or the shared
// waiting state) before the first position poll returns.
if (!isDemoMode && gpsSource === 'shared') {
    if (lastSharedFix) {
        handleLocationUpdate(lastSharedFix);
    } else {
        setGpsWaiting(true);
    }
}

        // Add event listeners inside try block to access local variables
        const findBtn = document.getElementById('find-me');
        if (findBtn) {
            findBtn.addEventListener('click', () => {
                if (lastCoords) {
                    centerOnVan(map, lastCoords, 15);
                }
                // Enable auto-follow
                isTrackingVan = true;
            });
        }

        const journeyBtn = document.getElementById('show-journey');
        if (journeyBtn) {
            journeyBtn.addEventListener('click', () => {
                // Stop auto-follow first: otherwise the next Find Van location
                // update snaps the map straight back to the van and this button
                // appears to do nothing.
                isTrackingVan = false;
                if (map && data) {
                    // Make sure Leaflet has the current container size before
                    // fitting, then frame the whole journey.
                    map.invalidateSize();
                    fitToJourney(map, data, routePoints, lastCoords);
                }
            });
        }

        const retryBtn = document.getElementById('gps-retry');
        if (retryBtn) {
            retryBtn.addEventListener('click', () => {
                location.reload();
            });
        }

        const demoBtn = document.getElementById('gps-demo');
        if (demoBtn) {
            demoBtn.addEventListener('click', () => {
                document.getElementById('gps-error-overlay').style.display = 'none';
                if (deadReckoningTimerId !== null) {
                    clearInterval(deadReckoningTimerId);
                    deadReckoningTimerId = null;
                }
                setGpsWaiting(false);
                initMockTracking();
            });
        }

        const demoStatusBtn = document.getElementById('gps-demo-status');
        if (demoStatusBtn) {
            demoStatusBtn.addEventListener('click', () => {
                setGpsWaiting(false);
                if (deadReckoningTimerId !== null) {
                    clearInterval(deadReckoningTimerId);
                    deadReckoningTimerId = null;
                }
                initMockTracking();
            });
        }
    } catch (e) {
        console.error('Init failed:', e);
    }
}

// ---------------------------------------------------------------------------
// One-shot guard: ensure the child app is initialized at most once.
// The bootstrap script (src/app_bootstrap.js) calls this for both the
// direct-child flow and the parent→child view switch, so a double invocation
// (e.g. a parent re-clicks "Child View" after already having entered it) must
// be a no-op rather than re-initializing the map / listeners.
// ---------------------------------------------------------------------------
let childAppStarted = false;
let childAppPromise = null;

/**
 * Start the child-facing trip map.  Idempotent — subsequent calls return the
 * same in-flight (or already-resolved) promise instead of re-running init.
 *
 * @returns {Promise<void>}
 */
export function startChildApp(options = {}) {
    if (childAppStarted) return childAppPromise;
    childAppStarted = true;
    childAppPromise = runChildApp(options)
        .then((res) => {
            // No active run: release the one-shot guard so returning to Child
            // View after a run is started re-fetches /api/runs/active.
            if (res === 'no_run') {
                childAppStarted = false;
                childAppPromise = null;
            }
            return res;
        })
        .catch((e) => {
            // Reset the guard so a later retry works after the error clears.
            childAppStarted = false;
            childAppPromise = null;
            throw e;
        });
    return childAppPromise;
}
