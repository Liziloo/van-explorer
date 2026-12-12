import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sample = require('../../data/sample-trip.json');

import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { importV1Trip } from '../../server/scripts/import_v1_trip.js';
import { getHydratedTrip } from '../../server/repositories/trip_content_repository.js';

/**
 * Shared :memory: database for all import tests in this file.
 * A single parent user (owner) is the target of every import.
 */
let db;
let ownerId;

before(() => {
  db = openDb(':memory:');
  migrate(db);

  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO users (username, display_name, role, created_at)
       VALUES (?, ?, ?, ?)`
    )
    .run('parent', 'Parent', 'parent', '2026-08-21T00:00:00Z');
  ownerId = lastInsertRowid;
});

after(() => {
  db?.close();
});

/**
 * Build the "rich" v1 fixture described by the task: it carries
 * `choiceGroups` on stops, `trivia` on POIs, and — unlike the sample file —
 * omits `timeReferences` (so time references must come from the optional
 * `timeMetrics` import argument).
 */
const richTrip = {
  version: 1,
  trip: {
    id: 'rich-001',
    name: 'Rich Trip',
    start: 's1',
    destination: 's2',
    legs: [
      { id: 'l1', startStopId: 's1', endStopId: 's2' },
      { id: 'l2', startStopId: 's2', endStopId: 's3' }
    ]
  },
  stops: [
    {
      id: 's1',
      name: 'Alpha',
      type: 'destination',
      location: { latitude: 51.5, longitude: -0.09 },
      choiceGroups: [
        {
          id: 'cg1',
          title: 'Dinner',
          prompt_text: 'What would you like for dinner?',
          is_active: 1,
          choices: [
            { id: 'c1', name: 'Pizza', value: 'pizza' },
            { id: 'c2', name: 'Burger', value: 'burger' }
          ]
        },
        {
          id: 'cg2',
          title: 'Snack',
          is_active: 0,
          choices: [
            { id: 'c3', name: 'Fries', value: 'fries' }
          ]
        }
      ]
    },
    {
      id: 's2',
      name: 'Beta',
      type: 'break',
      location: { latitude: 51.51, longitude: -0.1 },
      choiceGroups: [
        {
          id: 'cg3',
          title: 'Play',
          choices: [
            { id: 'c4', name: 'Swing', value: 'swing' }
          ]
        }
      ]
    },
    {
      id: 's3',
      name: 'Gamma',
      type: 'destination',
      location: { latitude: 51.52, longitude: -0.11 }
    }
  ],
  pois: [
    {
      id: 'p1',
      name: 'Bridge',
      category: 'historical_site',
      importance: 'major',
      trivia: 'It is old',
      location: { latitude: 10, longitude: 20 }
    },
    {
      id: 'p2',
      name: 'Park',
      category: 'child_interest',
      legId: 1,
      location: { latitude: 11, longitude: 21 }
    }
  ]
};

describe('importV1Trip', () => {
  test('imports the sample trip and hydrates the expected tree', () => {
    const result = importV1Trip(db, {
      tripData: sample,
      timeMetrics: { total: 300, rest: 120 },
      ownerId
    });

    // Sample file: 1 leg, 2 stops, 2 pois, 0 choice groups, 0 choices.
    // timeMetrics adds 2 time references.
    assert.equal(result.tripId, 1);
    assert.deepEqual(result.counts, {
      legs: 1,
      stops: 2,
      pois: 2,
      choice_groups: 0,
      choices: 0,
      time_references: 2
    });

    const trip = getHydratedTrip(db, result.tripId);
    assert.ok(trip, 'hydrated trip should exist');
    assert.equal(trip.name, 'Sample Trip');

    assert.equal(trip.legs.length, 1, 'one leg');
    assert.equal(trip.legs[0].name, 'Leg 1');

    // Both stops land on the single leg (index 0 → leg 0).
    const allStops = trip.legs.flatMap((leg) => leg.stops);
    assert.equal(allStops.length, 2, 'two stops');
    const stopNames = allStops.map((s) => s.name).sort();
    assert.deepEqual(stopNames, ['End Stop', 'Start Stop']);

    // POIs: both belong to the trip (no legId in the fixture).
    assert.equal(trip.pois.length, 2, 'two pois');
    const poiNames = trip.pois.map((p) => p.name).sort();
    assert.deepEqual(poiNames, ['Big Ben', 'London Eye']);

    // Sample POIs carry no `importance: 'major'` → default 3000 m radius.
    assert.ok(
      trip.pois.every((p) => p.unlock_radius_m === 3000),
      'sample pois should use the default 3000 m unlock radius'
    );

    // Time references come from the timeMetrics argument (not the fixture's
    // timeReferences array, which the importer ignores).
    assert.equal(trip.time_references.length, 2, 'two time references');
    const totalRef = trip.time_references.find((r) => r.name === 'total');
    const restRef = trip.time_references.find((r) => r.name === 'rest');
    assert.ok(totalRef, 'should have a "total" time reference');
    assert.equal(totalRef.minutes, 5, '300 seconds → 5 minutes');
    assert.ok(restRef, 'should have a "rest" time reference');
    assert.equal(restRef.minutes, 2, '120 seconds → 2 minutes');
  });

  test('imports a rich v1 trip with choiceGroups, trivia, and timeMetrics', () => {
    const result = importV1Trip(db, {
      tripData: richTrip,
      timeMetrics: { total: 3600, rest: 600 },
      ownerId
    });

    assert.equal(result.tripId, 2, 'second imported trip gets id 2');
    assert.deepEqual(result.counts, {
      legs: 2,
      stops: 3,
      pois: 2,
      choice_groups: 3,
      choices: 5,
      time_references: 2
    });

    const trip = getHydratedTrip(db, result.tripId);
    assert.ok(trip, 'hydrated rich trip should exist');
    assert.equal(trip.name, 'Rich Trip');

    // --- Legs: two defaulted-name legs (fixture legs have no name/label). ---
    assert.equal(trip.legs.length, 2, 'two legs');
    assert.deepEqual(trip.legs.map((l) => l.name), ['Leg 1', 'Leg 2']);

    // --- Stops: 3 stops distributed across legs by index. -------------------
    const allStops = trip.legs.flatMap((leg) => leg.stops);
    assert.equal(allStops.length, 3, 'three stops');
    const stopByName = Object.fromEntries(allStops.map((s) => [s.name, s]));
    assert.ok(stopByName['Alpha'], 'Alpha stop present');
    assert.ok(stopByName['Beta'], 'Beta stop present');
    assert.ok(stopByName['Gamma'], 'Gamma stop present');

    // --- Choice groups: 3 total across stops. -------------------------------
    const allGroups = allStops.flatMap((s) => s.choice_groups);
    assert.equal(allGroups.length, 3, 'three choice groups');
    const groupNames = allGroups.map((g) => g.name).sort();
    assert.deepEqual(groupNames, ['Dinner', 'Play', 'Snack']);

    const dinner = allGroups.find((g) => g.name === 'Dinner');
    assert.equal(dinner.prompt_text, 'What would you like for dinner?');
    assert.equal(dinner.is_active, 1);
    const snack = allGroups.find((g) => g.name === 'Snack');
    assert.equal(snack.is_active, 0);

    // --- Choices: 5 total (Dinner:2, Snack:1, Play:1). ----------------------
    const allChoices = allGroups.flatMap((g) => g.choices);
    assert.equal(allChoices.length, 5, 'five choices');
    const dinnerChoices = dinner.choices.map((c) => c.label).sort();
    assert.deepEqual(dinnerChoices, ['Burger', 'Pizza']);
    assert.equal(snack.choices.length, 1, 'Snack has one choice');
    assert.equal(snack.choices[0].label, 'Fries');
    assert.equal(snack.choices[0].value, 'fries');

    // --- POIs: one major (15000 m) and one default (3000 m). ----------------
    assert.equal(trip.pois.length, 2, 'two pois');
    const bridge = trip.pois.find((p) => p.name === 'Bridge');
    const park = trip.pois.find((p) => p.name === 'Park');
    assert.ok(bridge, 'Bridge poi present');
    assert.ok(park, 'Park poi present');
    assert.equal(bridge.unlock_radius_m, 15000, 'major POI → 15000 m radius');
    assert.equal(park.unlock_radius_m, 3000, 'default POI → 3000 m radius');
    assert.equal(bridge.trivia, 'It is old', 'trivia preserved from fixture');
    assert.equal(park.leg_id, trip.legs[1].id, 'Park linked to leg index 1');

    // --- Time references from timeMetrics (fixture has none). ---------------
    assert.equal(trip.time_references.length, 2, 'two time references');
    const total = trip.time_references.find((r) => r.name === 'total');
    const rest = trip.time_references.find((r) => r.name === 'rest');
    assert.equal(total.minutes, 60, '3600 seconds → 60 minutes');
    assert.equal(rest.minutes, 10, '600 seconds → 10 minutes');
    assert.equal(total.icon, 'clock');
    assert.equal(rest.icon, 'clock');
  });
});