/**
 * Schema definitions and validation utilities for Van Explorer Trip Data Model
 */

import { StopType, POICategory, ImportanceLevel } from './Constants.js';

export class TripSchema {
  /**
   * Validate a trip object against the schema
   * @param {Object} trip - The trip object to validate
   * @returns {Object} - Returns { isValid: boolean, errors: Array }
   */
  static validateTrip(trip) {
    const errors = [];

    // Validate trip-level properties
    if (!trip.id) {
      errors.push('Trip must have an id');
    }
    if (!trip.name) {
      errors.push('Trip must have a name');
    }
    if (!trip.start) {
      errors.push('Trip must have a start stopId');
    }
    if (!trip.destination) {
      errors.push('Trip must have a destination stopId');
    }
    if (!Array.isArray(trip.legs) || trip.legs.length === 0) {
      errors.push('Trip must have at least one leg');
    }

    // Validate legs
    trip.legs.forEach((leg, index) => {
      if (!leg.id) {
        errors.push(`Leg at index ${index} must have an id`);
      }
      if (!leg.startStopId) {
        errors.push(`Leg at index ${index} must have a startStopId`);
      }
      if (!leg.endStopId) {
        errors.push(`Leg at index ${index} must have an endStopId`);
      }
      if (!Array.isArray(leg.poiIds)) {
        errors.push(`Leg at index ${index} must have an array of poiIds`);
      }
    });

    return {
      isValid: errors.length === 0,
      errors: errors
    };
  }

  /**
   * Validate a stop object
   * @param {Object} stop - The stop object to validate
   * @param {Object} context - Context for validation (e.g., allowed types)
   * @returns {Object} - Returns { isValid: boolean, errors: Array }
   */
  static validateStop(stop, context = {}) {
    const errors = [];

    if (!stop.id) {
      errors.push('Stop must have an id');
    }
    if (!stop.name) {
      errors.push('Stop must have a name');
    }
    if (!stop.type) {
      errors.push('Stop must have a type');
    } else {
      const validTypes = Object.values(StopType);
      if (!validTypes.includes(stop.type)) {
        errors.push(`Stop type must be one of: ${validTypes.join(', ')}`);
      }
    }
    if (!stop.location) {
      errors.push('Stop must have a location');
    } else {
      if (typeof stop.location.latitude !== 'number') {
        errors.push('Stop location must have a numeric latitude');
      }
      if (typeof stop.location.longitude !== 'number') {
        errors.push('Stop location must have a numeric longitude');
      }
    }

    // Check if stopId references exist in context (if provided)
    if (context && context.stopIds && !context.stopIds.includes(stop.id)) {
      // This is for cross-referencing validation
    }

    // Validate optional choiceGroups
    if (stop.choiceGroups !== undefined) {
      if (!Array.isArray(stop.choiceGroups)) {
        errors.push('Stop choiceGroups must be an array');
      } else {
        stop.choiceGroups.forEach((group, index) => {
          const groupResult = TripSchema.validateChoiceGroup(group);
          if (!groupResult.isValid) {
            groupResult.errors.forEach(err => {
              errors.push(`choiceGroups[${index}]: ${err}`);
            });
          }
        });
      }
    }

    return {
      isValid: errors.length === 0,
      errors: errors
    };
  }

  /**
   * Validate a POI object
   * @param {Object} poi - The POI object to validate
   * @param {Object} context - Context for validation (e.g., required fields)
   * @returns {Object} - Returns { isValid: boolean, errors: Array }
   */
  static validatePOI(poi, context = {}) {
    const errors = [];

    if (!poi.id) {
      errors.push('POI must have an id');
    }
    if (!poi.name) {
      errors.push('POI must have a name');
    }
    if (!poi.location) {
      errors.push('POI must have a location');
    } else {
      if (typeof poi.location.latitude !== 'number') {
        errors.push('POI location must have a numeric latitude');
      }
      if (typeof poi.location.longitude !== 'number') {
        errors.push('POI location must have a numeric longitude');
      }
    }
    if (!poi.category) {
      errors.push('POI must have a category');
    } else {
      const validCategories = Object.values(POICategory);
      if (!validCategories.includes(poi.category)) {
        errors.push(`POI category must be one of: ${validCategories.join(', ')}`);
      }
    }
    if (!poi.importance) {
      errors.push('POI must have an importance');
    } else {
      const validImportances = Object.values(ImportanceLevel);
      if (!validImportances.includes(poi.importance)) {
        errors.push(`POI importance must be one of: ${validImportances.join(', ')}`);
      }
    }

    // Check if category matches importance (optional validation)
    if (poi.category === POICategory.HISTORICAL_SITE && poi.importance !== ImportanceLevel.MAJOR) {
      // This is a heuristic - historical sites are often major
      errors.push(`POI with category ${poi.category} often has importance 'major'`);
    }

    // Optional rich content validation
    if (poi.photos !== undefined && !Array.isArray(poi.photos)) {
      errors.push('POI photos must be an array');
    }
    if (poi.funFacts !== undefined && !Array.isArray(poi.funFacts)) {
      errors.push('POI funFacts must be an array');
    }
    if (poi.activities !== undefined && !Array.isArray(poi.activities)) {
      errors.push('POI activities must be an array');
    }
    if (poi.thingsToLookFor !== undefined && !Array.isArray(poi.thingsToLookFor)) {
      errors.push('POI thingsToLookFor must be an array');
    }
    if (poi.historicalInformation !== undefined && typeof poi.historicalInformation !== 'string') {
      errors.push('POI historicalInformation must be a string');
    }

    return {
      isValid: errors.length === 0,
      errors: errors
    };
  }

  /**
   * Validate a ChoiceGroup object
   * @param {Object} choiceGroup - The choice group object to validate
   * @param {Object} context - Context for validation
   * @returns {Object} - Returns { isValid: boolean, errors: Array }
   */
  static validateChoiceGroup(choiceGroup, context = {}) {
    const errors = [];

    if (!choiceGroup.id) {
      errors.push('ChoiceGroup must have an id');
    }
    if (!choiceGroup.title) {
      errors.push('ChoiceGroup must have a title');
    }
    if (!Array.isArray(choiceGroup.choices) || choiceGroup.choices.length < 2) {
      errors.push('ChoiceGroup must have at least two choices');
    }

    // Validate each choice
    choiceGroup.choices.forEach((choice, index) => {
      if (!choice.id) {
        errors.push(`ChoiceGroup choice at index ${index} must have an id`);
      }
      if (!choice.name) {
        errors.push(`ChoiceGroup choice at index ${index} must have a name`);
      }
      if (!choice.location) {
        errors.push(`ChoiceGroup choice at index ${index} must have a location`);
      } else {
        if (typeof choice.location.latitude !== 'number') {
          errors.push(`ChoiceGroup choice at index ${index} must have a numeric latitude`);
        }
        if (typeof choice.location.longitude !== 'number') {
          errors.push(`ChoiceGroup choice at index ${index} must have a numeric longitude`);
        }
      }
    });

    return {
      isValid: errors.length === 0,
      errors: errors
    };
  }

  /**
   * Validate a TimeReference object
   * @param {Object} timeRef - The time reference object to validate
   * @returns {Object} - Returns { isValid: boolean, errors: Array }
   */
  static validateTimeReference(timeRef) {
    const errors = [];

    if (!timeRef.id) {
      errors.push('TimeReference must have an id');
    }
    if (!timeRef.name) {
      errors.push('TimeReference must have a name');
    }
    if (typeof timeRef.durationSeconds !== 'number' || timeRef.durationSeconds < 1) {
      errors.push('TimeReference must have a positive durationSeconds');
    }

    return {
      isValid: errors.length === 0,
      errors: errors
    };
  }
}
