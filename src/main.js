import { loadTripData } from './data_loader.js';
import { initMap, addMarkers, drawRoute, updateVanMarker } from './services/map_service.js';
import { startTracking } from './services/location_service.js';
import { getRouteMetadata } from './services/route_service.js';
import { formatClockTime, formatKidTime } from './services/time_engine.js';
import { checkDiscoveries } from './services/discovery_service.js';
import { showLocationCard } from './ui/location_card.js';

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

    try {
        const data = await loadTripData('data/sample-trip.json');
        const m = initMap('map', data.stops[0].location);
        addMarkers(m, data);
        drawRoute(m, data);
        map = m;

        // Use getRouteMetadata to obtain a "Time Remaining" estimate
        const meta = getRouteMetadata(
            data.stops[0].location,
            data.stops[1].location
        );
        console.log('Mock ETA:', meta.durationSeconds);

        // Determine next stop name
        const nextStop = data.stops[1] ? data.stops[1].name : 'Destination';

        const dashboardEl = document.getElementById('dashboard');

        let firstLocation = true;
        const stopTracking = startTracking(
            data,
            (loc) => {
                console.log('Mock GPS Update:', loc);
                if (firstLocation) {
                    map.setView([loc.latitude, loc.longitude], 15);
                    firstLocation = false;
                }
                updateVanMarker(map, loc);
                lastCoords = loc;

                // Compute dynamic ETA based on distance to final stop
                const endStop = data.stops[data.stops.length - 1];
                const endLat = endStop.location.latitude;
                const endLng = endStop.location.longitude;

                // Haversine distance in meters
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

                const distanceMeters = haversine(loc.latitude, loc.longitude, endLat, endLng);
                const speedMetersPerSec = 20; // mock speed ~72 km/h
                const secondsRemaining = Math.max(0, distanceMeters / speedMetersPerSec);

                const clockStr = formatClockTime(secondsRemaining);
                const kidStr = formatKidTime(secondsRemaining);

                if (dashboardEl) {
                    dashboardEl.innerHTML = `
                        <h2>${nextStop}</h2>
                        <p class="clock-time">⏱ ${clockStr}</p>
                        <p class="kid-time">${kidStr}</p>
                    `;
                }

                // Check discoveries
                if (data.pois) {
                    checkDiscoveries(loc, data.pois, discoveredIds, (poi) => {
                        showDiscoveryToast(poi.name);
                    });
                }
            }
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
