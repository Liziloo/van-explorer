import { loadTripData } from './data_loader.js';
import { CONFIG } from './config.js';
import { initMap, clearMarkers, drawLegMarkers, drawRoute, updateVanMarker, markAsDiscovered, updateMapView } from './services/map_service.js';
import { startTracking } from './services/location_service.js';
import { getRouteMetadata } from './services/route_service.js';
import { formatClockTime, formatKidTime } from './services/time_engine.js';
import { checkDiscoveries } from './services/discovery_service.js';
import { showLocationCard } from './ui/location_card.js';
import { getGeographicContext } from './services/geographic_service.js';

const discoveredIds = new Set();
let milestonesRendered = false;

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

function getLegPoints(routePoints, leg, data) {
    // After per‑leg fetching, each leg object has its own .points array
    return (leg && leg.points) ? leg.points : null;
}

function showDiscoveryToast(name) {
    const toast = document.createElement('div');
    toast.className = 'discovery-toast';
    toast.textContent = `✨ NEW DISCOVERY: ${name} ✨`;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

function renderRibbonMilestones(data, legFractions) {
    const track = document.querySelector('.ribbon-track');
    if (!track) return;

    // Remove existing milestones
    track.querySelectorAll('.milestone').forEach(m => m.remove());

    const stops = data.stops;
    const legs = data.trip.legs;

    // 1. Place the start stop at left=0%
    const startStopId = data.trip.start;
    const startStop = stops.find(s => s.id === startStopId);
    if (startStop) {
        const ms = document.createElement('div');
        ms.className = 'milestone milestone-start';
        ms.style.left = '0%';
        ms.textContent = startStop.name;
        track.appendChild(ms);
    }

    let lastPlacedPct = 0;
    const minGap = 12; // minimum gap as percentage

    // 2. Place each leg's end stop at the fraction corresponding to that leg
    for (let i = 0; i < legs.length; i++) {
        const leg = legs[i];
        const endStopId = leg.endStopId;
        const endStop = stops.find(s => s.id === endStopId);
        if (!endStop) continue;

        let pct = Math.min(100, Math.max(0, legFractions[i] * 100));

        // Apply collision avoidance
        if (pct < lastPlacedPct + minGap) {
            pct = lastPlacedPct + minGap;
        }
        // Ensure not exceeding 100
        if (pct > 100) pct = 100;

        const milestone = document.createElement('div');
        milestone.className = 'milestone';
        milestone.style.left = pct + '%';
        milestone.textContent = endStop.name;

        if (pct === 0) {
            milestone.classList.add('milestone-start');
        } else if (pct === 100) {
            milestone.classList.add('milestone-end');
        } else {
            milestone.style.transform = 'translateX(-50%)';
        }

        track.appendChild(milestone);

        lastPlacedPct = pct;
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    let map;
    let lastCoords = null;
    let routeMetadata = null;
    let routePoints = null;

    try {
        const data = await loadTripData('data/real-trip.json');

        const stops = data.stops;
        const legs = data.trip.legs;
        const tripStartStop = data.stops.find(s => s.id === data.trip.start) || data.stops[0];
        const tripEndStop = data.stops.find(s => s.id === data.trip.destination) || data.stops[data.stops.length - 1];
        const totalTripDistance = legs.reduce((sum, leg) => {
            const start = stops.find(s => s.id === leg.startStopId);
            const end = stops.find(s => s.id === leg.endStopId);
            if (start && end) {
                return sum + haversine(
                    start.location.latitude, start.location.longitude,
                    end.location.latitude, end.location.longitude
                );
            }
            return sum;
        }, 0);


        const m = initMap('map', { latitude: 39.2031, longitude: -84.5120 });
        // Compute thresholds as fractions of total trip straight‑line distance
        const legFractions = [];
        let cumulativeLegDistance = 0;
        for (let i = 0; i < legs.length; i++) {
            const leg = legs[i];
            const start = stops.find(s => s.id === leg.startStopId);
            const end = stops.find(s => s.id === leg.endStopId);
            if (start && end) {
                const d = haversine(
                    start.location.latitude, start.location.longitude,
                    end.location.latitude, end.location.longitude
                );
                cumulativeLegDistance += d;
                legFractions.push(cumulativeLegDistance / totalTripDistance);
            } else {
                legFractions.push(1);
            }
        }

        if (!milestonesRendered) {
            renderRibbonMilestones(data, legFractions);
            milestonesRendered = true;
        }

        let currentLegIndex = 0;

        // Initial markers for the first leg
        updateMapView(m, data, currentLegIndex, discoveredIds);

        // Fetch route for each leg individually and store points
        routePoints = [];
        for (let i = 0; i < data.trip.legs.length; i++) {
            const leg = data.trip.legs[i];
            const startStop = data.stops.find(s => s.id === leg.startStopId);
            const endStop = data.stops.find(s => s.id === leg.endStopId);
            if (!startStop || !endStop) {
                console.warn(`Cannot find stops for leg ${i}`);
                continue;
            }

            let legMeta;
            if (CONFIG.USE_MOCK_ROUTING) {
                legMeta = await getRouteMetadata(
                    startStop.location,
                    endStop.location
                );
            } else {
                legMeta = await getRouteMetadata(
                    startStop.location,
                    endStop.location
                );
            }

            let legPoints = [];
            if (legMeta && legMeta.polyline) {
                const tempP = L.Polyline.fromEncoded(legMeta.polyline);
                legPoints = tempP.getLatLngs();
            } else {
                // fallback: straight line between stops
                legPoints = [
                    L.latLng(startStop.location.latitude, startStop.location.longitude),
                    L.latLng(endStop.location.latitude, endStop.location.longitude)
                ];
            }
            leg.points = legPoints;
            routePoints = routePoints.concat(legPoints);
        }

        console.log("Main: total routePoints count:", routePoints ? routePoints.length : 0);
        // updateMapView with first leg's points
        const firstLeg = data.trip.legs[currentLegIndex];
        const firstLegPoints = firstLeg ? firstLeg.points : null;
        updateMapView(m, data, currentLegIndex, discoveredIds, routePoints, firstLegPoints);

        map = m;

        // Determine next stop name
        const nextStop = data.stops[1] ? data.stops[1].name : 'Destination';

        const dashboardEl = document.getElementById('dashboard');
        const vanIcon = document.getElementById('van-icon');

        const totalPoints = routePoints ? routePoints.length : 0;
        const stopTracking = startTracking(
            routePoints,
            (loc) => {
                try {
                const { index, totalPoints } = loc;
                updateVanMarker(map, loc);
                lastCoords = loc;

                const startLat = tripStartStop.location.latitude;
                const startLng = tripStartStop.location.longitude;

                const distanceFromStart = haversine(startLat, startLng, loc.latitude, loc.longitude);
                const progress = totalTripDistance > 0 ? Math.min(distanceFromStart / totalTripDistance, 1) : 0;
                const progressPercent = progress * 100;

                // Update ribbon van icon position
                if (vanIcon) {
                    vanIcon.style.left = progressPercent + '%';
                }

                // Determine current leg using progress fraction
                let newLegIdx = legs.length - 1;
                for (let i = 0; i < legFractions.length; i++) {
                    if (progress < legFractions[i]) {
                        newLegIdx = i;
                        break;
                    }
                }

                if (newLegIdx !== currentLegIndex) {
                    currentLegIndex = newLegIdx;
                    const legNew = data.trip.legs[currentLegIndex];
                    const legPointsNew = legNew ? legNew.points : null;
                    console.log("Main: routePoints sample:", routePoints[0]);
                    console.log("Main: routePoints count:", routePoints ? routePoints.length : 0);
                    console.log("Main: Passing routePoints to updateMapView (leg change)", routePoints ? routePoints.length : 0);
                    updateMapView(map, data, currentLegIndex, discoveredIds, routePoints, legPointsNew);
                }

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

                const ctx = getGeographicContext(loc.latitude, loc.longitude, progress);
                console.log("Progress:", progress.toFixed(3), "Town:", ctx.town);

                const isArrivalMode = remainingDistanceMeters < 5000;
                if (dashboardEl) {
                    if (isArrivalMode) {
                        dashboardEl.classList.add('arrival-mode');
                    } else {
                        dashboardEl.classList.remove('arrival-mode');
                    }
                    dashboardEl.innerHTML = `
                        <div class="dashboard-section where-we-are" style="grid-column: 1 / span 2;">
                            <h2>Where we are: ${ctx.town}, ${ctx.county} County, ${ctx.state}</h2>
                        </div>
                        <div class="dashboard-section next-stop">
                            <h2>Next Stop: ${targetStopName} — ${distanceMiles}${distanceMiles === 'Just a tiny bit more!' ? '' : ' miles'} to go</h2>
                        </div>
                        <div class="dashboard-section how-long">
                            <h2>How long? ⏱ ${clockStr} — ${kidStr}</h2>
                        </div>
                    `;
                } else {
                    console.error("Dashboard element NOT FOUND in DOM");
                }

                // Check discoveries
                if (data.pois) {
                    checkDiscoveries(loc, data.pois, discoveredIds, (poi) => {
                        showDiscoveryToast(poi.name);
                        markAsDiscovered(poi.id);
                    });
                }
                } catch (updateError) {
                    console.error('Location update error:', updateError);
                }
            }, { speedMultiplier: 20 }
        );

        console.log('Van Explorer: Phase 4 & 5 (Mock) started');
    } catch (e) {
        console.error('Init failed:', e);
    }

    const btn = document.createElement('button');
    btn.id = 'find-me';
    btn.textContent = 'Find Van';
    btn.style.position = 'fixed';
    btn.style.top = '10px';
    btn.style.right = '10px';
    btn.style.zIndex = '1000';
    document.body.appendChild(btn);

    btn.addEventListener('click', () => {
        if (lastCoords) {
            map.setView([lastCoords.latitude, lastCoords.longitude], 15);
        } else {
            alert('No van coordinates yet');
        }
    });
});
