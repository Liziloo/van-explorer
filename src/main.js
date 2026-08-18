import { Location } from './model/Location.js';

document.addEventListener('DOMContentLoaded', () => {
  const dataLoader = new DataLoader('data/sample_trip.json');
  const tripData = dataLoader.loadData();

  // Initialize the map on the "map" div with a given center and zoom
  const map = L.map('map').setView([51.505, -0.09], 13);

  // Add OpenStreetMap tiles to the map
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors'
  }).addTo(map);

  console.log(tripData);
});
