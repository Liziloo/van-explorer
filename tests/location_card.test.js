import { showLocationCard } from '../src/ui/location_card.js';

beforeEach(() => {
  document.body.innerHTML = '<div id="location-card"></div>';
});

test('displays current location coordinates when provided', () => {
  const poi = {
    id: 'p1',
    name: 'Test POI',
    type: 'poi',
    location: undefined,
    importance: undefined,
    category: undefined,
    description: undefined,
    photoUrls: undefined,
    funFacts: undefined,
    thingsToLookFor: undefined,
    trivia: undefined,
    historicalInformation: undefined,
    activities: undefined,
    familyConnection: undefined,
    choiceGroups: undefined,
  };
  const discoveredIds = new Set();
  const userChoices = {};
  const currentLocation = { latitude: 40.7128, longitude: -74.0060 };
  const onDiscover = jest.fn();

  showLocationCard(poi, discoveredIds, userChoices, currentLocation, onDiscover);

  const card = document.getElementById('location-card');
  expect(card.innerHTML).toContain('40.7128');
  expect(card.innerHTML).toContain('-74.0060');
  // The "Where we are" label must not be derived from the nearest stop
  expect(card.innerHTML).not.toContain(poi.name);
});

test('does not fail when currentLocation is null', () => {
  const poi = {
    id: 'p2',
    name: 'Another POI',
    type: 'poi',
    location: undefined,
    importance: undefined,
    category: undefined,
    description: undefined,
    photoUrls: undefined,
    funFacts: undefined,
    thingsToLookFor: undefined,
    trivia: undefined,
    historicalInformation: undefined,
    activities: undefined,
    familyConnection: undefined,
    choiceGroups: undefined,
  };
  const discoveredIds = new Set();
  const userChoices = {};
  const currentLocation = null;
  const onDiscover = jest.fn();

  showLocationCard(poi, discoveredIds, userChoices, currentLocation, onDiscover);

  const card = document.getElementById('location-card');
  expect(card.innerHTML).toContain('Unknown');
});
