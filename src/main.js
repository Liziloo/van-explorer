import { loadTripData } from './data_loader.js';
import { initMap, addMarkers, drawRoute, updateVanMarker } from './services/map_service.js';
import { startTracking } from './services/location_service.js';
import { getRouteMetadata } from './services/route_service.js';
import { formatClockTime, formatKidTime } from './services/time_engine.js';
import { checkDiscoveries } from './services/discovery_service.js';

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

                // Update dashboard with ETA
                const clockStr = formatClockTime(meta.durationSeconds);
                const kidStr = formatKidTime(meta.durationSeconds);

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
