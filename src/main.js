// Minimal entry point for Van Explorer
import { DataLoader } from './data_loader.js';
import L from 'leaflet';

const dataLoader = new DataLoader('data/sample_trip.json');
const tripData = dataLoader.loadData();

// Initialize the map on the "mapid" div with a given center and zoom
const map = L.map('mapid').setView([51.505, -0.09], 13);

// Add OpenStreetMap tiles to the map
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors'
}).addTo(map);

console.log(tripData);
