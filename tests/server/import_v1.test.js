import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from '../../server/db/connection.js';
import { migrate } from '../../server/db/migrate.js';
import { importV1Trip } from '../../server/scripts/import_v1_trip.js';
import { getHydratedTrip } from '../../server/repositories/trip_content_repository.js';

/**
 * Each test file gets its own :memory: database.
 * We open one shared instance for all tests in this file and close it at the end.
 */
let db;
let parentUserId;

before(() => {
  db = openDb(':memory:');
  migrate(db);
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (username, display_name, role, created_at) VALUES (?, ?, ?, ?)')
    .run('v1_import_parent', 'V1 Import Parent', 'parent', '2025-01-01T00:00:00Z');
  parentUserId = lastInsertRowid;
});

after(() => {
  db.close();
});

describe('importV1Trip', () => {
  it('imports data/sample-trip.json (no timeMetrics)', () => {
    const samplePath = fileURLToPath(new URL('../../data/sample-trip.json', import.meta.url));
    const tripData = JSON.parse(readFileSync(samplePath, 'utf8'));

    const { tripId, counts } = importV1Trip(db, {
      tripData,
      timeMetrics: undefined,
      ownerId: parentUserId,
    });

    assert.ok(tripId > 0, 'expected a numeric tripId to be returned');
    assert.deepEqual(counts, {
      legs: 1,
      stops: 2,
      pois: 2,
      choice_groups: 0,
      choices: 0,
      time_references: 1,
    });

    const trip = getHydratedTrip(db, tripId);
    assert.equal(trip.name, 'Sample Trip');

    assert.equal(trip.legs.length, 1);
    const [leg] = trip.legs;
    assert.equal(leg.stops.length, 2);
    assert.deepEqual(
      leg.stops.map((s) => s.name),
      ['Start Stop', 'End Stop']
    );
    for (const stop of leg.stops) {
      assert.deepEqual(stop.choice_groups, []);
    }

    assert.equal(trip.pois.length, 2);
    const poiByName = new Map(trip.pois.map((p) => [p.name, p]));
    assert.ok(poiByName.has('Big Ben'));
    assert.ok(poiByName.has('London Eye'));

    assert.equal(trip.time_references.length, 1);
    const bluey = trip.time_references.find((r) => r.name === 'Bluey');
    assert.ok(bluey, 'expected a time reference named "Bluey"');
    assert.equal(bluey.minutes, 8);
  });

  it('imports a rich v1 fixture (choice groups, POI leg linkage, timeMetrics)', () => {
    const tripData = {
      version: 1,
      trip: {
        id: 'trip-rich',
        name: 'Rich Trip',
        start: 's1',
        destination: 's3',
        legs: [
          { id: 'l1', startStopId: 's1', endStopId: 's2', poiIds: ['poi-major'] },
          { id: 'l2', startStopId: 's2', endStopId: 's3', poiIds: ['poi-default'] },
        ],
      },
      stops: [
        {
          id: 's1',
          name: 'Stop One',
          type: 'destination',
          location: { latitude: 51.5, longitude: -0.1 },
          choiceGroups: [
            {
              id: 'cg1',
              title: 'Snack time',
              prompt_text: 'What do you want to snack on?',
              is_active: 1,
              choices: [
                { id: 'c1', name: 'Apple', value: 'apple' },
                { id: 'c2', name: 'Crackers', value: 'crackers' },
              ],
            },
          ],
        },
        {
          id: 's2',
          name: 'Stop Two',
          type: 'destination',
          location: { latitude: 51.51, longitude: -0.11 },
          choiceGroups: [
            {
              id: 'cg2',
              title: 'Music',
              choices: [
                { id: 'c3', name: 'Rock', value: 'rock' },
                { id: 'c4', name: 'Pop', value: 'pop' },
              ],
            },
          ],
        },
        { id: 's3', name: 'Stop Three', type: 'destination', location: { latitude: 51.52, longitude: -0.12 } },
      ],
      pois: [
        {
          id: 'poi-major',
          name: 'Big Landmark',
          category: 'historical_site',
          importance: 'major',
          trivia: 'A very famous landmark.',
          location: { latitude: 51.501, longitude: -0.101 },
        },
        {
          id: 'poi-default',
          name: 'Regular POI',
          category: 'child_interest',
          location: { latitude: 51.511, longitude: -0.111 },
        },
      ],
      timeReferences: [],
    };

    const timeMetrics = {
      metrics: [{ label: 'Cars movie', durationInMinutes: 117 }],
    };

    const { tripId, counts } = importV1Trip(db, {
      tripData,
      timeMetrics,
      ownerId: parentUserId,
    });

    assert.ok(tripId > 0, 'expected a numeric tripId to be returned');
    assert.deepEqual(counts, {
      legs: 2,
      stops: 3,
      pois: 2,
      choice_groups: 2,
      choices: 4,
      time_references: 1,
    });

    const trip = getHydratedTrip(db, tripId);
    assert.equal(trip.name, 'Rich Trip');

    // Legs and stops
    assert.equal(trip.legs.length, 2);
    const [l1, l2] = trip.legs;
    const stopNames = [...l1.stops.map((s) => s.name), ...l2.stops.map((s) => s.name)];
    assert.deepEqual(stopNames, ['Stop One', 'Stop Two', 'Stop Three']);

    // Choice groups: one on Stop One, one on Stop Two, four choices total
    const stopByName = new Map([...l1.stops, ...l2.stops].map((s) => [s.name, s]));
    const stopOne = stopByName.get('Stop One');
    const stopTwo = stopByName.get('Stop Two');
    const stopThree = stopByName.get('Stop Three');

    assert.equal(stopOne.choice_groups.length, 1);
    const cg1 = stopOne.choice_groups[0];
    assert.equal(cg1.name, 'Snack time');
    assert.equal(cg1.prompt_text, 'What do you want to snack on?');
    assert.equal(cg1.is_active, 1);
    assert.equal(cg1.choices.length, 2);
    assert.deepEqual(cg1.choices.map((c) => c.label), ['Apple', 'Crackers']);
    assert.deepEqual(cg1.choices.map((c) => c.value), ['apple', 'crackers']);

    assert.equal(stopTwo.choice_groups.length, 1);
    const cg2 = stopTwo.choice_groups[0];
    assert.equal(cg2.name, 'Music');
    assert.equal(cg2.choices.length, 2);
    assert.deepEqual(cg2.choices.map((c) => c.label), ['Rock', 'Pop']);

    assert.deepEqual(stopThree.choice_groups, []);

    // POIs: importance 'major' → unlock_radius_m 15000, linked to leg l1;
    // default → 3000, linked to leg l2
    assert.equal(trip.pois.length, 2);
    const poiByName = new Map(trip.pois.map((p) => [p.name, p]));
    const majorPoi = poiByName.get('Big Landmark');
    const defaultPoi = poiByName.get('Regular POI');

    assert.equal(majorPoi.unlock_radius_m, 15000);
    assert.equal(majorPoi.trivia, 'A very famous landmark.');
    assert.equal(majorPoi.leg_id, l1.id);

    assert.equal(defaultPoi.unlock_radius_m, 3000);
    assert.equal(defaultPoi.leg_id, l2.id);

    // Time reference from timeMetrics (117 minutes)
    assert.equal(trip.time_references.length, 1);
    const cars = trip.time_references[0];
    assert.equal(cars.name, 'Cars movie');
    assert.equal(cars.minutes, 117);
  });
});

