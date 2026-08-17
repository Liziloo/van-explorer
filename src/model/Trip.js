/**
 * Trip model class for Van Explorer
 * Represents a single direction of a family road trip
 */

const TripSchema = require('./TripSchema.js');

class Trip {
  /**
   * Create a Trip instance
   * @param {Object} data - The trip data object
   */
  constructor(data = {}) {
    this.id = data.id || '';
    this.name = data.name || '';
    this.start = data.start || '';
    this.destination = data.destination || '';
    this.legs = data.legs || [];
    this.version = data.version || '1.0.0';
  }

  /**
   * Validate the trip data
   * @returns {Object} - Validation result with isValid and errors
   */
  validate() {
    return TripSchema.validateTrip(this);
  }

  /**
   * Get the start stop from a stops collection
   * @param {Array} stops - Array of stop objects
   * @returns {Object} - The start stop
   */
  getStartStop(stops) {
    if (!this.start || !stops) return {};
    return stops.find(stop => stop.id === this.start) || {};
  }

  /**
   * Get the destination stop from a stops collection
   * @param {Array} stops - Array of stop objects
   * @returns {Object} - The destination stop
   */
  getDestinationStop(stops) {
    if (!this.destination || !stops) return {};
    return stops.find(stop => stop.id === this.destination) || {};
  }

  /**
   * Get a leg by its ID
   * @param {string} legId - The leg ID
   * @returns {Object} - The leg
   */
  getLeg(legId) {
    return this.legs.find(leg => leg.id === legId) || {};
  }

  /**
   * Get all stops referenced by this trip
   * @param {Array} stops - Array of all stop objects
   * @returns {Array} - Array of stops referenced by the trip
   */
  getReferencedStops(stops) {
    const stopIds = new Set();
    stopIds.add(this.start);
    stopIds.add(this.destination);
    this.legs.forEach(leg => {
      if (leg.startStopId) stopIds.add(leg.startStopId);
      if (leg.endStopId) stopIds.add(leg.endStopId);
    });
    return stops.filter(stop => stopIds.has(stop.id));
  }

  /**
   * Convert to JSON for serialization
   * @returns {Object} - JSON representation
   */
  toJSON() {
    return {
      version: this.version,
      trip: {
        id: this.id,
        name: this.name,
        start: this.start,
        destination: this.destination,
        legs: this.legs
      }
    };
  }

  /**
   * Create a Trip from JSON data
   * @param {Object} json - JSON object
   * @returns {Trip} - Trip instance
   */
  static fromJSON(json) {
    const tripData = json.trip;

    if (!tripData || typeof tripData !== 'object') {
      throw new Error('Invalid JSON format');
    }

    const { id, name, start, destination, legs } = tripData;

    if (typeof id !== 'string' || !id) {
      throw new Error('Trip must have a non-empty string id');
    }

    if (typeof name !== 'string' || !name) {
      throw new Error('Trip must have a non-empty string name');
    }

    if (typeof start !== 'string' || !start) {
      throw new Error('Trip must have a non-empty string start');
    }

    if (typeof destination !== 'string' || !destination) {
      throw new Error('Trip must have a non-empty string destination');
    }

    if (!Array.isArray(legs)) {
      throw new Error('Trip must have an array of legs');
    }

    return new Trip(tripData);
  }
}

module.exports = Trip;
