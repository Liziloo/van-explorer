# Van Explorer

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
├── styles/
├── tests/
├── index.html
├── .gitignore
├── LICENSE
└── README.md
```

## Non-Goals (V1 Scope Boundary)

- **No Automated Route Planning:** Van Explorer does not generate directions or replace standard turn-by-turn adult navigation systems (e.g., Google Maps or Apple Maps).
- **No Dynamic Web Scraping:** The app does not query external commercial APIs for hotels, restaurants, or live traffic updates.
- **No Unrestricted Browsing:** External links and embedded web browsers are explicitly excluded to maintain a safe environment.

## License

Distributed under the MIT License. See `LICENSE` for more information.
