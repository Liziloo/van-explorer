import { TripSchema } from './model/TripSchema.js';

const STOP_TYPES = ['destination','overnight','break','planned_stop','optional_stop'];
const POI_CATEGORIES = ['historical_site','historic_building','genealogical_family','natural_landmark','roadside_attraction','child_interest','food','highway_visible','other'];

export async function loadTripData(filePath) {
  try {
    const response = await fetch(filePath);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const rawData = await response.json();
    return validateAndNormalize(rawData);
  } catch (error) {
    console.error(`Error loading data from ${filePath}:`, error);
    throw error;
  }
}

function validateAndNormalize(data) {
  // basic structure checks
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid trip data: expected an object');
  }
  // ensure version, trip, stops, pois, timeReferences exist
  const requiredTopLevel = ['version','trip','stops','pois','timeReferences'];
  for (const key of requiredTopLevel) {
    if (!(key in data)) {
      throw new Error(`Missing required top-level field: ${key}`);
    }
  }
  // validate trip
  const trip = data.trip;
  if (!trip || typeof trip !== 'object') {
    throw new Error('Invalid trip object');
  }
  // required trip fields
  const requiredTrip = ['id','name','start','destination','legs'];
  for (const key of requiredTrip) {
    if (!(key in trip)) {
      throw new Error(`Trip missing required field: ${key}`);
    }
  }
  // validate stops
  const stops = data.stops;
  if (!Array.isArray(stops)) {
    throw new Error('stops must be an array');
  }
  const stopIds = new Set();
  for (const stop of stops) {
    if (!stop || typeof stop !== 'object') {
      throw new Error('Invalid stop object');
    }
    if (typeof stop.id !== 'string' || !stop.id) {
      throw new Error('Stop must have a non-empty string id');
    }
    if (stopIds.has(stop.id)) {
      throw new Error(`Duplicate stop id: ${stop.id}`);
    }
    stopIds.add(stop.id);
    // required fields
    if (typeof stop.name !== 'string' || !stop.name) {
      throw new Error(`Stop ${stop.id} missing name`);
    }
    if (!STOP_TYPES.includes(stop.type)) {
      throw new Error(`Stop ${stop.id} has invalid type: ${stop.type}`);
    }
    if (!stop.location || typeof stop.location !== 'object') {
      throw new Error(`Stop ${stop.id} missing location`);
    }
    // ensure hopedForDeparture exists (if not, set to null)
    if (!('hopedForDeparture' in stop)) {
      stop.hopedForDeparture = null;
    }

    // Validate choiceGroups if present
    if (stop.choiceGroups !== undefined) {
      if (!Array.isArray(stop.choiceGroups)) {
        throw new Error(`Stop ${stop.id} choiceGroups must be an array`);
      }
      for (const group of stop.choiceGroups) {
        const result = TripSchema.validateChoiceGroup(group);
        if (!result.isValid) {
          throw new Error(`Stop ${stop.id} choiceGroup '${group.id || '?'}' validation failed: ${result.errors.join('; ')}`);
        }
      }
    }
  }
  // validate pois
  const pois = data.pois;
  if (!Array.isArray(pois)) {
    throw new Error('pois must be an array');
  }
  const poiIds = new Set();
  for (const poi of pois) {
    if (!poi || typeof poi !== 'object') {
      throw new Error('Invalid POI object');
    }
    if (typeof poi.id !== 'string' || !poi.id) {
      throw new Error('POI must have a non-empty string id');
    }
    if (poiIds.has(poi.id)) {
      throw new Error(`Duplicate POI id: ${poi.id}`);
    }
    poiIds.add(poi.id);
    if (typeof poi.name !== 'string' || !poi.name) {
      throw new Error(`POI ${poi.id} missing name`);
    }
    if (!POI_CATEGORIES.includes(poi.category)) {
      throw new Error(`POI ${poi.id} has invalid category: ${poi.category}`);
    }
    if (!poi.location || typeof poi.location !== 'object') {
      throw new Error(`POI ${poi.id} missing location`);
    }

    // Validate optional rich content fields
    if ('photos' in poi && !Array.isArray(poi.photos)) {
      throw new Error(`POI ${poi.id} photos must be an array`);
    }
    if ('funFacts' in poi && !Array.isArray(poi.funFacts)) {
      throw new Error(`POI ${poi.id} funFacts must be an array`);
    }
    if ('activities' in poi && !Array.isArray(poi.activities)) {
      throw new Error(`POI ${poi.id} activities must be an array`);
    }
    if ('thingsToLookFor' in poi && !Array.isArray(poi.thingsToLookFor)) {
      throw new Error(`POI ${poi.id} thingsToLookFor must be an array`);
    }
    if ('historicalInformation' in poi && typeof poi.historicalInformation !== 'string') {
      throw new Error(`POI ${poi.id} historicalInformation must be a string`);
    }
  }
  // validate legs references
  const legs = trip.legs;
  if (!Array.isArray(legs)) {
    throw new Error('trip.legs must be an array');
  }
  for (const leg of legs) {
    if (!leg || typeof leg !== 'object') {
      throw new Error('Invalid leg object');
    }
    if (typeof leg.id !== 'string' || !leg.id) {
      throw new Error('Leg must have a non-empty string id');
    }
    if (!stopIds.has(leg.startStopId)) {
      throw new Error(`Leg ${leg.id} references unknown startStopId: ${leg.startStopId}`);
    }
    if (!stopIds.has(leg.endStopId)) {
      throw new Error(`Leg ${leg.id} references unknown endStopId: ${leg.endStopId}`);
    }
    if (!Array.isArray(leg.poiIds)) {
      throw new Error(`Leg ${leg.id} poiIds must be an array`);
    }
    for (const poiId of leg.poiIds) {
      if (!poiIds.has(poiId)) {
        throw new Error(`Leg ${leg.id} references unknown poiId: ${poiId}`);
      }
    }
  }
  // validate timeReferences
  const timeRefs = data.timeReferences;
  if (!Array.isArray(timeRefs)) {
    throw new Error('timeReferences must be an array');
  }
  for (const ref of timeRefs) {
    if (!ref || typeof ref !== 'object') {
      throw new Error('Invalid timeReference object');
    }
    if (typeof ref.id !== 'string' || !ref.id) {
      throw new Error('TimeReference must have a non-empty string id');
    }
    if (typeof ref.name !== 'string' || !ref.name) {
      throw new Error(`TimeReference ${ref.id} missing name`);
    }
    if (typeof ref.durationSeconds !== 'number' || ref.durationSeconds <= 0) {
      throw new Error(`TimeReference ${ref.id} must have positive durationSeconds`);
    }
  }
  // return normalized data
  return data;
}
