// map_picker.js — Leaflet coordinate picker modal (parent side)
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
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);

  const marker = L.marker(center, { draggable: true }).addTo(map);
  const position = { lat: center[0], lng: center[1] };

  function updateReadout() {
    readout.textContent = `lat: ${fmt(position.lat)}   lng: ${fmt(position.lng)}`;
  }
  updateReadout();

  function close() {
    map.remove();
    overlay.remove();
  }

  useBtn.addEventListener("click", () => {
    const picked = { lat: position.lat, lng: position.lng };
    close();
    if (typeof onPick === "function") onPick(picked);
  });
  cancelBtn.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  marker.on("drag", () => {
    const p = marker.getLatLng();
    position.lat = p.lat;
    position.lng = p.lng;
    updateReadout();
  });
  map.on("click", (e) => {
    marker.setLatLng(e.latlng);
    position.lat = e.latlng.lat;
    position.lng = e.latlng.lng;
    updateReadout();
  });

  return { close };
}