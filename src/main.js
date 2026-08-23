import { loadTripData } from './data_loader.js';
import { CONFIG } from './config.js';
import { initMap, clearMarkers, drawLegMarkers, drawRoute, updateVanMarker, markAsDiscovered, updateMapView } from './services/map_service.js';
import { startTracking } from './services/location_service.js';
import { getRouteMetadata } from './services/route_service.js';
import { formatClockTime, formatKidTime } from './services/time_engine.js';
import { checkDiscoveries } from './services/discovery_service.js';
import { showLocationCard } from './ui/location_card.js';
import { getGeographicContext } from './services/geographic_service.js';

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

const discoveredIds = new Set();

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
        const totalTripDistance = haversine(
            tripStartStop.location.latitude,
            tripStartStop.location.longitude,
            tripEndStop.location.latitude,
            tripEndStop.location.longitude
        );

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

                const remainingDistanceMeters = haversine(
                    loc.latitude,
                    loc.longitude,
                    tripEndStop.location.latitude,
                    tripEndStop.location.longitude
                );
                const distanceMiles = (remainingDistanceMeters * 0.000621371).toFixed(1);
                const mockSpeedMPH = 60;
                const secondsRemaining = (distanceMiles / mockSpeedMPH) * 3600;
                const clockStr = formatClockTime(secondsRemaining);
                const kidStr = formatKidTime(secondsRemaining, data.timeReferences);

                const ctx = getGeographicContext(loc.latitude, loc.longitude, progress);
                console.log("Progress:", progress.toFixed(3), "Town:", ctx.town);

                if (dashboardEl) {
                    dashboardEl.innerHTML = `
                        <div class="dashboard-section where-we-are">
                            <h2>Where we are</h2>
                            <h2 class="town-name">${ctx.town}</h2>
                            <p class="location-context">${ctx.county} County, ${ctx.state}</p>
                        </div>
                        <div class="dashboard-section how-far">
                            <h2>How far</h2>
                            <p class="miles-remaining">${distanceMiles} miles to go</p>
                        </div>
                        <div class="dashboard-section how-long">
                            <h2>How long</h2>
                            <p class="clock-time">⏱ ${clockStr}</p>
                            <p class="kid-time">${kidStr}</p>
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
