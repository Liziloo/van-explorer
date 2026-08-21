import { loadTripData } from '../src/data_loader.js';

describe('loadTripData', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('loads valid sample trip', async () => {
    const sample = require('../data/sample-trip.json');
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => sample,
    });
    const data = await loadTripData('data/sample-trip.json');
    expect(data).toEqual(sample);
  });

  test('throws error when stop missing id', async () => {
    const invalid = {
      version: 1,
      trip: {
        id: 't1',
        name: 'Trip',
        start: 's1',
        destination: 's2',
        legs: []
      },
      stops: [
        {
          name: 'Stop A',
          type: 'destination',
          location: { latitude: 1, longitude: 2 }
        }
      ],
      pois: [],
      timeReferences: []
    };
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => invalid,
    });
    await expect(loadTripData('data/sample-trip.json')).rejects.toThrow('Stop must have a non-empty string id');
  });
});
