import { loadTripData } from './data_loader.js';
import { initMap } from './services/map_service.js';

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const data = await loadTripData('data/sample-trip.json');
        const firstStop = data.stops[0];
        initMap('map', firstStop.location);
        console.log('Van Explorer: Map initialized at', firstStop.name);
    } catch (error) {
        console.error('Van Explorer: Initialization failed', error);
    }
});
