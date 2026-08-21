import { loadTripData } from './data_loader.js';
import { initMap } from './services/map_service.js';

document.addEventListener('DOMContentLoaded', async () => {
  const tripData = await loadTripData('data/sample-trip.json');
  const firstStop = tripData.stops[0];
  const center = [firstStop.location.latitude, firstStop.location.longitude];
  initMap('map', center);
});
