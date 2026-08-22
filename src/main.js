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
        const m = initMap('map', { latitude: 39.2031, longitude: -84.5120 });
        // Build leg distances for transition detection
        const stops = data.stops;
        const legs = data.trip.legs;
        const legDistances = [];
        for (let i = 0; i < legs.length; i++) {
            const leg = legs[i];
            const startStop = stops.find(s => s.id === leg.startStopId);
            const endStop = stops.find(s => s.id === leg.endStopId);
            if (startStop && endStop) {
                const d = haversine(startStop.location.latitude, startStop.location.longitude,
                    endStop.location.latitude, endStop.location.longitude);
                legDistances.push(d);
            } else {
                legDistances.push(0);
            }
        }
        let currentLegIndex = 0;

        // Initial markers for the first leg
        updateMapView(m, data, currentLegIndex, discoveredIds, routePoints);

        // Get route metadata from Google if not mocking
        if (CONFIG.USE_MOCK_ROUTING) {
            routeMetadata = await getRouteMetadata(
                { latitude: 39.2031, longitude: -84.5120 },
                { latitude: 40.1583, longitude: -83.1136 }
            );
        } else {
            const startStop = data.stops.find(s => s.id === data.trip.start);
            const destStop = data.stops.find(s => s.id === data.trip.destination);
            if (startStop && destStop) {
                routeMetadata = await getRouteMetadata(
                    startStop.location,
                    destStop.location
                );
            } else {
                console.warn('Cannot find start/destination stops');
            }
        }

        // Draw route once, never again in the tracking loop
        if (routeMetadata && routeMetadata.polyline) {
            routePoints = drawRoute(m, routeMetadata);
        } else {
            // fallback to stops-based route drawing
            const stopCoords = data.stops.map(s => L.latLng(s.location.latitude, s.location.longitude));
            drawRoute(m, { stops: data.stops });
            routePoints = stopCoords;
        }

        // Precompute cumulative distances along route points for ribbon progress
        let cumulativeDistances = [];
        if (routePoints && routePoints.length > 0) {
            let cumDist = 0;
            cumulativeDistances.push(0);
            for (let i = 1; i < routePoints.length; i++) {
                const prev = routePoints[i - 1];
                const curr = routePoints[i];
                const lat1 = prev.lat || prev.latitude;
                const lng1 = prev.lng || prev.longitude;
                const lat2 = curr.lat || curr.latitude;
                const lng2 = curr.lng || curr.longitude;
                cumDist += haversine(lat1, lng1, lat2, lng2);
                cumulativeDistances.push(cumDist);
            }
        }
        const totalTripDistance = cumulativeDistances.length > 0 ? cumulativeDistances[cumulativeDistances.length - 1] : 0;

        map = m;

        // Determine next stop name
        const nextStop = data.stops[1] ? data.stops[1].name : 'Destination';

        const dashboardEl = document.getElementById('dashboard');
        const vanIcon = document.getElementById('van-icon');

        let firstLocation = true;
        const totalPoints = routePoints ? routePoints.length : 0;
        const stopTracking = startTracking(
            routePoints,
            (loc) => {
                const { index, totalPoints } = loc;
                if (firstLocation) {
                    map.setView([loc.latitude, loc.longitude], 15);
                    firstLocation = false;
                }
                updateVanMarker(map, loc);
                lastCoords = loc;

                // Compute remaining time using distance and mock speed
                const endStop = data.stops[data.stops.length - 1];
                const endLat = endStop.location.latitude;
                const endLng = endStop.location.longitude;
                const distanceMeters = haversine(loc.latitude, loc.longitude, endLat, endLng);
                const distanceMiles = (distanceMeters * 0.000621371).toFixed(1);
                const mockSpeedMPH = 60;
                const secondsRemaining = (distanceMiles / mockSpeedMPH) * 3600;
                const clockStr = formatClockTime(secondsRemaining);
                const kidStr = formatKidTime(secondsRemaining, data.timeReferences);

                // Compute progress along route using cumulative distances
                const progressFraction = totalTripDistance > 0 && index < cumulativeDistances.length
                    ? cumulativeDistances[index] / totalTripDistance
                    : 0;
                const progressPercent = Math.min(progressFraction * 100, 100);

                // Update ribbon van icon position (moving forward)
                if (vanIcon) {
                    vanIcon.style.left = progressPercent + '%';
                }

                // Determine current leg index based on distance travelled
                let cumDist = 0;
                let newLegIdx = 0;
                for (let i = 0; i < legDistances.length; i++) {
                    cumDist += legDistances[i];
                    if (distanceFromStart < cumDist) {
                        newLegIdx = i;
                        break;
                    }
                }
                if (distanceFromStart >= totalDistanceMeters) {
                    newLegIdx = legDistances.length - 1;
                }
                if (newLegIdx !== currentLegIndex) {
                    currentLegIndex = newLegIdx;
                    updateMapView(map, data, currentLegIndex, discoveredIds, routePoints);
                }

                if (dashboardEl) {
                    try {
                        const progress = totalPoints > 0 ? index / totalPoints : 0;
                        const ctx = getGeographicContext(loc.latitude, loc.longitude, progress);
                        console.log('Progress:', progress.toFixed(2), 'Town:', ctx.town);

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
                    } catch (dashboardError) {
                        console.error('Dashboard update error:', dashboardError);
                    }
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
