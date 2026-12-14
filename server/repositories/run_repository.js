import { ApiError } from '../app.js';
import { assertTripOwner } from './trip_repository.js';

const now = () => new Date().toISOString();

// --- Runs ---

export function getRunById(db, runId) {
  const run = db.prepare('SELECT * FROM trip_runs WHERE id = ?').get(runId);
  if (!run) throw ApiError.notFound();
  return run;
}

/**
 * Start a new run from a trip definition: snapshot legs, stops, POIs, and
 * choice groups/choices into the run_* tables. Any existing active/paused
 * run for the trip is ended first. All writes happen in one transaction.
 */
export function createRunFromTrip(db, tripId, callerId, title) {
  const trip = assertTripOwner(db, tripId, callerId);
  const ts = now();

  return db.transaction(() => {
    // Only one live run at a time: end any existing active/paused runs.
    db.prepare(
      "UPDATE trip_runs SET status = 'ended', ended_at = ? WHERE trip_id = ? AND status IN ('active', 'paused')"
    ).run(ts, tripId);

    const info = db.prepare(
      "INSERT INTO trip_runs (trip_id, user_id, status, title, started_at, progress, route_ver) VALUES (?, ?, 'active', ?, ?, 0, 0)"
    ).run(tripId, callerId, title || trip.name, ts);
    const runId = Number(info.lastInsertRowid);

    const insertLeg = db.prepare(
      'INSERT INTO run_legs (run_id, def_id, name, sort_order) VALUES (?, ?, ?, ?)'
    );
    const insertStop = db.prepare(
      'INSERT INTO run_stops (description, run_id, leg_id, def_id, name, lat, lng, city, county, state, stop_type, image_id, sort_order, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'planned\')'
    );
    const insertPoi = db.prepare(
      'INSERT INTO run_pois (description, category, run_id, def_id, leg_id, name, lat, lng, trivia, unlock_radius_m, image_id, sort_order, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'hidden\')'
    );
    const insertGroup = db.prepare(
      'INSERT INTO run_choice_groups (run_id, stop_id, def_id, name, prompt_text, is_active) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const insertChoice = db.prepare(
      'INSERT INTO run_choices (run_id, group_id, def_id, label, image_id) VALUES (?, ?, ?, ?, ?)'
    );
    const insertState = db.prepare(
      "INSERT INTO run_choice_states (run_id, group_id, status) VALUES (?, ?, 'available')"
    );
    const imageFor = db.prepare('SELECT id FROM images WHERE stop_id = ? OR poi_id = ? OR choice_id = ? LIMIT 1');

    // Legs -> run_legs, stops -> run_stops (choice groups ride on stops).
    for (const leg of db.prepare('SELECT * FROM legs WHERE trip_id = ? ORDER BY sort_order, id').all(tripId)) {
      const runLegId = Number(insertLeg.run(runId, leg.id, leg.name, leg.sort_order).lastInsertRowid);

      for (const stop of db.prepare('SELECT * FROM stops WHERE leg_id = ? ORDER BY sort_order, id').all(leg.id)) {
        const runStopId = Number(insertStop.run(
          stop.description, runId, runLegId, stop.id, stop.name,
          stop.lat, stop.lng, stop.city, stop.county, stop.state, stop.stop_type,
          imageFor.get(stop.id, null, null)?.id ?? null, stop.sort_order,
        ).lastInsertRowid);

        for (const group of db.prepare('SELECT * FROM choice_groups WHERE stop_id = ? ORDER BY sort_order, id').all(stop.id)) {
          const runGroupId = Number(insertGroup.run(
            runId, runStopId, group.id, group.name, group.prompt_text, group.is_active,
          ).lastInsertRowid);

          for (const choice of db.prepare('SELECT * FROM choices WHERE group_id = ? ORDER BY sort_order, id').all(group.id)) {
            insertChoice.run(runId, runGroupId, choice.id, choice.label, imageFor.get(null, null, choice.id)?.id ?? null);
          }
          insertState.run(runId, runGroupId);
        }
      }
    }

    // POIs -> run_pois (leg ids remapped to run_legs; trip-level POIs keep leg_id NULL).
    const legMap = db.prepare('SELECT id, def_id FROM run_legs WHERE run_id = ?').all(runId);
    const runLegByDef = new Map(legMap.map((l) => [l.def_id, l.id]));
    for (const poi of db.prepare('SELECT * FROM pois WHERE trip_id = ? ORDER BY sort_order, id').all(tripId)) {
      insertPoi.run(
        poi.description, poi.category, runId, poi.id,
        poi.leg_id !== null ? runLegByDef.get(poi.leg_id) ?? null : null,
        poi.name, poi.lat, poi.lng, poi.trivia, poi.unlock_radius_m,
        imageFor.get(null, poi.id, null)?.id ?? null, poi.sort_order,
      );
    }

    return runId;
  })();
}