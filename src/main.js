import { loadTripData } from './data_loader.js';
import { CONFIG } from './config.js';
import { initMap, addMarkers, drawRoute, updateVanMarker } from './services/map_service.js';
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
        addMarkers(m, data);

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

        map = m;

        // Determine next stop name
        const nextStop = data.stops[1] ? data.stops[1].name : 'Destination';

        const dashboardEl = document.getElementById('dashboard');

        let firstLocation = true;
        let lastTown = '';
        const stopTracking = startTracking(
            routePoints,
            (loc) => {
                const { index, totalPoints } = loc;
                console.log('Mock GPS Update:', loc);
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
                console.log("Dashboard Update:", { miles: distanceMiles, time: secondsRemaining });

                const clockStr = formatClockTime(secondsRemaining);
                const kidStr = formatKidTime(secondsRemaining, data.timeReferences);

                if (dashboardEl) {
                    try {
                        const progress = totalPoints > 0 ? index / totalPoints : 0;
                        const ctx = getGeographicContext(loc.latitude, loc.longitude, progress);
                        console.log('Progress:', progress.toFixed(2), 'Town:', ctx.town);

                        // Only update DOM if town changed to avoid flickering
                        if (ctx.town !== lastTown) {
                            lastTown = ctx.town;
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
                        }
                    } catch (dashboardError) {
                        console.error('Dashboard update error:', dashboardError);
                    }
                }

                // Check discoveries
                if (data.pois) {
                    checkDiscoveries(loc, data.pois, discoveredIds, (poi) => {
                        showDiscoveryToast(poi.name);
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
