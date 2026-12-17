// map_picker.js — Leaflet coordinate picker modal (parent side)
import { apiGet } from "../services/api_client.js";
import { getTileConfig } from "../services/map_config.js";
import { attachAddressSearch } from "./address_search.js";

const DEFAULT_CENTER = [39.2031, -84.5120];

function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function fmt(v) {
  return isFiniteNumber(v) ? v.toFixed(6) : "--";
}

export function openCoordinatePicker({ lat, lng, onPick }) {
  const start =
    isFiniteNumber(lat) && isFiniteNumber(lng) ? [lat, lng] : DEFAULT_CENTER;

  const overlay = document.createElement("div");
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55)";
  const box = document.createElement("div");
  box.style.cssText =
    "background:#fff;border-radius:8px;padding:16px;width:min(520px,92vw);box-shadow:0 8px 32px rgba(0,0,0,.35)";
  const title = document.createElement("h3");
  title.textContent = "Pick Coordinates";
  title.style.margin = "0 0 10px";
  box.appendChild(title);

  // Compact address search above the map (explicit Search/Enter only).
  const searchBar = document.createElement("div");
  searchBar.className = "pe-map-search";
  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.placeholder = "Search address or place…";
  const searchBtn = document.createElement("button");
  searchBtn.type = "button";
  searchBtn.textContent = "Search";
  searchBar.append(searchInput, searchBtn);
  box.appendChild(searchBar);

  const resultsEl = document.createElement("div");
  resultsEl.className = "pe-map-results";
  box.appendChild(resultsEl);

  const mapEl = document.createElement("div");
  mapEl.style.cssText = "width:100%;height:340px;border-radius:6px";
  box.appendChild(mapEl);

  const readout = document.createElement("p");
  readout.style.cssText = "margin:10px 0;font-family:monospace";
  box.appendChild(readout);

  const buttons = document.createElement("div");
  buttons.style.cssText = "display:flex;gap:8px;justify-content:flex-end";
  const useBtn = document.createElement("button");
  useBtn.textContent = "Use Coordinates";
  const cancelBtn = document.createElement("button");
  cancelBtn.textContent = "Cancel";
  buttons.append(useBtn, cancelBtn);
  box.appendChild(buttons);
  overlay.appendChild(box);
  document.body.appendChild(overlay);

  const center = isFiniteNumber(start[0]) ? start : DEFAULT_CENTER;
  const map = L.map(mapEl, { center: center, zoom: 13 });
  const tile = getTileConfig();
  L.tileLayer(tile.url, {
    maxZoom: 19,
    attribution: tile.attribution,
  }).addTo(map);

  const marker = L.marker(center, { draggable: true }).addTo(map);
  const position = { lat: center[0], lng: center[1] };
  // { city, county, state } of the clicked search result, if any; cleared
  // when the marker is dragged/clicked away from that result.
  let selectedPlace = null;

  function updateReadout() {
    readout.textContent = `lat: ${fmt(position.lat)}   lng: ${fmt(position.lng)}`;
  }
  updateReadout();

  const suggestions = attachAddressSearch({
    input: searchInput,
    resultsEl,
    onPick: (result) => {
      selectedPlace = { city: result.city || "", county: result.county || "", state: result.state || "" };
      position.lat = result.lat;
      position.lng = result.lng;
      marker.setLatLng([result.lat, result.lng]);
      map.setView([result.lat, result.lng], 14);
      updateReadout();
    },
  });

  async function runSearch() {
    const q = searchInput.value.trim();
    suggestions.clear();
    if (!q) return;
    let results = [];
    try {
      const data = await apiGet('/api/geocode?q=' + encodeURIComponent(q));
      results = (data && Array.isArray(data.results) ? data.results : []).slice(0, 5);
    } catch {
      results = [];
    }
    for (const result of results) {
      if (!isFiniteNumber(result.lat) || !isFiniteNumber(result.lng)) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = result.display_name || `${result.lat}, ${result.lng}`;
      btn.addEventListener("click", () => {
        selectedPlace = {
          city: result.city || "",
          county: result.county || "",
          state: result.state || "",
        };
        position.lat = result.lat;
        position.lng = result.lng;
        marker.setLatLng([result.lat, result.lng]);
        map.setView([result.lat, result.lng], 14);
        updateReadout();
      });
      resultsEl.appendChild(btn);
    }
  }

  searchBtn.addEventListener("click", runSearch);
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      runSearch();
    }
  });

  function close() {
    suggestions.clear();
    map.remove();
    overlay.remove();
  }

  useBtn.addEventListener("click", () => {
    const picked = selectedPlace
      ? { lat: position.lat, lng: position.lng, city: selectedPlace.city, county: selectedPlace.county, state: selectedPlace.state }
      : { lat: position.lat, lng: position.lng };
    close();
    if (typeof onPick === "function") onPick(picked);
  });
  cancelBtn.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  marker.on("drag", () => {
    selectedPlace = null;
    const p = marker.getLatLng();
    position.lat = p.lat;
    position.lng = p.lng;
    updateReadout();
  });
  map.on("click", (e) => {
    selectedPlace = null;
    marker.setLatLng(e.latlng);
    position.lat = e.latlng.lat;
    position.lng = e.latlng.lng;
    updateReadout();
  });

  return { close };
}