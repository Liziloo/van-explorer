import { ApiError } from '../app.js';
import {
  validateChoiceGroupInput,
  validateChoiceInput,
  validateTimeRefInput,
} from '../services/trip_validation.js';
import { assertTripOwner } from './trip_repository.js';

// --- Ownership helpers ---

function assertStopTripOwner(db, stopId, callerId) {
  const stop = db.prepare('SELECT * FROM stops WHERE id = ?').get(stopId);
  if (!stop) throw ApiError.notFound();
  const leg = db.prepare('SELECT trip_id FROM legs WHERE id = ?').get(stop.leg_id);
  if (!leg) throw ApiError.notFound();
  return assertTripOwner(db, leg.trip_id, callerId);
}

function assertGroupTripOwner(db, groupId, callerId) {
  const group = db.prepare('SELECT * FROM choice_groups WHERE id = ?').get(groupId);
  if (!group) throw ApiError.notFound();
  return assertStopTripOwner(db, group.stop_id, callerId);
}

function assertChoiceTripOwner(db, choiceId, callerId) {
  const choice = db.prepare('SELECT * FROM choices WHERE id = ?').get(choiceId);
  if (!choice) throw ApiError.notFound();
  return assertGroupTripOwner(db, choice.group_id, callerId);
}

// --- Choice Groups ---

export function listChoiceGroupsByStop(db, stopId) {
  return db.prepare('SELECT * FROM choice_groups WHERE stop_id = ? ORDER BY sort_order, id').all(stopId);
}

export function getChoiceGroup(db, groupId) {
  const group = db.prepare('SELECT * FROM choice_groups WHERE id = ?').get(groupId);
  if (!group) throw ApiError.notFound();
  return group;
}

export function createChoiceGroup(db, stopId, ownerId, data) {
  assertStopTripOwner(db, stopId, ownerId);
  const v = validateChoiceGroupInput(data);
  const info = db.prepare(
    'INSERT INTO choice_groups (stop_id, name, prompt_text, is_active, sort_order) VALUES (?, ?, ?, ?, ?)'
  ).run(stopId, v.name, v.prompt_text ?? null, v.is_active ?? 1, v.sort_order ?? 0);
  return db.prepare('SELECT * FROM choice_groups WHERE id = ?').get(info.lastInsertRowid);
}

export function updateChoiceGroup(db, groupId, ownerId, data) {
  assertGroupTripOwner(db, groupId, ownerId);
  const v = validateChoiceGroupInput(data, { partial: true });
  const sets = [];
  const params = [];
  for (const f of ['name', 'prompt_text', 'is_active', 'sort_order']) {
    if (v[f] !== undefined) { sets.push(`${f} = ?`); params.push(v[f]); }
  }
  if (sets.length === 0) return getChoiceGroup(db, groupId);
  params.push(groupId);
  db.prepare(`UPDATE choice_groups SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getChoiceGroup(db, groupId);
}

export function deleteChoiceGroup(db, groupId, ownerId) {
  assertGroupTripOwner(db, groupId, ownerId);
  db.prepare('DELETE FROM choice_groups WHERE id = ?').run(groupId);
}

// --- Choices ---

export function listChoicesByGroup(db, groupId) {
  return db.prepare('SELECT * FROM choices WHERE group_id = ? ORDER BY sort_order, id').all(groupId);
}

export function getChoice(db, choiceId) {
  const choice = db.prepare('SELECT * FROM choices WHERE id = ?').get(choiceId);
  if (!choice) throw ApiError.notFound();
  return choice;
}

export function createChoice(db, groupId, ownerId, data) {
  assertGroupTripOwner(db, groupId, ownerId);
  const v = validateChoiceInput(data);
  const info = db.prepare(
    'INSERT INTO choices (group_id, label, value, sort_order) VALUES (?, ?, ?, ?)'
  ).run(groupId, v.label, v.value ?? '', v.sort_order ?? 0);
  return db.prepare('SELECT * FROM choices WHERE id = ?').get(info.lastInsertRowid);
}

export function updateChoice(db, choiceId, ownerId, data) {
  assertChoiceTripOwner(db, choiceId, ownerId);
  const v = validateChoiceInput(data, { partial: true });
  const sets = [];
  const params = [];
  for (const f of ['label', 'value', 'sort_order']) {
    if (v[f] !== undefined) { sets.push(`${f} = ?`); params.push(v[f]); }
  }
  if (sets.length === 0) return getChoice(db, choiceId);
  params.push(choiceId);
  db.prepare(`UPDATE choices SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getChoice(db, choiceId);
}

export function deleteChoice(db, choiceId, ownerId) {
  assertChoiceTripOwner(db, choiceId, ownerId);
  db.prepare('DELETE FROM choices WHERE id = ?').run(choiceId);
}

// --- Time References ---

export function listTimeReferences(db, tripId = null) {
  if (tripId !== null) {
    return db.prepare(
      'SELECT * FROM time_references WHERE trip_id IS NULL OR trip_id = ? ORDER BY id'
    ).all(tripId);
  }
  return db.prepare('SELECT * FROM time_references WHERE trip_id IS NULL ORDER BY id').all();
}

export function getTimeReference(db, refId) {
  const ref = db.prepare('SELECT * FROM time_references WHERE id = ?').get(refId);
  if (!ref) throw ApiError.notFound();
  return ref;
}

export function createTimeReference(db, callerId, data) {
  const v = validateTimeRefInput(data);
  if (v.trip_id !== undefined && v.trip_id !== null) {
    assertTripOwner(db, v.trip_id, callerId);
  }
  const info = db.prepare(
    'INSERT INTO time_references (trip_id, name, minutes, icon) VALUES (?, ?, ?, ?)'
  ).run(v.trip_id ?? null, v.name, v.minutes, v.icon ?? '');
  return db.prepare('SELECT * FROM time_references WHERE id = ?').get(info.lastInsertRowid);
}

export function updateTimeReference(db, refId, callerId, data) {
  const existing = getTimeReference(db, refId);
  const v = validateTimeRefInput(data, { partial: true });
  const effectiveTripId = (v.trip_id !== undefined && v.trip_id !== null) ? v.trip_id : existing.trip_id;
  if (effectiveTripId !== null && effectiveTripId !== undefined) {
    assertTripOwner(db, effectiveTripId, callerId);
  }
  const sets = [];
  const params = [];
  for (const f of ['name', 'minutes', 'icon', 'trip_id']) {
    if (v[f] !== undefined) { sets.push(`${f} = ?`); params.push(v[f]); }
  }
  if (sets.length === 0) return existing;
  params.push(refId);
  db.prepare(`UPDATE time_references SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getTimeReference(db, refId);
}

export function deleteTimeReference(db, refId, callerId) {
  const ref = getTimeReference(db, refId);
  if (ref.trip_id !== null) {
    assertTripOwner(db, ref.trip_id, callerId);
  }
  db.prepare('DELETE FROM time_references WHERE id = ?').run(refId);
}

// --- Hydrated Trip ---

export function getHydratedTrip(db, tripId) {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
  if (!trip) throw ApiError.notFound();

  const legs = db.prepare('SELECT * FROM legs WHERE trip_id = ? ORDER BY sort_order, id').all(tripId);
  const allStopIds = [];
  const allChoiceIds = [];

  for (const leg of legs) {
    leg.stops = db.prepare('SELECT * FROM stops WHERE leg_id = ? ORDER BY sort_order, id').all(leg.id);
    for (const stop of leg.stops) {
      allStopIds.push(stop.id);
      stop.choice_groups = db.prepare('SELECT * FROM choice_groups WHERE stop_id = ? ORDER BY sort_order, id').all(stop.id);
      for (const group of stop.choice_groups) {
        group.choices = db.prepare('SELECT * FROM choices WHERE group_id = ? ORDER BY sort_order, id').all(group.id);
        for (const choice of group.choices) {
          allChoiceIds.push(choice.id);
        }
      }
    }
  }

  const pois = db.prepare('SELECT * FROM pois WHERE trip_id = ? ORDER BY sort_order, id').all(tripId);
  const allPoiIds = pois.map((p) => p.id);

  const images = [];
  if (allStopIds.length || allPoiIds.length || allChoiceIds.length) {
    const params = [...allStopIds, ...allStopIds, ...allStopIds, ...allPoiIds, ...allPoiIds, ...allPoiIds, ...allChoiceIds, ...allChoiceIds, ...allChoiceIds];
    const ph = (n) => Array(n).fill('?').join(',');
    const rows = db.prepare(
      `SELECT id, stop_id, poi_id, choice_id, ext_url, content_type, width, height
       FROM images
       WHERE stop_id IN (${ph(allStopIds.length)})
          OR poi_id IN (${ph(allPoiIds.length)})
          OR choice_id IN (${ph(allChoiceIds.length)})`
    ).all(...params);
    images.push(...rows);
  }

  const time_references = db.prepare(
    'SELECT * FROM time_references WHERE trip_id IS NULL OR trip_id = ? ORDER BY id'
  ).all(tripId);

  return { ...trip, legs, pois, images, time_references };
}

// --- Duplicate Trip ---

export function duplicateTrip(db, tripId, callerId, newName) {
  assertTripOwner(db, tripId, callerId);
  const ts = new Date().toISOString();

  return db.transaction(() => {
    const newTripInfo = db.prepare(
      'INSERT INTO trips (owner, name, description, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(callerId, newName, '', 0, ts, ts);
    const newTripId = newTripInfo.lastInsertRowid;

    const legs = db.prepare('SELECT * FROM legs WHERE trip_id = ? ORDER BY sort_order, id').all(tripId);
    const legIdMap = new Map();
    for (const leg of legs) {
      const info = db.prepare(
        'INSERT INTO legs (trip_id, name, sort_order) VALUES (?, ?, ?)'
      ).run(newTripId, leg.name, leg.sort_order);
      legIdMap.set(leg.id, info.lastInsertRowid);
    }

    const stopIdMap = new Map();
    for (const [oldLegId, newLegId] of legIdMap) {
      const stops = db.prepare('SELECT * FROM stops WHERE leg_id = ? ORDER BY sort_order, id').all(oldLegId);
      for (const stop of stops) {
        const info = db.prepare(
          'INSERT INTO stops (leg_id, name, lat, lng, city, county, state, stop_type, description, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(newLegId, stop.name, stop.lat, stop.lng, stop.city, stop.county, stop.state, stop.stop_type, stop.description, stop.sort_order);
        stopIdMap.set(stop.id, info.lastInsertRowid);
      }
    }

    const pois = db.prepare('SELECT * FROM pois WHERE trip_id = ? ORDER BY sort_order, id').all(tripId);
    for (const poi of pois) {
      const newLegId = poi.leg_id !== null ? legIdMap.get(poi.leg_id) ?? null : null;
      db.prepare(
        'INSERT INTO pois (trip_id, leg_id, name, lat, lng, description, category, trivia, unlock_radius_m, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(newTripId, newLegId, poi.name, poi.lat, poi.lng, poi.description, poi.category, poi.trivia, poi.unlock_radius_m, poi.sort_order);
    }

    const groupIdMap = new Map();
    for (const [oldStopId, newStopId] of stopIdMap) {
      const groups = db.prepare('SELECT * FROM choice_groups WHERE stop_id = ? ORDER BY sort_order, id').all(oldStopId);
      for (const group of groups) {
        const info = db.prepare(
          'INSERT INTO choice_groups (stop_id, name, prompt_text, is_active, sort_order) VALUES (?, ?, ?, ?, ?)'
        ).run(newStopId, group.name, group.prompt_text, group.is_active, group.sort_order);
        groupIdMap.set(group.id, info.lastInsertRowid);
      }
    }

    for (const [oldGroupId, newGroupId] of groupIdMap) {
      const choices = db.prepare('SELECT * FROM choices WHERE group_id = ? ORDER BY sort_order, id').all(oldGroupId);
      for (const choice of choices) {
        db.prepare(
          'INSERT INTO choices (group_id, label, value, sort_order) VALUES (?, ?, ?, ?)'
        ).run(newGroupId, choice.label, choice.value, choice.sort_order);
      }
    }

    const refs = db.prepare('SELECT * FROM time_references WHERE trip_id = ?').all(tripId);
    for (const ref of refs) {
      db.prepare(
        'INSERT INTO time_references (trip_id, name, minutes, icon) VALUES (?, ?, ?, ?)'
      ).run(newTripId, ref.name, ref.minutes, ref.icon);
    }

    return newTripId;
  })();
}