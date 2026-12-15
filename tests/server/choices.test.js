/**
 * choices.test.js
 *
 * node:test + node:assert/strict + supertest tests for the choice
 * selection / response routes (server/routes/run_routes.js) backed by
 * server/services/choice_service.js:
 *   - child POST .../select (status → 'selected')
 *   - idempotent replay with the same client_mutation_id
 *   - GET /api/runs/active reflecting the selection
 *   - child 403 on .../respond
 *   - parent POST .../respond (status → 'responded')
 *   - invalid group/choice → 404 / 400
 *
 * Run:  npm test  (or  node --test tests/server/choices.test.js)
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.AUTH_MODE = 'local';

const { migrate } = await import('../../server/db/migrate.js');
const { createUser, login } = await import('../../server/services/auth_service.js');
const { createTrip, createLeg, createStop } = await import('../../server/repositories/trip_repository.js');
const { createChoiceGroup, createChoice } = await import('../../server/repositories/trip_content_repository.js');
const { createApp } = await import('../../server/app.js');

let db;
let app;
let parentToken;
let childToken;
let tripId;
let runId;
let runGroupId;
let runChoiceId;
let ownerId;

before(async () => {
  db = new Database(':memory:');
  migrate(db);
  app = createApp({ db });

  createUser(db, { username: 'parent1', displayName: 'Parent One', role: 'parent', password: 'pw-p1' });
  createUser(db, { username: 'child1', displayName: 'Child One', role: 'child', password: 'pw-c1' });

  parentToken = login(db, 'parent1', 'pw-p1').token;
  childToken = login(db, 'child1', 'pw-c1').token;

  // Seed a trip tree with one stop that carries a choice group and two
  // choices (createTrip/createLeg/createStop/createChoiceGroup/createChoice).
  ownerId = db.prepare("SELECT id FROM users WHERE username = 'parent1'").get().id;
  const trip = createTrip(db, ownerId, { name: 'Choice Trip' });
  tripId = trip.id;
  const leg = createLeg(db, tripId, ownerId, { name: 'Leg A', sort_order: 0 });
  const stop = createStop(db, leg.id, ownerId, { name: 'Stop A', lat: 40.0, lng: -74.0 });
  const group = createChoiceGroup(db, stop.id, ownerId, { name: 'Snack?', prompt_text: 'What do you want?' });
  createChoice(db, group.id, ownerId, { label: 'Pretzels', sort_order: 0 });
  createChoice(db, group.id, ownerId, { label: 'Cookies', sort_order: 1 });

  // Parent starts the run via HTTP (POST /api/trips/:id/runs -> 201); this
  // snapshots the choice group/choices into run_choice_groups / run_choices.
  const res = await request(app)
    .post(`/api/trips/${tripId}/runs`)
    .set('Authorization', `Bearer ${parentToken}`)
    .send({ title: 'Run One' });
  assert.equal(res.status, 201, res.text);
  runId = res.body.run_id;

  runGroupId = db.prepare('SELECT id FROM run_choice_groups WHERE run_id = ?').get(runId).id;
  const [runChoice] = db.prepare('SELECT id FROM run_choices WHERE run_id = ? ORDER BY id').all(runId);
  runChoiceId = runChoice.id;
});

after(() => {
  db?.close();
});

describe('choice selection and response', () => {
  it('child selects a choice (201, status === selected)', async () => {
    const res = await request(app)
      .post(`/api/runs/${runId}/choice-groups/${runGroupId}/select`)
      .set('Authorization', `Bearer ${childToken}`)
      .send({ run_choice_id: runChoiceId, client_mutation_id: 'cm-choice-1' });
    assert.equal(res.status, 201, res.text);
    assert.equal(res.body.status, 'selected');
    assert.equal(res.body.selected_choice_id, runChoiceId);
    assert.equal(res.body.client_mutation_id, 'cm-choice-1');
    assert.ok(res.body.selected_at, 'selected_at timestamp set');
  });

  it('replay with the same client_mutation_id is idempotent (200, same row)', async () => {
    const body = { run_choice_id: runChoiceId, client_mutation_id: 'cm-choice-1' };

    const replay = await request(app)
      .post(`/api/runs/${runId}/choice-groups/${runGroupId}/select`)
      .set('Authorization', `Bearer ${childToken}`)
      .send(body);
    assert.equal(replay.status, 200, replay.text);
    assert.equal(replay.body.status, 'selected');
    assert.equal(replay.body.selected_choice_id, runChoiceId);
    assert.equal(replay.body.client_mutation_id, 'cm-choice-1');

    const rows = db.prepare('SELECT id FROM run_choice_states WHERE client_mutation_id = ?').all('cm-choice-1');
    assert.equal(rows.length, 1, 'exactly one state row for the mutation id');
  });

  it('GET /api/runs/active reflects the selection (status === selected)', async () => {
    const res = await request(app)
      .get('/api/runs/active')
      .set('Authorization', `Bearer ${childToken}`);
    assert.equal(res.status, 200, res.text);
    const state = res.body.choice_states.find((s) => s.group_id === runGroupId);
    assert.ok(state, 'choice state row present');
    assert.equal(state.status, 'selected');
    assert.equal(state.selected_choice_id, runChoiceId);
  });

  it('child is forbidden from responding (403)', async () => {
    const res = await request(app)
      .post(`/api/runs/${runId}/choice-groups/${runGroupId}/respond`)
      .set('Authorization', `Bearer ${childToken}`)
      .send({ response: 'Great choice!' });
    assert.equal(res.status, 403);
  });

  it('parent responds to the selection (status === responded)', async () => {
    const res = await request(app)
      .post(`/api/runs/${runId}/choice-groups/${runGroupId}/respond`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ response: 'Great choice!' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.status, 'responded');
    assert.equal(res.body.response, 'Great choice!');
    assert.ok(res.body.responded_at, 'responded_at timestamp set');
  });

  it('invalid group id -> 404', async () => {
    const res = await request(app)
      .post(`/api/runs/${runId}/choice-groups/9999/select`)
      .set('Authorization', `Bearer ${childToken}`)
      .send({ run_choice_id: runChoiceId, client_mutation_id: 'cm-choice-404' });
    assert.equal(res.status, 404);
  });

  it('choice not in the group -> 400', async () => {
    // Build a second group (with its own run-side snapshot rows) and try to
    // select the first group's run choice against it.
    const legId = db.prepare('SELECT id FROM legs WHERE trip_id = ?').get(tripId).id;
    const stop2 = createStop(db, legId, ownerId, { name: 'Stop B', lat: 40.2, lng: -74.2 });
    const group2 = createChoiceGroup(db, stop2.id, ownerId, { name: 'Drink?', prompt_text: 'Soda or juice?' });
    const otherChoice = createChoice(db, group2.id, ownerId, { label: 'Soda' });

    const runStop = db.prepare('SELECT id FROM run_stops WHERE run_id = ? ORDER BY id').all(runId)[0];
    const g = db.prepare(
      'INSERT INTO run_choice_groups (run_id, stop_id, def_id, name, prompt_text, is_active) VALUES (?, ?, ?, ?, ?, 1)'
    ).run(runId, runStop.id, group2.id, group2.name, group2.prompt_text);
    const otherRunGroupId = Number(g.lastInsertRowid);
    db.prepare('INSERT INTO run_choice_states (run_id, group_id, status) VALUES (?, ?, \'available\')').run(runId, otherRunGroupId);
    const c = db.prepare(
      'INSERT INTO run_choices (run_id, group_id, def_id, label, image_id) VALUES (?, ?, ?, ?, NULL)'
    ).run(runId, otherRunGroupId, otherChoice.id, otherChoice.label);
    const otherRunChoiceId = Number(c.lastInsertRowid);

    const res = await request(app)
      .post(`/api/runs/${runId}/choice-groups/${otherRunGroupId}/select`)
      .set('Authorization', `Bearer ${childToken}`)
      .send({ run_choice_id: runChoiceId, client_mutation_id: 'cm-choice-400' });
    assert.equal(res.status, 400);
    assert.equal(res.body.field, 'run_choice_id');
    assert.ok(otherRunChoiceId, 'second run choice exists');
  });
});

