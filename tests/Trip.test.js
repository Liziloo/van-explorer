// tests/Trip.test.js

import Trip from '../src/model/Trip.js';
import TripSchema from '../src/model/TripSchema.js';

// Mock the TripSchema validation to avoid dependency issues
jest.mock('../src/model/TripSchema.js');

describe('Trip', () => {
  beforeEach(() => {
    // Clear all mocks before each test
    jest.clearAllMocks();
    
    // Mock the validate method to return valid by default
    TripSchema.validateTrip = jest.fn().mockReturnValue({ isValid: true, errors: [] });
  });

  test('should initialize with correct properties', () => {
    const tripData = {
      id: 'trip-1',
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

    const trip = new Trip(tripData);
    
    expect(trip.id).toBe('trip-1');
    expect(trip.name).toBe('Family Road Trip');
    expect(trip.start).toBe('stop-1');
    expect(trip.destination).toBe('stop-2');
    expect(trip.legs).toEqual(tripData.legs);
    expect(trip.version).toBe('1.0.0');
  });

  test('should initialize with default values when no data provided', () => {
    const trip = new Trip();
    
    expect(trip.id).toBe('');
    expect(trip.name).toBe('');
    expect(trip.start).toBe('');
    expect(trip.destination).toBe('');
    expect(trip.legs).toEqual([]);
    expect(trip.version).toBe('1.0.0');
  });

  test('should validate trip data correctly', () => {
    const tripData = {
      id: 'trip-1',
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

    const trip = new Trip(tripData);
    const validation = trip.validate();
    
    expect(validation).toBeDefined();
    expect(TripSchema.validateTrip).toHaveBeenCalledWith(trip);
  });

  test('should get start stop correctly', () => {
    const trip = new Trip({
      id: 'trip-1',
      start: 'stop-1',
      destination: 'stop-2',
      legs: []
    });

    const stops = [
      { id: 'stop-1', name: 'Start Location' },
      { id: 'stop-2', name: 'Destination' }
    ];

    const startStop = trip.getStartStop(stops);
    
    expect(startStop).toBeDefined();
    expect(startStop.id).toBe('stop-1');
  });

  test('should return empty object when start stop not found', () => {
    const trip = new Trip({
      id: 'trip-1',
      start: 'non-existent-stop',
      destination: 'stop-2',
      legs: []
    });

    const stops = [
      { id: 'stop-1', name: 'Start Location' },
      { id: 'stop-2', name: 'Destination' }
    ];

    const startStop = trip.getStartStop(stops);
    
    expect(startStop).toEqual({});
  });

  test('should get destination stop correctly', () => {
    const trip = new Trip({
      id: 'trip-1',
      start: 'stop-1',
      destination: 'stop-2',
      legs: []
    });

    const stops = [
      { id: 'stop-1', name: 'Start Location' },
      { id: 'stop-2', name: 'Destination' }
    ];

    const destinationStop = trip.getDestinationStop(stops);
    
    expect(destinationStop).toBeDefined();
    expect(destinationStop.id).toBe('stop-2');
  });

  test('should return empty object when destination stop not found', () => {
    const trip = new Trip({
      id: 'trip-1',
      start: 'stop-1',
      destination: 'non-existent-stop',
      legs: []
    });

    const stops = [
      { id: 'stop-1', name: 'Start Location' },
      { id: 'stop-2', name: 'Destination' }
    ];

    const destinationStop = trip.getDestinationStop(stops);
    
    expect(destinationStop).toEqual({});
  });

  test('should get leg by ID correctly', () => {
    const trip = new Trip({
      id: 'trip-1',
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
    });

    const leg = trip.getLeg('leg-1');
    
    expect(leg).toBeDefined();
    expect(leg.id).toBe('leg-1');
  });

  test('should return empty object when leg not found', () => {
    const trip = new Trip({
      id: 'trip-1',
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
    });

    const leg = trip.getLeg('non-existent-leg');
    
    expect(leg).toEqual({});
  });

  test('should get referenced stops correctly', () => {
    const trip = new Trip({
      id: 'trip-1',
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
    });

    const stops = [
      { id: 'stop-1', name: 'Start Location' },
      { id: 'stop-2', name: 'Destination' },
      { id: 'stop-3', name: 'Midpoint' }
    ];

    const referencedStops = trip.getReferencedStops(stops);
    
    expect(referencedStops).toHaveLength(2);
    expect(referencedStops.some(stop => stop.id === 'stop-1')).toBe(true);
    expect(referencedStops.some(stop => stop.id === 'stop-2')).toBe(true);
  });

  test('should convert to JSON correctly', () => {
    const tripData = {
      id: 'trip-1',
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

    const trip = new Trip(tripData);
    const json = trip.toJSON();
    
    expect(json).toBeDefined();
    expect(json.version).toBe('1.0.0');
    expect(json.trip.id).toBe('trip-1');
    expect(json.trip.name).toBe('Family Road Trip');
  });

  test('should create from JSON correctly', () => {
    const jsonData = {
      version: '1.0.0',
      trip: {
        id: 'trip-1',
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
      }
    };

    const trip = Trip.fromJSON(jsonData);
    
    expect(trip).toBeInstanceOf(Trip);
    expect(trip.id).toBe('trip-1');
    expect(trip.name).toBe('Family Road Trip');
  });
});