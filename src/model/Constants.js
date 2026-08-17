/**
 * Constants for Van Explorer Trip Data Model
 */

const StopType = {
  DESTINATION: 'destination',
  OVERNIGHT: 'overnight',
  BREAK: 'break',
  PLANNED_STOP: 'planned_stop',
  OPTIONAL_STOP: 'optional_stop'
};

const POICategory = {
  HISTORICAL_SITE: 'historical_site',
  HISTORIC_BUILDING: 'historic_building',
  GENEALOGICAL_FAMILY: 'genealogical_family',
  NATURAL_LANDMARK: 'natural_landmark',
  ROADSIDE_ATTRACTION: 'roadside_attraction',
  CHILD_INTEREST: 'child_interest',
  FOOD: 'food',
  HIGHWAY_VISIBLE: 'highway_visible',
  OTHER: 'other'
};

const ImportanceLevel = {
  MAJOR: 'major',
  NORMAL: 'normal',
  MINOR: 'minor'
};

module.exports = {
  StopType,
  POICategory,
  ImportanceLevel
};