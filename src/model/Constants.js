/**
 * Constants for Van Explorer Trip Data Model
 */

// Client build version — must match package.json version (asserted by tests).
// Compared with GET /api/config appVersion to self-heal a stale service-worker
// cache after a deploy.
export const APP_VERSION = '2.0.0-rc.12';

export const StopType = {
  DESTINATION: 'destination',
  OVERNIGHT: 'overnight',
  BREAK: 'break',
  PLANNED_STOP: 'planned_stop',
  OPTIONAL_STOP: 'optional_stop'
};

export const POICategory = {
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

export const ImportanceLevel = {
  MAJOR: 'major',
  NORMAL: 'normal',
  MINOR: 'minor'
};
