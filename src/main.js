import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

import { Location } from './model/Location.js';
import { DataLoader } from './data/DataLoader.js'; // Assuming DataLoader is in data/DataLoader.js

document.addEventListener('DOMContentLoaded', () => {
  const dataLoader = new DataLoader('data/sample_trip.json');
  const tripData = dataLoader.loadData();
  console.log('Trip Data:', tripData); // Add this line to log trip data

  // Initialize the map on the "map" div with a given center and zoom
  const map = L.map('map').setView([51.505, -0.09], 13);
  console.log('Map Initialized:', map); // Modify this line to log the map object

  // Add MapTiler base map layer
  L.tileLayer(`https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=${process.env.MAP_TILER_API_KEY}`, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap contributors</a>'
  }).addTo(map);

  console.log('Tile Layer URL:', `https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=${process.env.MAP_TILER_API_KEY}`);

  console.log(tripData);
});
