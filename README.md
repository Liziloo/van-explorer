# Van Explorer

**_Note: This branch is migrating to V2; see docs/v2-spec.md for the active architecture_**

Van Explorer is a child-facing trip exploration interface designed for family road trips. Built using HTML, CSS, vanilla JavaScript, and Leaflet, it transforms long car rides into interactive journeys. By rendering the full route, tracking real-time vehicle progress, and offering interactive points of interest (POIs), Van Explorer gives children geographic context, age-appropriate insights, and familiar time comparisons to answer "Are we there yet?" before it gets asked.

Adults plan the trip using their preferred planning tools and load the route data into Van Explorer. The application then presents a safe, curiosity-driven dashboard for young passengers.

## Key Features

- **Interactive Trip Map:** Powered by Leaflet, displaying the entire trip route, completed segments, current location via browser GPS, major destinations, and discovery markers.
- **Persistent Progress Display:** Shows distance traveled, time remaining, upcoming stop info, current city/county/state, and child-friendly time metrics (e.g., _57 minutes ≈ 2 Bluey episodes_).
- **Child-Friendly Time Metrics:** Configurable conversion dictionary that translates raw duration into familiar units (e.g., movies, show episodes).
- **Layered Points of Interest:** Differentiated markers for major planned stops, optional visits, roadside curiosities, historic sites, and family milestones.
- **Rich Location Cards:** Modal displays presenting age-appropriate descriptions, trivia, photos, and parent-configured choice selections (e.g., picking between pre-approved dinner options).
- **Gamified Discoveries:** Passive progress tracking and exploration rewards for unlocking POIs and reaching trip milestones.
- **Child-Safe Boundary:** Read-only exploration interface preventing accidental alteration of route data, settings, or external web browsing.
- **Route-Based Dead Reckoning:** During temporary GPS outages, the app continues moving the van marker along the road geometry using an estimated speed derived from recent GPS fixes.
- **GPS Tolerance:** Configurable `timeout` and `maximumAge` values allow the app to work reliably on devices with lower‑accuracy location sources (iPads, laptops using Wi‑Fi positioning).

## Tech Stack

- **HTML5:** Semantic layout and overlay markup.
- **CSS3:** Custom styles, responsive overlays, card components, and map UI custom properties.
- **JavaScript (ES6+ Vanilla):** Application logic, geolocation integration, data parsing, and state management without external framework dependencies.
- **Leaflet.js:** Lightweight interactive mapping engine.

## Data Architecture

Van Explorer uses static JSON data files provided by parents to populate the route, points of interest, and time comparison metrics.

### Child-Friendly Time Metrics (`data/time-metrics.json`)

JSON

```
{
  "metrics": [
    {
      "label": "Bluey episodes",
      "durationInMinutes": 8
    },
    {
      "label": "Disney Cars movies",
      "durationInMinutes": 117
    },
    {
      "label": "soccer games",
      "durationInMinutes": 60
    }
  ]
}
```

## Getting Started

### Prerequisites

A modern web browser (Chrome, Firefox, Safari, Edge) with Geolocation permissions enabled.

### Local Installation

1. Clone the repository:

```bash
git clone https://github.com/your-username/van-explorer.git
```

2. Navigate into the project directory:

```bash
cd van-explorer
```

3. Open `index.html` directly in your browser, or serve it locally using any static file server:

```bash
# Example using Python 3
python3 -m http.server 8000
```

4. Access the application in your browser at `http://localhost:8000`.

## Project Structure

```plaintext
van-explorer/
├── data/
├── src/
│   ├── model/
│   ├── data/
│   └── services/
│       ├── location_service.js   # Mock & real GPS tracking, dead‑reckoning support
│       ├── map_service.js        # Leaflet map, markers, route drawing
│       ├── geographic_service.js # Nearest‑stop geographic context
│       ├── route_service.js      # Google Routes API integration
│       ├── time_engine.js        # Time formatting & child‑friendly metrics
│       └── discovery_service.js  # POI proximity detection
├── styles/
├── tests/
├── index.html
├── .gitignore
├── LICENSE
└── README.md
```

## Architecture Overview

### Location Tracking

The app supports two location modes:

- **Mock/Demo Mode** (`startTracking`): Simulates movement along the route using interpolated points. Sends location objects with `index` and `totalPoints` for progress calculation.
- **Real GPS Mode** (`startRealTracking`): Uses the browser's Geolocation API with `enableHighAccuracy: true`, `timeout: 10000`, and `maximumAge: 30000`. Sends `latitude`, `longitude`, `accuracy`, and `timestamp`.

### Progress Calculation

- **Mock mode**: Progress is derived directly from the `index` / `totalPoints` ratio.
- **Real GPS mode**: Progress is determined by finding the closest point in the pre‑fetched route geometry (`routePoints`) using a Haversine distance scan. The resulting index is used to compute overall trip progress and determine the current leg.

### Dead Reckoning

When a transient GPS error (code 2 or 3) occurs and a speed estimate is available, the app starts a 2‑second interval that:

1. Calculates elapsed time since the last valid GPS fix.
2. Multiplies elapsed time by the estimated speed (rolling exponential moving average) to get a distance.
3. Advances the van's position along the route geometry by that distance.
4. Generates a synthetic location object with a `routeIndex` property, which is fed through the same `handleLocationUpdate` path as real GPS fixes.

Dead reckoning stops automatically when a new valid GPS fix arrives.

### Geographic Context

`getGeographicContext()` uses the van's actual GPS coordinates (or dead‑reckoned position) to find the nearest stop in the trip data using a simple squared‑distance comparison. This ensures the dashboard displays the correct town/county/state regardless of which leg the van is on.

## Non-Goals (V1 Scope Boundary)

- **No Automated Route Planning:** Van Explorer does not generate directions or replace standard turn-by-turn adult navigation systems (e.g., Google Maps or Apple Maps).
- **No Dynamic Web Scraping:** The app does not query external commercial APIs for hotels, restaurants, or live traffic updates.
- **No Unrestricted Browsing:** External links and embedded web browsers are explicitly excluded to maintain a safe environment.

## License

Distributed under the MIT License. See `LICENSE` for more information.
