// tests/client/location_service_v2.test.js — location_service v2 behaviour:
// coarse-fix acceptance, stale-fix rejection, dead-reckoning timeout cap,
// and reconcileWithGpsFix when real GPS recovers.
//
// Constants under test (src/services/location_service.js):
//   MAX_ACCEPTABLE_ACCURACY_M = 10000   (accuracy > this is rejected)
//   DEFAULT_MAX_STALE_MS      = 120000  (age > this is rejected; option maxStaleMs)
//   DEFAULT_MAX_DURATION_MS   = 300000  (dead reckoning stops; option maxDurationMs)
//   dead-reckoning interval   = max(50, 2000 / speedMultiplier) ms (default 200 ms)
//
// No real geolocation or wall-clock waiting: navigator.geolocation is mocked
// (callbacks captured and driven by hand) and timers/Date are mocked with
// node:test mock.timers. Timestamps for real-tracking tests use Date.now()
// so the service's staleness check sees fresh fixes.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  startRealTracking,
  startTracking,
  reconcileWithGpsFix,
  getLastKnownPosition,
  setLastKnownPosition,
} from '../../src/services/location_service.js';

const MAX_ACCURACY_M = 10_000;
const DEFAULT_MAX_STALE_MS = 120_000;
const T0 = 1_700_000_000_000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let savedNavigatorDescriptor;
let navigatorSaved = false;

function installGeolocation(implementation) {
  // Capture the pristine descriptor only once: a test that installs the mock
  // repeatedly must still restore the original navigator, not a prior mock.
  if (!navigatorSaved) {
    savedNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    navigatorSaved = true;
  }
  Object.defineProperty(globalThis, 'navigator', {
    value: { geolocation: implementation },
    configurable: true,
    writable: true,
  });
}

function restoreGeolocation() {
  if (savedNavigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', savedNavigatorDescriptor);
  } else {
    delete globalThis.navigator;
  }
  savedNavigatorDescriptor = undefined;
  navigatorSaved = false;
}

/**
 * Mock navigator.geolocation as a manually driven watchPosition:
 * `emit(position)` invokes the success callback startRealTracking registered,
 * `emitError(err)` invokes its error callback. Records clearWatch calls and
 * the options object handed to watchPosition.
 */
function mockWatchGeolocation() {
  const mock = {
    successCb: null,
    errorCb: null,
    watchOptions: null,
    clearedWatchIds: [],
    emit(position) {
      assert.ok(mock.successCb, 'watchPosition success callback was registered');
      mock.successCb(position);
    },
    emitError(error) {
      assert.ok(mock.errorCb, 'watchPosition error callback was registered');
      mock.errorCb(error);
    },
  };
  installGeolocation({
    watchPosition(success, error, options) {
      mock.successCb = success;
      mock.errorCb = error;
      mock.watchOptions = options;
      return 42;
    },
    clearWatch(watchId) {
      mock.clearedWatchIds.push(watchId);
    },
  });
  return mock;
}

const fix = ({ latitude = 39.0, longitude = -84.5, accuracy = 50, timestamp = Date.now() } = {}) =>
  ({ coords: { latitude, longitude, accuracy }, timestamp });

// Dead-reckoning tests enable mock timers through the test context
// (`t.mock.timers`), which node:test auto-restores after each test; the
// afterEach reset below is a belt-and-braces guard against leaked intervals.
let activeMockTimers = null;
function enableFakeTimers(t, now = T0) {
  // 'clearInterval' is not a mockable API name; mocking setInterval makes the
  // service's clearInterval calls operate on the fake timer registry.
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now });
  activeMockTimers = t.mock.timers;
  return t.mock.timers;
}

afterEach(() => {
  restoreGeolocation();
  setLastKnownPosition(null);
  try { activeMockTimers?.reset(); } catch { /* timers not enabled */ }
  activeMockTimers = null;
});

// ---------------------------------------------------------------------------
// Coarse fix acceptance (startRealTracking)
// ---------------------------------------------------------------------------

test('coarse fix (accuracy 5000 m) is accepted and stored as last known', () => {
  const geo = mockWatchGeolocation();
  const received = [];
  const stop = startRealTracking((loc) => received.push(loc), () => assert.fail('onError must not fire'));

  geo.emit(fix({ accuracy: 5000 }));

  assert.equal(received.length, 1);
  assert.deepEqual(
    { latitude: received[0].latitude, longitude: received[0].longitude, accuracy: received[0].accuracy },
    { latitude: 39.0, longitude: -84.5, accuracy: 5000 },
  );
  assert.equal(typeof received[0].timestamp, 'number');
  assert.equal(getLastKnownPosition().accuracy, 5000);
  assert.equal(getLastKnownPosition().latitude, 39.0);
  assert.deepEqual(geo.watchOptions, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  stop();
  assert.deepEqual(geo.clearedWatchIds, [42], 'cleanup clears the watch');
});

test('accuracy boundary: exactly 10000 m accepted, 10001 m rejected', () => {
  const geo = mockWatchGeolocation();
  const received = [];
  const stop = startRealTracking((loc) => received.push(loc), () => {});

  geo.emit(fix({ accuracy: MAX_ACCURACY_M }));
  assert.equal(received.length, 1, 'boundary accuracy is accepted');

  geo.emit(fix({ latitude: 40.0, accuracy: MAX_ACCURACY_M + 1 }));
  assert.equal(received.length, 1, 'accuracy worse than the cap is ignored');
  assert.equal(getLastKnownPosition().latitude, 39.0, 'rejected fix does not overwrite last known');
  stop();
});

test('fix with no reported accuracy is accepted (only numeric accuracy is gated)', () => {
  const geo = mockWatchGeolocation();
  const received = [];
  const stop = startRealTracking((loc) => received.push(loc), () => {});

  geo.emit({ coords: { latitude: 1, longitude: 2, accuracy: undefined }, timestamp: Date.now() });

  assert.equal(received.length, 1);
  assert.equal(received[0].accuracy, undefined);
  stop();
});

// ---------------------------------------------------------------------------
// Stale fix rejection (startRealTracking)
// ---------------------------------------------------------------------------

test('stale fix older than the default maxStaleMs (120 s) is rejected, then a fresh fix is accepted', () => {
  const geo = mockWatchGeolocation();
  const received = [];
  const stop = startRealTracking((loc) => received.push(loc), () => {});

  geo.emit(fix({ timestamp: Date.now() - DEFAULT_MAX_STALE_MS - 1 }));
  assert.equal(received.length, 0, 'cached, long-outdated fix must not be treated as current');
  assert.equal(getLastKnownPosition(), null, 'stale fix is not stored');

  geo.emit(fix({ timestamp: Date.now() }));
  assert.equal(received.length, 1, 'a fresh fix after the stale one is accepted');
  stop();
});

test('staleness boundary: fix exactly maxStaleMs old is accepted (rejection is strictly older)', (t) => {
  // Frozen clock so "exactly maxStaleMs old" is not racy against real time.
  enableFakeTimers(t);
  const geo = mockWatchGeolocation();
  const received = [];
  const stop = startRealTracking((loc) => received.push(loc), () => {});

  geo.emit(fix({ timestamp: Date.now() - DEFAULT_MAX_STALE_MS }));
  assert.equal(received.length, 1, 'exactly at the limit is accepted');

  geo.emit(fix({ timestamp: Date.now() - DEFAULT_MAX_STALE_MS - 1 }));
  assert.equal(received.length, 1, '1 ms past the limit is rejected');
  stop();
});

test('stale fix does not overwrite a previously stored last known position', () => {
  const geo = mockWatchGeolocation();
  const received = [];
  const priorTimestamp = Date.now() - 1000;
  setLastKnownPosition({ latitude: 1, longitude: 2, accuracy: 10, timestamp: priorTimestamp });
  const stop = startRealTracking((loc) => received.push(loc), () => {});

  geo.emit(fix({ latitude: 99, timestamp: Date.now() - DEFAULT_MAX_STALE_MS - 1 }));

  assert.equal(received.length, 0);
  assert.deepEqual(getLastKnownPosition(), { latitude: 1, longitude: 2, accuracy: 10, timestamp: priorTimestamp });
  stop();
});

test('custom maxStaleMs option tightens the staleness window', () => {
  const geo = mockWatchGeolocation();
  const received = [];
  const stop = startRealTracking((loc) => received.push(loc), () => {}, { maxStaleMs: 5000 });

  geo.emit(fix({ timestamp: Date.now() - 6000 }));
  assert.equal(received.length, 0, '6 s old exceeds the custom 5 s window');

  geo.emit(fix({ timestamp: Date.now() - 4000 }));
  assert.equal(received.length, 1, '4 s old is inside the custom 5 s window');
  stop();
});

test('invalid maxStaleMs (negative / NaN / non-number) falls back to the 120 s default', () => {
  for (const bad of [-1, NaN, '5000']) {
    const geo = mockWatchGeolocation();
    const received = [];
    const stop = startRealTracking((loc) => received.push(loc), () => {}, { maxStaleMs: bad });

    // 60 s old: stale under a (wrongly honoured) tiny/negative window,
    // fresh under the 120 s default.
    geo.emit(fix({ timestamp: Date.now() - 60_000 }));
    assert.equal(received.length, 1, `maxStaleMs=${String(bad)} should fall back to the default`);
    stop();
  }
});

test('a fix with no numeric timestamp is not staleness-rejected', () => {
  const geo = mockWatchGeolocation();
  const received = [];
  const stop = startRealTracking((loc) => received.push(loc), () => {});

  geo.emit({ coords: { latitude: 3, longitude: 4, accuracy: 20 } });

  assert.equal(received.length, 1);
  stop();
});

test('geolocation errors are forwarded to onError', () => {
  const geo = mockWatchGeolocation();
  const errors = [];
  const stop = startRealTracking(() => assert.fail('no fix expected'), (e) => errors.push(e));

  const geoError = Object.assign(new Error('denied'), { code: 1 });
  geo.emitError(geoError);

  assert.deepEqual(errors, [geoError]);
  stop();
});


// ---------------------------------------------------------------------------
// Dead-reckoning timeout cap (startTracking, fake timers)
// ---------------------------------------------------------------------------

const START = { lat: 0, lng: 0 };
const ROUTE = [{ lat: 0, lng: 0.01 }, { lat: 0, lng: 0.02 }];
// Default speedMultiplier=10 -> intervalMs = max(50, 2000/10) = 200 ms.

test('dead reckoning advances along the route, then stops at maxDurationMs and clears itself', (t) => {
  const timers = enableFakeTimers(t);
  const updates = [];
  const stop = startTracking(ROUTE, (loc) => updates.push(loc), { maxDurationMs: 1000 }, START);

  timers.tick(200);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].index, 0);
  assert.equal(updates[0].latitude, 0);
  assert.ok(updates[0].totalPoints > 1);

  timers.tick(600); // t=800 ms: ticks at 400/600/800
  assert.equal(updates.length, 4, 'still advancing before the cap');
  assert.ok(updates.at(-1).longitude > updates[0].longitude, 'position advances along the route');

  timers.tick(200); // t=1000 ms: elapsed >= maxDurationMs -> clear, no update
  assert.equal(updates.length, 4, 'no update emitted at/after the cap');

  timers.tick(5000);
  assert.equal(updates.length, 4, 'interval cleared itself: nothing fires after the cap');
  stop(); // cleanup after auto-clear must be harmless
});

test('dead reckoning with maxDurationMs=0 emits nothing (0 is honoured, not defaulted)', (t) => {
  const timers = enableFakeTimers(t);
  const updates = [];
  const stop = startTracking(ROUTE, (loc) => updates.push(loc), { maxDurationMs: 0 }, START);

  timers.tick(10_000);

  assert.equal(updates.length, 0);
  stop();
});

test('invalid maxDurationMs (negative / NaN) falls back to the 300 s default instead of stopping immediately', (t) => {
  const timers = enableFakeTimers(t);
  for (const bad of [-1, NaN]) {
    const updates = [];
    const stop = startTracking(ROUTE, (loc) => updates.push(loc), { maxDurationMs: bad }, START);
    timers.tick(1000); // ticks at 200..1000 ms into this run
    assert.ok(updates.length >= 4, `maxDurationMs=${String(bad)} should fall back to the default cap`);
    stop();
  }
});

test('returned cleanup stops dead reckoning before the cap', (t) => {
  const timers = enableFakeTimers(t);
  const updates = [];
  const stop = startTracking(ROUTE, (loc) => updates.push(loc), { maxDurationMs: 60_000 }, START);

  timers.tick(400);
  assert.equal(updates.length, 2);

  stop();
  timers.tick(2000);
  assert.equal(updates.length, 2, 'no updates after cleanup');
});

test('dead reckoning does not start without a known position (no interval fires)', (t) => {
  const timers = enableFakeTimers(t);
  const updates = [];
  setLastKnownPosition(null);
  const stop = startTracking(ROUTE, (loc) => updates.push(loc), { maxDurationMs: 1000 });

  timers.tick(2000);

  assert.equal(updates.length, 0);
  assert.equal(typeof stop, 'function');
  stop();
});

test('dead reckoning falls back to the stored last known position as its start point', (t) => {
  const timers = enableFakeTimers(t);
  const updates = [];
  setLastKnownPosition({ latitude: 0, longitude: 0, accuracy: 10, timestamp: T0 });
  const stop = startTracking(ROUTE, (loc) => updates.push(loc), { maxDurationMs: 1000 });

  timers.tick(200);

  assert.equal(updates.length, 1);
  assert.equal(updates[0].latitude, 0);
  assert.equal(updates[0].longitude, 0, 'first interpolated point is the last known position');
  stop();
});


// ---------------------------------------------------------------------------
// reconcileWithGpsFix
// ---------------------------------------------------------------------------

const DEAD = { latitude: 0, longitude: 0.005, index: 20, totalPoints: 41 };

test('reconcileWithGpsFix discards the dead-reckoned estimate and returns the real fix as a fresh object', () => {
  const realFix = { latitude: 39.1, longitude: -84.6, accuracy: 25, timestamp: T0 };
  const reconciled = reconcileWithGpsFix(DEAD, realFix);

  assert.deepEqual(reconciled, { latitude: 39.1, longitude: -84.6, accuracy: 25, timestamp: T0 });
  assert.notEqual(reconciled, realFix, 'normalised copy, not the input object');
  assert.notEqual(reconciled, DEAD, 'dead-reckoned estimate is discarded entirely');
  assert.equal('index' in reconciled, false, 'dead-reckoning fields do not leak through');
});

test('reconcileWithGpsFix accepts lat/lng-shaped fixes and prefers latitude/longitude when both are present', () => {
  assert.deepEqual(
    reconcileWithGpsFix(DEAD, { lat: 1, lng: 2 }),
    { latitude: 1, longitude: 2 },
  );
  assert.deepEqual(
    reconcileWithGpsFix(DEAD, { latitude: 3, lat: 1, longitude: 4, lng: 2 }),
    { latitude: 3, longitude: 4 },
  );
});

test('reconcileWithGpsFix omits accuracy/timestamp keys when the fix does not carry them', () => {
  const reconciled = reconcileWithGpsFix(DEAD, { latitude: 1, longitude: 2 });

  assert.deepEqual(reconciled, { latitude: 1, longitude: 2 });
  assert.equal('accuracy' in reconciled, false);
  assert.equal('timestamp' in reconciled, false);
});

test('reconcileWithGpsFix accepts 0,0 (falsy but finite coordinates)', () => {
  assert.deepEqual(
    reconcileWithGpsFix(DEAD, { latitude: 0, longitude: 0 }),
    { latitude: 0, longitude: 0 },
  );
});

test('reconcileWithGpsFix falls back to the dead-reckoned position when there is no usable real fix', () => {
  for (const unusable of [null, undefined, {}, { latitude: NaN, longitude: 2 }, { latitude: 1 }, { lat: Infinity, lng: 2 }, { latitude: '1', longitude: 2 }]) {
    assert.equal(reconcileWithGpsFix(DEAD, unusable), DEAD, `fix=${JSON.stringify(unusable)} should fall back`);
  }
});

test('integration: GPS recovery reconciles a dead-reckoned position to the real fix', (t) => {
  const timers = enableFakeTimers(t);
  const updates = [];
  const stop = startTracking(ROUTE, (loc) => updates.push(loc), { maxDurationMs: 60_000 }, START);
  timers.tick(600);
  stop();

  const deadReckoned = updates.at(-1);
  assert.ok(deadReckoned.longitude < 0.02, 'dead reckoning is still short of the real position');

  const reconciled = reconcileWithGpsFix(deadReckoned, { latitude: 0, longitude: 0.02, accuracy: 15, timestamp: T0 + 600 });
  assert.deepEqual(reconciled, { latitude: 0, longitude: 0.02, accuracy: 15, timestamp: T0 + 600 });
});

// ---------------------------------------------------------------------------
// Distance-based progress + no-cap demo mode (startTracking)
// ---------------------------------------------------------------------------

test('startTracking emits a monotonically increasing distanceFraction ending at 1', (t) => {
  const timers = enableFakeTimers(t);
  const updates = [];
  // 2 segments of 0.01 deg at 0.0005 step -> 20 + 20 interpolated steps + final point.
  const stop = startTracking(ROUTE, (loc) => updates.push(loc), { maxDurationMs: 60_000 }, START);
  timers.tick(200 * 41);

  assert.equal(updates[0].distanceFraction, 0);
  for (let i = 1; i < updates.length; i++) {
    assert.ok(updates[i].distanceFraction >= updates[i - 1].distanceFraction, 'fraction never decreases');
  }
  assert.equal(updates.at(-1).distanceFraction, 1, 'last point is 100% of the simulated route');
  stop();
});

test('maxDurationMs: Infinity is honoured (no 300 s dead-reckoning cap)', (t) => {
  const timers = enableFakeTimers(t);
  const updates = [];
  const stop = startTracking(
    ROUTE,
    (loc) => updates.push(loc),
    { speedMultiplier: 20, maxDurationMs: Number.POSITIVE_INFINITY },
    START,
  );

  timers.tick(100);
  assert.equal(updates.length, 1);

  timers.tick(300_100); // past the default 300_000 ms cap
  assert.ok(updates.length > 3000, `still ticking after 300 s (got ${updates.length})`);
  stop();
});

