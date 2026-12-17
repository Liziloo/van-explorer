import { ApiError } from '../app.js';
import { validateTripInput, validateLegInput, validateStopInput, validatePoiInput } from '../services/trip_validation.js';

const now = () => new Date().toISOString();

// --- Ownership ---

export function assertTripOwner(db, tripId, callerId) {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
  if (!trip) throw ApiError.notFound();
  if (trip.owner !== callerId) throw ApiError.forbidden('owner');
  return trip;
}

// --- Trips ---

export function listTrips(db) {
  return db.prepare('SELECT * FROM trips ORDER BY sort_order, id').all();
}

export function getTripById(db, tripId) {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
  if (!trip) throw ApiError.notFound();
  return trip;
}

export function createTrip(db, ownerId, data) {
  const v = validateTripInput(data);
  const ts = now();
  const info = db.prepare(
    'INSERT INTO trips (owner, name, description, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(ownerId, v.name, v.description, v.sort_order, ts, ts);
  return db.prepare('SELECT * FROM trips WHERE id = ?').get(info.lastInsertRowid);
}

export function updateTrip(db, tripId, ownerId, data) {
  assertTripOwner(db, tripId, ownerId);
  const v = validateTripInput(data, { partial: true });
  const sets = [];
  const params = [];
  if (v.name !== undefined) { sets.push('name = ?'); params.push(v.name); }
  if (v.description !== undefined) { sets.push('description = ?'); params.push(v.description); }
  if (v.sort_order !== undefined) { sets.push('sort_order = ?'); params.push(v.sort_order); }
  if (sets.length === 0) return getTripById(db, tripId);
  sets.push('updated_at = ?');
  params.push(now(), tripId);
  db.prepare(`UPDATE trips SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getTripById(db, tripId);
}

export function deleteTrip(db, tripId, ownerId) {
  assertTripOwner(db, tripId, ownerId);
  db.prepare('DELETE FROM trips WHERE id = ?').run(tripId);
}

// --- Legs ---

function assertLegTripOwner(db, legId, callerId) {
  const leg = db.prepare('SELECT * FROM legs WHERE id = ?').get(legId);
  if (!leg) throw ApiError.notFound();
  return assertTripOwner(db, leg.trip_id, callerId);
}

export function listLegsByTrip(db, tripId) {
  return db.prepare('SELECT * FROM legs WHERE trip_id = ? ORDER BY sort_order, id').all(tripId);
}

export function createLeg(db, tripId, ownerId, data) {
  assertTripOwner(db, tripId, ownerId);
  const v = validateLegInput(data);
  const info = db.prepare(
    'INSERT INTO legs (trip_id, name, sort_order) VALUES (?, ?, ?)'
  ).run(tripId, v.name, v.sort_order ?? 0);
  return db.prepare('SELECT * FROM legs WHERE id = ?').get(info.lastInsertRowid);
}

export function updateLeg(db, legId, ownerId, data) {
  assertLegTripOwner(db, legId, ownerId);
  const v = validateLegInput(data, { partial: true });
  const sets = [];
  const params = [];
  if (v.name !== undefined) { sets.push('name = ?'); params.push(v.name); }
  if (v.sort_order !== undefined) { sets.push('sort_order = ?'); params.push(v.sort_order); }
  if (sets.length === 0) return db.prepare('SELECT * FROM legs WHERE id = ?').get(legId);
  params.push(legId);
  db.prepare(`UPDATE legs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return db.prepare('SELECT * FROM legs WHERE id = ?').get(legId);
}

export function deleteLeg(db, legId, ownerId) {
  assertLegTripOwner(db, legId, ownerId);
  db.prepare('DELETE FROM legs WHERE id = ?').run(legId);
}

// --- Stops ---

function assertStopTripOwner(db, stopId, callerId) {
  const stop = db.prepare('SELECT * FROM stops WHERE id = ?').get(stopId);
  if (!stop) throw ApiError.notFound();
  const leg = db.prepare('SELECT trip_id FROM legs WHERE id = ?').get(stop.leg_id);
  return assertTripOwner(db, leg.trip_id, callerId);
}

export function listStopsByLeg(db, legId) {
  return db.prepare('SELECT * FROM stops WHERE leg_id = ? ORDER BY sort_order, id').all(legId);
}

export function createStop(db, legId, ownerId, data) {
  const leg = db.prepare('SELECT * FROM legs WHERE id = ?').get(legId);
  if (!leg) throw ApiError.notFound();
  assertTripOwner(db, leg.trip_id, ownerId);
  const v = validateStopInput(data);
  const nextOrder = v.sort_order === undefined
    ? db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM stops WHERE leg_id = ?').get(legId).n
    : v.sort_order;
  const info = db.prepare(
    'INSERT INTO stops (leg_id, name, lat, lng, city, county, state, stop_type, description, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(legId, v.name, v.lat, v.lng, v.city ?? null, v.county ?? null, v.state ?? null, v.stop_type ?? null, v.description, v.sort_order ?? nextOrder);
  return db.prepare('SELECT * FROM stops WHERE id = ?').get(info.lastInsertRowid);
}

export function updateStop(db, stopId, ownerId, data) {
  assertStopTripOwner(db, stopId, ownerId);
  const v = validateStopInput(data, { partial: true });
  const fields = ['name', 'lat', 'lng', 'city', 'county', 'state', 'stop_type', 'description', 'sort_order'];
  const sets = [];
  const params = [];
  for (const f of fields) {
    if (v[f] !== undefined) { sets.push(`${f} = ?`); params.push(v[f]); }
  }
  if (sets.length === 0) return db.prepare('SELECT * FROM stops WHERE id = ?').get(stopId);
  params.push(stopId);
  db.prepare(`UPDATE stops SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return db.prepare('SELECT * FROM stops WHERE id = ?').get(stopId);
}

export function deleteStop(db, stopId, ownerId) {
  assertStopTripOwner(db, stopId, ownerId);
  db.prepare('DELETE FROM stops WHERE id = ?').run(stopId);
}

// --- POIs ---

function assertPoiTripOwner(db, poiId, callerId) {
  const poi = db.prepare('SELECT * FROM pois WHERE id = ?').get(poiId);
  if (!poi) throw ApiError.notFound();
  return assertTripOwner(db, poi.trip_id, callerId);
}

function verifyLegBelongsToTrip(db, legId, tripId) {
  const leg = db.prepare('SELECT * FROM legs WHERE id = ?').get(legId);
  if (!leg || leg.trip_id !== tripId) throw ApiError.badRequest('leg_id', 'leg_id does not belong to this trip');
}

export function listPoisByLeg(db, legId) {
  return db.prepare('SELECT * FROM pois WHERE leg_id = ? ORDER BY sort_order, id').all(legId);
}

export function listPoisByTrip(db, tripId) {
  return db.prepare('SELECT * FROM pois WHERE trip_id = ? ORDER BY sort_order, id').all(tripId);
}

export function createPoi(db, tripId, ownerId, data) {
  assertTripOwner(db, tripId, ownerId);
  const v = validatePoiInput(data);
  if (v.leg_id !== undefined && v.leg_id !== null) verifyLegBelongsToTrip(db, v.leg_id, tripId);
  const info = db.prepare(
    'INSERT INTO pois (trip_id, leg_id, name, lat, lng, description, category, trivia, unlock_radius_m, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(tripId, v.leg_id ?? null, v.name, v.lat, v.lng, v.description, v.category, v.trivia ?? null, v.unlock_radius_m, v.sort_order ?? 0);
  return db.prepare('SELECT * FROM pois WHERE id = ?').get(info.lastInsertRowid);
}

export function updatePoi(db, poiId, ownerId, data) {
  const trip = assertPoiTripOwner(db, poiId, ownerId);
  const v = validatePoiInput(data, { partial: true });
  if (v.leg_id !== undefined && v.leg_id !== null) verifyLegBelongsToTrip(db, v.leg_id, trip.id);
  const fields = ['name', 'lat', 'lng', 'description', 'category', 'trivia', 'leg_id', 'unlock_radius_m', 'sort_order'];
  const sets = [];
  const params = [];
  for (const f of fields) {
    if (v[f] !== undefined) { sets.push(`${f} = ?`); params.push(v[f]); }
  }
  if (sets.length === 0) return db.prepare('SELECT * FROM pois WHERE id = ?').get(poiId);
  params.push(poiId);
  db.prepare(`UPDATE pois SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return db.prepare('SELECT * FROM pois WHERE id = ?').get(poiId);
}

export function deletePoi(db, poiId, ownerId) {
  assertPoiTripOwner(db, poiId, ownerId);
  db.prepare('DELETE FROM pois WHERE id = ?').run(poiId);
}