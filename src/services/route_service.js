import { CONFIG } from '../../config.js';

export async function getRouteMetadata(origin, destination) {
  if (CONFIG.USE_MOCK_ROUTING) {
    return {
      distanceKm: 15.5,
      durationSeconds: 2700,
      polyline: null,
    };
  }

  const url = 'https://routes.googleapis.com/directions/v2:computeRoutes';

  const body = {
    origin: {
      location: {
        latLng: {
          latitude: origin.latitude,
          longitude: origin.longitude,
        },
      },
    },
    destination: {
      location: {
        latLng: {
          latitude: destination.latitude,
          longitude: destination.longitude,
        },
      },
    },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
  };

  const headers = {
    'Content-Type': 'application/json',
    'X-Goog-Api-Key': CONFIG.GOOGLE_MAPS_API_KEY,
    'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline',
  };

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`Google Routes API error: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();

  const route = data.routes && data.routes[0];
  if (!route) {
    throw new Error('No route returned by Google Routes API');
  }

  console.log('Route successfully fetched from Google');

  return {
    distanceKm: route.distanceMeters / 1000,
    durationSeconds: parseDuration(route.duration),
    polyline: route.polyline ? route.polyline.encodedPolyline : null,
  };
}

function parseDuration(duration) {
  const match = duration.match(/^(\d+)s$/);
  if (!match) {
    throw new Error(`Invalid duration format: ${duration}`);
  }
  return parseInt(match[1], 10);
}
