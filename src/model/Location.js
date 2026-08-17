/**
 * Location data structure for Van Explorer
 * Simple value object containing geographic coordinates
 */

class Location {
  /**
   * Create a Location instance
   * @param {number} latitude - The latitude coordinate
   * @param {number} longitude - The longitude coordinate
   */
  constructor(latitude, longitude) {
    this.latitude = latitude;
    this.longitude = longitude;
  }

  /**
   * Validate location data
   * @returns {Object} - Validation result with isValid and errors
   */
  validate() {
    const errors = [];

    if (typeof this.latitude !== 'number') {
      errors.push('Location must have a numeric latitude');
    }

    if (typeof this.longitude !== 'number') {
      errors.push('Location must have a numeric longitude');
    }

    // Basic geographic coordinate validation
    if (this.latitude < -90 || this.latitude > 90) {
      errors.push('Latitude must be between -90 and 90 degrees');
    }

    if (this.longitude < -180 || this.longitude > 180) {
      errors.push('Longitude must be between -180 and 180 degrees');
    }

    return {
      isValid: errors.length === 0,
      errors: errors
    };
  }

  /**
   * Convert location to JSON for serialization
   * @returns {Object} - JSON representation
   */
  toJSON() {
    return {
      latitude: this.latitude,
      longitude: this.longitude
    };
  }

  /**
   * Create a Location from JSON data
   * @param {Object} json - JSON object with latitude and longitude
   * @returns {Location} - Location instance
   */
  static fromJSON(json) {
    return new Location(json.latitude, json.longitude);
  }
}

module.exports = Location;