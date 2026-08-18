import { Location } from './model/Location.js';
import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

document.addEventListener('DOMContentLoaded', () => {
  const dataLoader = new DataLoader('data/sample_trip.json');
  const tripData = dataLoader.loadData();

  // Initialize the map on the "map" div with a given center and zoom
  const map = L.map('map').setView([51.505, -0.09], 13);

  // Add MapTiler base map layer
  L.tileLayer(`https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=${process.env.MAP_TILER_API_KEY}`, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap contributors</a>'
  }).addTo(map);

  console.log(tripData);
});
