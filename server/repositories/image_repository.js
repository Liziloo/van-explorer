import { ApiError } from '../app.js';
import { assertTripOwner } from './trip_repository.js';

const now = () => new Date().toISOString();

// --- Target ownership ---

function assertStopTripOwner(db, stopId, callerId) {
  const stop = db.prepare('SELECT * FROM stops WHERE id = ?').get(stopId);
  if (!stop) throw ApiError.notFound();
  const leg = db.prepare('SELECT trip_id FROM legs WHERE id = ?').get(stop.leg_id);
  return assertTripOwner(db, leg.trip_id, callerId);
}

function assertChoiceTripOwner(db, choiceId, callerId) {
  const choice = db.prepare('SELECT * FROM choices WHERE id = ?').get(choiceId);
  if (!choice) throw ApiError.notFound();
  const group = db.prepare('SELECT * FROM choice_groups WHERE id = ?').get(choice.group_id);
  if (!group) throw ApiError.notFound();
  return assertStopTripOwner(db, group.stop_id, callerId);
}

export function assertImageTargetOwner(db, callerId, { stop_id, poi_id, choice_id }) {
  const provided = [stop_id, poi_id, choice_id].filter((v) => v != null);
  if (provided.length > 1) throw ApiError.badRequest('target', 'exactly one of stop_id, poi_id, choice_id may be set');
  if (provided.length === 0) throw ApiError.badRequest('target', 'exactly one of stop_id, poi_id, choice_id must be set');
  if (stop_id != null) return assertStopTripOwner(db, stop_id, callerId);
  if (poi_id != null) {
    const poi = db.prepare('SELECT * FROM pois WHERE id = ?').get(poi_id);
    if (!poi) throw ApiError.notFound();
    return assertTripOwner(db, poi.trip_id, callerId);
  }
  return assertChoiceTripOwner(db, choice_id, callerId);
}

// --- Images ---

export function insertImage(db, row) {
  const ts = now();
  const info = db.prepare(
    'INSERT INTO images (owner, stop_id, poi_id, choice_id, file, web, thumb, ext_url, content_type, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(row.owner, row.stop_id ?? null, row.poi_id ?? null, row.choice_id ?? null, row.file, row.web ?? null, row.thumb ?? null, row.ext_url ?? null, row.content_type, row.width, row.height, ts);
  return db.prepare('SELECT * FROM images WHERE id = ?').get(info.lastInsertRowid);
}

export function getImageById(db, id) {
  return db.prepare('SELECT * FROM images WHERE id = ?').get(id) ?? null;
}

export function deleteImageById(db, id, callerId) {
  const img = db.prepare('SELECT * FROM images WHERE id = ?').get(id);
  if (!img) throw ApiError.notFound();
  if (img.owner !== callerId) throw ApiError.forbidden('owner');
  db.prepare('DELETE FROM images WHERE id = ?').run(id);
  return img;
}
