/**
 * Jest tests for Location data structure
 */

const Location = require('../src/model/Location.js');

describe('Location', () => {
  test('should create a Location with valid latitude and longitude', () => {
    const location = new Location(40.7128, -74.0060);
    expect(location.latitude).toBe(40.7128);
    expect(location.longitude).toBe(-74.0060);
  });

  test('should validate that latitude is numeric', () => {
    const location = new Location('not-a-number', -74.0060);
    const validation = location.validate();
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toContain('Location must have a numeric latitude');
  });

  test('should validate that longitude is numeric', () => {
    const location = new Location(40.7128, 'not-a-number');
    const validation = location.validate();
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toContain('Location must have a numeric longitude');
  });

  test('should validate that latitude is within valid range (-90 to 90)', () => {
    const location = new Location(91, -74.0060);
    const validation = location.validate();
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toContain('Latitude must be between -90 and 90 degrees');
  });

  test('should validate that longitude is within valid range (-180 to 180)', () => {
    const location = new Location(40.7128, 181);
    const validation = location.validate();
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toContain('Longitude must be between -180 and 180 degrees');
  });

  test('should validate that latitude is not null or undefined', () => {
    const location = new Location(null, -74.0060);
    const validation = location.validate();
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toContain('Location must have a numeric latitude');
  });

  test('should validate that longitude is not null or undefined', () => {
    const location = new Location(40.7128, undefined);
    const validation = location.validate();
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toContain('Location must have a numeric longitude');
  });

  test('should serialize to JSON correctly', () => {
    const location = new Location(40.7128, -74.0060);
    const json = location.toJSON();
    expect(json.latitude).toBe(40.7128);
    expect(json.longitude).toBe(-74.0060);
  });

  test('should create from JSON correctly', () => {
    const json = {
      latitude: 40.7128,
      longitude: -74.0060
    };
    const location = Location.fromJSON(json);
    expect(location.latitude).toBe(40.7128);
    expect(location.longitude).toBe(-74.0060);
  });

  test('should handle edge case values correctly', () => {
    // Test exact boundaries
    const location = new Location(90, 180);
    const validation = location.validate();
    expect(validation.isValid).toBe(true);

    const location2 = new Location(-90, -180);
    const validation2 = location2.validate();
    expect(validation2.isValid).toBe(true);
  });
});