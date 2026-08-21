import { loadTripData } from './data_loader.js';
import { initMap, addMarkers, drawRoute, updateVanMarker } from './services/map_service.js';
import { startTracking } from './services/location_service.js';

document.addEventListener('DOMContentLoaded', async () => {
    let map;
    let lastCoords = null;

    try {
        map = await loadTripData('data/sample-trip.json').then(data => {
            const m = initMap('map', data.stops[0].location);
            addMarkers(m, data);
            drawRoute(m, data);
            return m;
        });

        let firstLocation = true;
        startTracking(
            (loc) => {
                console.log('GPS Update:', loc);
                if (firstLocation) {
                    map.setView([loc.latitude, loc.longitude], 15);
                    firstLocation = false;
                }
                updateVanMarker(map, loc);
                lastCoords = loc;
            },
            (err) => {
                alert('GPS Error: ' + err.message);
                console.error('Location tracking error:', err);
            }
        );

        console.log('Van Explorer: Phase 4 Started');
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
