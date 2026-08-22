/**
 * Unit tests for TripSchema validation
 */

import TripSchema from '../src/model/TripSchema.js';
import { StopType, POICategory, ImportanceLevel } from '../src/model/Constants.js';

describe('TripSchema Validation', () => {
  describe('validateTrip', () => {
    test('should validate a valid trip', () => {
      const validTrip = {
        id: 'trip-123',
        name: 'Family Road Trip',
        start: 'stop-1',
        destination: 'stop-2',
        legs: [
          {
            id: 'leg-1',
            startStopId: 'stop-1',
            endStopId: 'stop-2',
            poiIds: ['poi-1', 'poi-2']
          }
        ]
      };

      const result = TripSchema.validateTrip(validTrip);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    test('should reject trip without id', () => {
      const invalidTrip = {
        name: 'Family Road Trip',
        start: 'stop-1',
        destination: 'stop-2',
        legs: []
      };

      const result = TripSchema.validateTrip(invalidTrip);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Trip must have an id');
    });

    test('should reject trip without legs', () => {
      const invalidTrip = {
        id: 'trip-123',
        name: 'Family Road Trip',
        start: 'stop-1',
        destination: 'stop-2',
        legs: []
      };

      const result = TripSchema.validateTrip(invalidTrip);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Trip must have at least one leg');
    });
  });

  describe('validateStop', () => {
    test('should validate a valid stop', () => {
      const validStop = {
        id: 'stop-1',
        name: 'Grandma\'s House',
        type: StopType.DESTINATION,
        location: {
          latitude: 40.7128,
          longitude: -74.0060
        }
      };

      const result = TripSchema.validateStop(validStop);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    test('should validate a stop with choiceGroups', () => {
      const validStopWithGroups = {
        id: 'stop-2',
        name: 'Dinner Stop',
        type: StopType.BREAK,
        location: { latitude: 40.0, longitude: -75.0 },
        choiceGroups: [
          {
            id: 'cg1',
            title: 'Dinner Options',
            choices: [
              { id: 'c1', name: 'Pizza', location: { latitude: 40.1, longitude: -75.1 } },
              { id: 'c2', name: 'Burger', location: { latitude: 40.2, longitude: -75.2 } }
            ]
          }
        ]
      };
      const result = TripSchema.validateStop(validStopWithGroups);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    test('should reject stop without id', () => {
      const invalidStop = {
        name: 'Grandma\'s House',
        type: StopType.DESTINATION,
        location: {
          latitude: 40.7128,
          longitude: -74.0060
        }
      };

      const result = TripSchema.validateStop(invalidStop);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Stop must have an id');
    });

    test('should reject stop with invalid type', () => {
      const invalidStop = {
        id: 'stop-1',
        name: 'Grandma\'s House',
        type: 'invalid-type',
        location: {
          latitude: 40.7128,
          longitude: -74.0060
        }
      };

      const result = TripSchema.validateStop(invalidStop);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Stop type must be one of: destination, overnight, break, planned_stop, optional_stop');
    });

    test('should reject stop without location', () => {
      const invalidStop = {
        id: 'stop-1',
        name: 'Grandma\'s House',
        type: StopType.DESTINATION
      };

      const result = TripSchema.validateStop(invalidStop);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Stop must have a location');
    });
  });

  describe('validatePOI', () => {
    test('should validate a valid POI', () => {
      const validPOI = {
        id: 'poi-1',
        name: 'Historic Bridge',
        category: POICategory.HISTORICAL_SITE,
        importance: ImportanceLevel.MAJOR,
        location: {
          latitude: 40.7128,
          longitude: -74.0060
        }
      };

      const result = TripSchema.validatePOI(validPOI);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    test('should reject POI without id', () => {
      const invalidPOI = {
        name: 'Historic Bridge',
        category: POICategory.HISTORICAL_SITE,
        importance: ImportanceLevel.MAJOR,
        location: {
          latitude: 40.7128,
          longitude: -74.0060
        }
      };

      const result = TripSchema.validatePOI(invalidPOI);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('POI must have an id');
    });

    test('should reject POI with invalid category', () => {
      const invalidPOI = {
        id: 'poi-1',
        name: 'Historic Bridge',
        category: 'invalid-category',
        importance: ImportanceLevel.MAJOR,
        location: {
          latitude: 40.7128,
          longitude: -74.0060
        }
      };

      const result = TripSchema.validatePOI(invalidPOI);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('POI category must be one of: historical_site, historic_building, genealogical_family, natural_landmark, roadside_attraction, child_interest, food, highway_visible, other');
    });

    test('should reject POI without location', () => {
      const invalidPOI = {
        id: 'poi-1',
        name: 'Historic Bridge',
        category: POICategory.HISTORICAL_SITE,
        importance: ImportanceLevel.MAJOR
      };

      const result = TripSchema.validatePOI(invalidPOI);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('POI must have a location');
    });

    test('should validate POI with rich content', () => {
      const richPOI = {
        id: 'poi-2',
        name: 'Old Mill',
        category: POICategory.HISTORICAL_SITE,
        importance: ImportanceLevel.MAJOR,
        location: { latitude: 40.0, longitude: -75.0 },
        funFacts: ['Built in 1800'],
        photos: ['mill.jpg'],
        historicalInformation: 'A historic mill'
      };
      const result = TripSchema.validatePOI(richPOI);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('validateChoiceGroup', () => {
    test('should validate a valid choice group', () => {
      const validChoiceGroup = {
        id: 'choice-1',
        title: 'Dinner Options',
        choices: [
          {
            id: 'choice-1-1',
            name: 'Pizza Place',
            location: {
              latitude: 40.7128,
              longitude: -74.0060
            }
          },
          {
            id: 'choice-1-2',
            name: 'Burger Joint',
            location: {
              latitude: 40.7128,
              longitude: -74.0060
            }
          }
        ]
      };

      const result = TripSchema.validateChoiceGroup(validChoiceGroup);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    test('should reject choice group without id', () => {
      const invalidChoiceGroup = {
        title: 'Dinner Options',
        choices: [
          {
            id: 'choice-1-1',
            name: 'Pizza Place',
            location: {
              latitude: 40.7128,
              longitude: -74.0060
            }
          },
          {
            id: 'choice-1-2',
            name: 'Burger Joint',
            location: {
              latitude: 40.7128,
              longitude: -74.0060
            }
          }
        ]
      };

      const result = TripSchema.validateChoiceGroup(invalidChoiceGroup);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('ChoiceGroup must have an id');
    });

    test('should reject choice group with less than 2 choices', () => {
      const invalidChoiceGroup = {
        id: 'choice-1',
        title: 'Dinner Options',
        choices: [
          {
            id: 'choice-1-1',
            name: 'Pizza Place',
            location: {
              latitude: 40.7128,
              longitude: -74.0060
            }
          }
        ]
      };

      const result = TripSchema.validateChoiceGroup(invalidChoiceGroup);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('ChoiceGroup must have at least two choices');
    });
  });

  describe('validateTimeReference', () => {
    test('should validate a valid time reference', () => {
      const validTimeRef = {
        id: 'time-1',
        name: 'Bluey episodes',
        durationSeconds: 480
      };

      const result = TripSchema.validateTimeReference(validTimeRef);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    test('should reject time reference without id', () => {
      const invalidTimeRef = {
        name: 'Bluey episodes',
        durationSeconds: 480
      };

      const result = TripSchema.validateTimeReference(invalidTimeRef);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('TimeReference must have an id');
    });

    test('should reject time reference with invalid duration', () => {
      const invalidTimeRef = {
        id: 'time-1',
        name: 'Bluey episodes',
        durationSeconds: -1
      };

      const result = TripSchema.validateTimeReference(invalidTimeRef);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('TimeReference must have a positive durationSeconds');
    });
  });
});
