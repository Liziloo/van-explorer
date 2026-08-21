import { loadTripData } from './data_loader.js';
import { initMap, addMarkers, drawRoute } from './services/map_service.js';

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const data = await loadTripData('data/sample-trip.json');
        const firstStop = data.stops[0];
        const map = initMap('map', firstStop.location);
        // store map reference globally for addMarkers/drawRoute
        window.__map = map;
        addMarkers(data);
        drawRoute(data);
        console.log('Van Explorer: Map initialized at', firstStop.name);
    } catch (error) {
        console.error('Van Explorer: Initialization failed', error);
    }
});
