import { loadTripData } from './data_loader.js';
import { initMap, addMarkers, drawRoute } from './services/map_service.js';

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const data = await loadTripData('data/sample-trip.json');
        const map = initMap('map', data.stops[0].location);
        addMarkers(map, data);
        drawRoute(map, data);
        console.log('Van Explorer: Phase 3 Complete');
    } catch (e) {
        console.error('Init failed:', e);
    }
});
