/**
 * import_v1_trip.js — CLI for importing a v1 trip JSON file into the database.
 *
 * Usage
 * -----
 *   node server/scripts/import_v1_trip.js --file data/sample-trip.json \
 *       --username parent --time-metrics 'total=300|rest=120'
 *
 * Or via npm:
 *
 *   npm run import:v1 -- --file data/sample-trip.json --username parent
 *
 * Exit codes:
 *   0 — success
 *   1 — runtime / import error
 *   2 — missing required argument / invalid flag
 *
 * Mapping notes:
 *   - POIs default to unlock_radius_m = 3000; major / highway_visible POIs
 *     get 15000 instead.
 *   - The `start` stop is placed on leg 0 with sort_order 0. Subsequent
 *     endStopId references link to their respective legs without creating
 *     duplicate stop rows.
 *   - timeReferences are converted from seconds to minutes via
 *     Math.max(1, Math.round(durationSeconds / 60)).
 *   - All inserts happen inside a single db.transaction for atomicity.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../db/connection.js';
import { migrate } from '../db/migrate.js';
import { findUserByUsername } from '../repositories/user_repository.js';
import {
  validateTripInput,
  validateLegInput,
  validateStopInput,
  validatePoiInput,
  validateChoiceGroupInput,
  validateChoiceInput,
  validateTimeRefInput,
} from '../services/trip_validation.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_UNLOCK_RADIUS_M = 3000;
const MAJOR_UNLOCK_RADIUS_M = 15000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function toMinutes(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return 1;
  }
  return Math.max(1, Math.round(seconds / 60));
}

function poiUnlockRadiusM(poi) {
  const importance = poi?.importance;
  const category = poi?.category;
  if (importance === 'major' || category === 'highway_visible') {
    return MAJOR_UNLOCK_RADIUS_M;
  }
  return DEFAULT_UNLOCK_RADIUS_M;
}

function parseTimeMetrics(raw) {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const metrics = {};
  const parts = trimmed.split('|');
  for (const part of parts) {
    const [key, valueStr] = part.split('=');
    const keyTrimmed = (key ?? '').trim();
    const value = Number(valueStr);
    if (!keyTrimmed || !Number.isFinite(value)) {
      throw new Error(`invalid --time-metrics entry "${part}"`);
    }
    metrics[keyTrimmed] = toMinutes(value);
  }
  return Object.keys(metrics).length > 0 ? metrics : undefined;
}


function buildTripName(tripData) {
  const name =
    tripData?.name ??
    tripData?.trip?.name ??
    tripData?.title ??
    tripData?.label ??
    'Imported Trip';
  if (!isNonEmptyString(name)) {
    throw new Error('tripData must include a non-empty name/title/label');
  }
  return name.trim();
}

function buildDescription(tripData) {
  return (tripData?.description ?? '').toString();
}

function buildLegs(tripData) {
  const rawLegs = Array.isArray(tripData?.legs)
    ? tripData.legs
    : Array.isArray(tripData?.trip?.legs)
      ? tripData.trip.legs
      : [];
  if (rawLegs.length === 0) {
    throw new Error('tripData.legs must be a non-empty array');
  }

  return rawLegs.map((rawLeg, index) => {
    const name = rawLeg?.name ?? rawLeg?.label ?? `Leg ${index + 1}`;
    if (!isNonEmptyString(name)) {
      throw new Error(`legs[${index}] must have a non-empty name/label`);
    }
    const validated = validateLegInput({
      name: name.trim(),
      sort_order: index,
    });
    if (rawLeg?.endStopId != null) validated.endStopId = rawLeg.endStopId;
    if (Array.isArray(rawLeg?.poiIds)) validated.poiIds = rawLeg.poiIds.slice();
    return validated;
  });
}

function buildStops(tripData) {
  const rawStops = Array.isArray(tripData?.stops)
    ? tripData.stops
    : Array.isArray(tripData?.trip?.stops)
      ? tripData.trip.stops
      : [];
  if (rawStops.length === 0) {
    throw new Error('tripData.stops must be a non-empty array');
  }

  const stops = [];
  const rawStopIds = rawStops.map((rawStop) => rawStop?.id ?? null);
  rawStops.forEach((rawStop, index) => {
    if (!rawStop || typeof rawStop !== 'object') {
      throw new Error(`stops[${index}] must be an object`);
    }
    const name = rawStop?.name ?? rawStop?.label ?? `Stop ${index + 1}`;
    if (!isNonEmptyString(name)) {
      throw new Error(`stops[${index}] must have a non-empty name/label`);
    }

    const lat = Number(rawStop?.lat ?? rawStop?.latitude ?? rawStop?.location?.latitude);
    const lng = Number(rawStop?.lng ?? rawStop?.longitude ?? rawStop?.location?.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw new Error(`stops[${index}] must have a valid lat/latitude in [-90, 90]`);
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw new Error(`stops[${index}] must have a valid lng/longitude in [-180, 180]`);
    }

    const stop = {
      name: name.trim(),
      lat,
      lng,
      description: (rawStop?.description ?? '').toString(),
      sort_order: index,
    };
    if (isNonEmptyString(rawStop?.city)) stop.city = rawStop.city;
    if (isNonEmptyString(rawStop?.county)) stop.county = rawStop.county;
    if (isNonEmptyString(rawStop?.state)) stop.state = rawStop.state;
    if (isNonEmptyString(rawStop?.stop_type ?? rawStop?.type)) {
      stop.stop_type = rawStop.stop_type ?? rawStop.type;
    }

    const validated = validateStopInput(stop);
    if (rawStopIds[index] != null) validated.endStopId = rawStopIds[index];
    if (Array.isArray(rawStop?.choiceGroups)) validated.choiceGroups = rawStop.choiceGroups;
    stops.push(validated);
  });

  return stops;
}

function buildPois(tripData, legs) {
  const rawPois = Array.isArray(tripData?.pois) ? tripData.pois : [];
  const pois = [];

  rawPois.forEach((rawPoi, index) => {
    if (!rawPoi || typeof rawPoi !== 'object') {
      throw new Error(`pois[${index}] must be an object`);
    }
    const name = rawPoi?.name ?? rawPoi?.label ?? `POI ${index + 1}`;
    if (!isNonEmptyString(name)) {
      throw new Error(`pois[${index}] must have a non-empty name/label`);
    }

    const lat = Number(rawPoi?.lat ?? rawPoi?.latitude ?? rawPoi?.location?.latitude);
    const lng = Number(rawPoi?.lng ?? rawPoi?.longitude ?? rawPoi?.location?.longitude);
    if (!Number.isFinite(lat)) {
      throw new Error(`pois[${index}] must have a valid lat/latitude`);
    }
    if (!Number.isFinite(lng)) {
      throw new Error(`pois[${index}] must have a valid lng/longitude`);
    }

    const category = rawPoi?.category ?? 'other';
    if (!isNonEmptyString(category)) {
      throw new Error(`pois[${index}] must have a non-empty category`);
    }

    let legIndex = null;
    if (rawPoi.legId != null) {
      const legIndexFromId = Number(rawPoi.legId);
      if (!Number.isFinite(legIndexFromId) || legIndexFromId < 0 || legIndexFromId >= legs.length) {
        throw new Error(`pois[${index}].legId=${rawPoi.legId} does not match a leg index`);
      }
      legIndex = legIndexFromId;
    } else if (rawPoi.id != null) {
      // v1 shape: each leg carries a poiIds membership list (e.g.
      // trip.legs[0].poiIds = ["poi-001", ...]) — link to the first leg
      // whose poiIds contains this POI's id.
      const rawLegs = Array.isArray(tripData?.legs)
        ? tripData.legs
        : Array.isArray(tripData?.trip?.legs)
          ? tripData.trip.legs
          : [];
      const membershipIndex = rawLegs.findIndex(
        (rawLeg) =>
          rawLeg &&
          Array.isArray(rawLeg.poiIds) &&
          rawLeg.poiIds.includes(rawPoi.id)
      );
      if (membershipIndex !== -1) legIndex = membershipIndex;
    } else if (typeof rawPoi.leg === 'string' || typeof rawPoi.leg === 'number') {
      const matchedLegIndex = legs.findIndex((leg) => leg.name === rawPoi.leg);
      if (matchedLegIndex !== -1) legIndex = matchedLegIndex;
    }

    const poi = {
      name: name.trim(),
      lat,
      lng,
      description: (rawPoi?.description ?? '').toString(),
      category,
      unlock_radius_m: poiUnlockRadiusM(rawPoi),
      sort_order: index,
    };
    if (rawPoi.trivia != null) poi.trivia = rawPoi.trivia;
    if (legIndex != null) poi.leg_id = legIndex;

    pois.push(validatePoiInput(poi));
  });

  return pois;
}

function buildChoiceGroupsAndChoices(stops) {
  const groups = [];
  const choices = [];

  stops.forEach((stop, stopIndex) => {
    const rawGroups = Array.isArray(stop.choiceGroups) ? stop.choiceGroups : [];
    rawGroups.forEach((rawGroup, groupIndex) => {
      if (!rawGroup || typeof rawGroup !== 'object') {
        throw new Error(`stops[${stopIndex}].choiceGroups[${groupIndex}] must be an object`);
      }
      const name = rawGroup?.title ?? rawGroup?.name ?? rawGroup?.label ?? `Choice Group ${groupIndex + 1}`;
      if (!isNonEmptyString(name)) {
        throw new Error(`stops[${stopIndex}].choiceGroups[${groupIndex}] must have a non-empty name/label`);
      }

      const group = {
        name: name.trim(),
        is_active: rawGroup.is_active != null ? rawGroup.is_active : 1,
        sort_order: groupIndex,
      };
      if (rawGroup.prompt_text != null) group.prompt_text = rawGroup.prompt_text;

      const globalGroupIndex = groups.length;
      groups.push({
        stopIndex,
        ...validateChoiceGroupInput(group),
      });

      const rawChoices = Array.isArray(rawGroup.choices) ? rawGroup.choices : [];
      rawChoices.forEach((rawChoice, choiceIndex) => {
        if (!rawChoice || typeof rawChoice !== 'object') {
          throw new Error(
            `stops[${stopIndex}].choiceGroups[${groupIndex}].choices[${choiceIndex}] must be an object`
          );
        }
        const label = rawChoice?.label ?? rawChoice?.name ?? `Choice ${choiceIndex + 1}`;
        if (!isNonEmptyString(label)) {
          throw new Error(
            `stops[${stopIndex}].choiceGroups[${groupIndex}].choices[${choiceIndex}] must have a non-empty label/name`
          );
        }
        choices.push({
          stopIndex,
          groupIndex: globalGroupIndex,
          ...validateChoiceInput({
            label: label.trim(),
            value: (rawChoice.value ?? '').toString(),
            sort_order: choiceIndex,
          }),
        });
      });
    });
  });

  return { groups, choices };
}

function buildTimeReferences(tripData, timeMetrics) {
  const references = [];

  // 1) Time references defined directly on the trip payload: each entry is
  //    { id?, name, durationSeconds } → minutes via
  //    Math.max(1, Math.round(durationSeconds / 60)).
  const rawRefs = Array.isArray(tripData?.timeReferences)
    ? tripData.timeReferences
    : [];
  for (const rawRef of rawRefs) {
    if (!rawRef || typeof rawRef !== 'object') {
      throw new Error('tripData.timeReferences entries must be objects');
    }
    const durationSeconds = Number(rawRef.durationSeconds);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw new Error('tripData.timeReferences entries must have a positive durationSeconds');
    }
    const name = (rawRef.name ?? rawRef.id ?? '').trim();
    if (!isNonEmptyString(name)) {
      throw new Error('tripData.timeReferences entries must have a non-empty name');
    }
    references.push(
      validateTimeRefInput({
        name,
        minutes: Math.max(1, Math.round(durationSeconds / 60)),
        icon: 'clock',
      })
    );
  }

  // 2) Optional time-metrics. Supports either:
  //    - a map of key → minutes (from the --time-metrics CLI flag), or
  //    - an array of { label, durationInMinutes } entries, or
  //    - an object with a `metrics` array of { label, durationInMinutes } entries.
  //    Skip names that were already produced above so tripData definitions
  //    take precedence.
  if (Array.isArray(timeMetrics?.metrics)) {
    for (const entry of timeMetrics.metrics) {
      if (!entry || typeof entry !== 'object') continue;
      const minutes = Number(entry.durationInMinutes);
      if (!Number.isFinite(minutes) || minutes <= 0) continue;
      const label = (entry.label ?? '').trim();
      if (!isNonEmptyString(label)) continue;
      if (references.some((ref) => ref.name === label)) continue;
      references.push(
        validateTimeRefInput({
          name: label,
          minutes: Math.max(1, Math.round(minutes)),
          icon: 'clock',
        })
      );
    }
  } else if (Array.isArray(timeMetrics)) {
    for (const entry of timeMetrics) {
      if (!entry || typeof entry !== 'object') continue;
      const minutes = Number(entry.durationInMinutes);
      if (!Number.isFinite(minutes) || minutes <= 0) continue;
      const label = (entry.label ?? '').trim();
      if (!isNonEmptyString(label)) continue;
      if (references.some((ref) => ref.name === label)) continue;
      references.push(
        validateTimeRefInput({
          name: label,
          minutes: Math.max(1, Math.round(minutes)),
          icon: 'clock',
        })
      );
    }
  } else if (timeMetrics && typeof timeMetrics === 'object') {
    for (const [key, minutes] of Object.entries(timeMetrics)) {
      if (references.some((ref) => ref.name === key)) continue;
      const name = key.replace(/_/g, ' ');
      references.push(
        validateTimeRefInput({
          name: isNonEmptyString(name) ? name.trim() : 'time reference',
          minutes,
          icon: 'clock',
        })
      );
    }
  }

  return references;
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/**
 * Import a v1 trip JSON payload into the database.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {{ tripData: object, timeMetrics?: Record<string, number>, ownerId: number }} params
 * @returns {{ tripId: number, counts: object }}
 */
export function importV1Trip(db, { tripData, timeMetrics = undefined, ownerId }) {
  if (!ownerId) {
    throw new Error('ownerId is required');
  }

  const trip = validateTripInput({
    name: buildTripName(tripData),
    description: buildDescription(tripData),
    sort_order: 0,
  });

  const legs = buildLegs(tripData);
  const stops = buildStops(tripData);
  const pois = buildPois(tripData, legs);
  const { groups, choices } = buildChoiceGroupsAndChoices(stops);
  const timeReferences = buildTimeReferences(tripData, timeMetrics);

  const now = new Date().toISOString();

  const doImport = db.transaction(() => {
    const tripId = db
      .prepare(
        `INSERT INTO trips (owner, name, description, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(ownerId, trip.name, trip.description, trip.sort_order, now, now).lastInsertRowid;

    const legIds = legs.map((leg) =>
      db
        .prepare('INSERT INTO legs (trip_id, name, sort_order) VALUES (?, ?, ?)')
        .run(tripId, leg.name, leg.sort_order).lastInsertRowid
    );

    // `start` stop is always placed on leg 0 with sort_order 0. Each
    // subsequent stop i is placed on the last leg whose endStopId it
    // matches (when the raw leg data carries endStopId), otherwise on leg
    // i-1 clamped to the last leg so legId is never undefined even when
    // there are more stops than legs.
    const stopIds = stops.map((stop, index) => {
      let legIndex = index === 0 ? 0 : Math.min(index - 1, legIds.length - 1);
      if (index !== 0 && stop.endStopId != null) {
        const matched = legs.findIndex((leg) => leg.endStopId === stop.endStopId);
        if (matched !== -1) legIndex = matched;
      }
      const legId = legIds[legIndex];
      const sortOrder = index;
      return db
        .prepare(
          `INSERT INTO stops (leg_id, name, lat, lng, city, county, state, stop_type, description, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          legId,
          stop.name,
          stop.lat,
          stop.lng,
          stop.city ?? null,
          stop.county ?? null,
          stop.state ?? null,
          stop.stop_type ?? null,
          stop.description,
          sortOrder
        ).lastInsertRowid;
    });

    const poiIds = pois.map((poi) => {
      let legId = null;
      if (poi.leg_id != null) {
        legId = legIds[poi.leg_id] ?? null;
      } else {
        const rawPoi = Array.isArray(tripData?.pois) ? tripData.pois[poi.sort_order] : undefined;
        const poiId = rawPoi?.id ?? rawPoi?.poiId;
        if (isNonEmptyString(poiId)) {
          const owningLegIndex = legs.findIndex((leg) =>
            Array.isArray(leg.poiIds) ? leg.poiIds.includes(poiId) : false
          );
          if (owningLegIndex !== -1) legId = legIds[owningLegIndex];
        }
      }
      return db
        .prepare(
          `INSERT INTO pois (trip_id, leg_id, name, lat, lng, description, category, trivia, unlock_radius_m, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          tripId,
          legId,
          poi.name,
          poi.lat,
          poi.lng,
          poi.description,
          poi.category,
          poi.trivia ?? null,
          poi.unlock_radius_m,
          poi.sort_order
        ).lastInsertRowid;
    });

    const groupIds = groups.map((group) =>
      db
        .prepare(
          `INSERT INTO choice_groups (stop_id, name, prompt_text, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          stopIds[group.stopIndex],
          group.name,
          group.prompt_text ?? null,
          group.is_active,
          group.sort_order
        ).lastInsertRowid
    );

    const choiceIds = choices.map((choice) =>
      db
        .prepare('INSERT INTO choices (group_id, label, value, sort_order) VALUES (?, ?, ?, ?)')
        .run(groupIds[choice.groupIndex], choice.label, choice.value, choice.sort_order)
        .lastInsertRowid
    );

    const timeRefIds = timeReferences.map((timeRef) =>
      db
        .prepare('INSERT INTO time_references (trip_id, name, minutes, icon) VALUES (?, ?, ?, ?)')
        .run(tripId, timeRef.name, timeRef.minutes, timeRef.icon)
        .lastInsertRowid
    );

    return {
      tripId,
      legIds,
      stopIds,
      poiIds,
      groupIds,
      choiceIds,
      timeRefIds,
    };
  });

  const inserted = doImport();

  return {
    tripId: inserted.tripId,
    counts: {
      legs: inserted.legIds.length,
      stops: inserted.stopIds.length,
      pois: inserted.poiIds.length,
      choice_groups: inserted.groupIds.length,
      choices: inserted.choiceIds.length,
      time_references: inserted.timeRefIds.length,
    },
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2).replace(/-/g, '_');
      args[key] = argv[++i];
    }
  }
  return args;
}

function fail(message, code) {
  console.error(`[import-v1] ${message}`);
  process.exit(code);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const args = parseArgs(process.argv.slice(2));

  const filePath = args.file ?? process.env.TRIP_FILE;
  const username = args.username ?? process.env.INIT_PARENT_USERNAME;

  if (!filePath) {
    fail('missing required --file (or set TRIP_FILE)', 2);
  }
  if (!username) {
    fail('missing required --username (or set INIT_PARENT_USERNAME)', 2);
  }

  let tripData;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    tripData = JSON.parse(raw);
  } catch (err) {
    fail(`failed to read/parse ${filePath}: ${err.message}`, 1);
  }

  let timeMetrics;
  try {
    timeMetrics = parseTimeMetrics(args.time_metrics);
  } catch (err) {
    fail(err.message, 2);
  }

  const db = openDb();
  try {
    migrate(db);

    const user = findUserByUsername(db, username);
    if (!user) {
      fail(`user "${username}" not found; create one with \`npm run create-user\``, 1);
    }

    const result = importV1Trip(db, {
      tripData,
      timeMetrics,
      ownerId: user.id,
    });

    console.log(
      `[import-v1] imported trip "${buildTripName(tripData)}" for user "${username}" (id=${result.tripId})`
    );
    console.log(
      `[import-v1] counts: legs=${result.counts.legs}, stops=${result.counts.stops}, ` +
        `pois=${result.counts.pois}, choice_groups=${result.counts.choice_groups}, ` +
        `choices=${result.counts.choices}, time_references=${result.counts.time_references}`
    );
  } catch (err) {
    fail(err.message, 1);
  } finally {
    db.close();
  }
}

/** True when this file is the entry point (node server/scripts/import_v1_trip.js). */
function isCliMain() {
  const entry = process.argv[1];
  return Boolean(entry) && fileURLToPath(import.meta.url) === path.resolve(entry);
}

if (isCliMain()) {
  main();
}

