import { loadTripData } from './data_loader.js';
import { initMap, addMarkers, drawRoute, updateVanMarker } from './services/map_service.js';
import { startTracking } from './services/location_service.js';

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const data = await loadTripData('data/sample-trip.json');
        const map = initMap('map', data.stops[0].location);
        addMarkers(map, data);
        drawRoute(map, data);

        let firstLocation = true;
        startTracking(
            (loc) => {
                console.log('GPS Update:', loc);
                if (firstLocation) {
                    map.setView([loc.latitude, loc.longitude], 15);
                    firstLocation = false;
                }
                updateVanMarker(map, loc);
            },
            (err) => console.error('Location tracking error:', err)
        );

        console.log('Van Explorer: Phase 4 Started');
    } catch (e) {
        console.error('Init failed:', e);
    }
});
