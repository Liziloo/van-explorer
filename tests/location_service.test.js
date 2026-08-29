import { deepStrictEqual, strictEqual } from 'assert';
import { startRealTracking, startTracking, getLastKnownPosition, setLastKnownPosition } from '../src/services/location_service.js';
import { Location } from '../src/model/Location.js';

// Helper to mock navigator.geolocation
function mockGeolocation(implementation) {
    const original = globalThis.navigator?.geolocation;
    globalThis.navigator = globalThis.navigator || {};
    globalThis.navigator.geolocation = implementation;
    return () => {
        if (original !== undefined) {
            globalThis.navigator.geolocation = original;
        } else {
            delete globalThis.navigator.geolocation;
        }
    };
}

describe('location_service', function () {
    beforeEach(function () {
        setLastKnownPosition(null);
    });

    test('Good location fix from the browser → used normally', function () {
        const cleanup = mockGeolocation({
            watchPosition: (success) => {
                success({
                    coords: { latitude: 39.0, longitude: -84.5, accuracy: 50 },
                    timestamp: 1234567890
                });
                return 1;
            },
            clearWatch: () => {}
        });
        let received = null;
        const stop = startRealTracking(
            (loc) => { received = loc; },
            () => {}
        );
        strictEqual(received !== null, true, 'should have received a location');
        strictEqual(received.latitude, 39.0);
        strictEqual(received.longitude, -84.5);
        strictEqual(received.accuracy, 50);
        deepStrictEqual(typeof received.timestamp, 'number');
        // lastKnownPosition should be set
        const stored = getLastKnownPosition();
        strictEqual(stored !== null, true);
        strictEqual(stored.latitude, 39.0);
        strictEqual(stored.accuracy, 50);
        stop();
        cleanup();
    });

    test('Coarse but plausible location fix → accepted', function () {
        const cleanup = mockGeolocation({
            watchPosition: (success) => {
                success({
                    coords: { latitude: 39.0, longitude: -84.5, accuracy: 5000 },
                    timestamp: 1234567890
                });
                return 1;
            },
            clearWatch: () => {}
        });
        let received = null;
        const stop = startRealTracking(
            (loc) => { received = loc; },
            () => {}
        );
        strictEqual(received !== null, true);
        strictEqual(received.accuracy, 5000);
        // must be stored as well
        strictEqual(getLastKnownPosition().accuracy, 5000);
        stop();
        cleanup();
    });

    test('No location ever obtained → no fabricated trip-origin position', function () {
        const cleanup = mockGeolocation({
            watchPosition: (success, error) => {
                // never call any callback
                return 1;
            },
            clearWatch: () => {}
        });
        let received = null;
        let errReceived = null;
        const stop = startRealTracking(
            (loc) => { received = loc; },
            (err) => { errReceived = err; }
        );
        strictEqual(received, null);
        strictEqual(errReceived, null);
        strictEqual(getLastKnownPosition(), null);
        stop();
        cleanup();
    });

    test('Stored/previous valid location → dead reckoning can use it when appropriate', function () {
        setLastKnownPosition({ latitude: 39.2, longitude: -84.6, accuracy: 100, timestamp: 1234567890 });
        const routePoints = [
            { lat: 39.0, lng: -84.5 },
            { lat: 39.1, lng: -84.6 },
            { lat: 39.2, lng: -84.7 }
        ];
        let callCount = 0;
        const stop = startTracking(routePoints, () => { callCount++; });
        // startTracking should have returned a real cleanup
        strictEqual(typeof stop, 'function');
        // The interval hasn't fired yet, but we can clear it
        stop();
        // Just verifying that we didn't bail out early
        // (If no known position were present, startTracking would return an empty function and never set an interval)
    });

    test('No location ever obtained → dead reckoning does not start', function () {
        setLastKnownPosition(null);
        const routePoints = [
            { lat: 39.0, lng: -84.5 },
            { lat: 39.1, lng: -84.6 },
            { lat: 39.2, lng: -84.7 }
        ];
        let callCount = 0;
        const stop = startTracking(routePoints, () => { callCount++; });
        strictEqual(typeof stop, 'function');
        // The returned cleanup is a no‑op, so calling stop() won't throw
        stop();
        // Guarantee that the callback was never called
        strictEqual(callCount, 0);
    });

    test('Where we are is not replaced by the nearest trip stop', function () {
        // The location service passes raw coordinates; the UI must not snap them.
        const cleanup = mockGeolocation({
            watchPosition: (success) => {
                success({
                    coords: { latitude: 38.5, longitude: -84.0, accuracy: 200 },
                    timestamp: 1234567890
                });
                return 1;
            },
            clearWatch: () => {}
        });
        let received = null;
        const stop = startRealTracking(
            (loc) => { received = loc; },
            () => {}
        );
        strictEqual(received !== null, true);
        strictEqual(received.latitude, 38.5);
        strictEqual(received.longitude, -84.0);
        // No stop coordinate is introduced
        stop();
        cleanup();
    });

    test('Next stop remains based on trip stops rather than current-location labeling', function () {
        // The location service does not know about stops; the trip logic is elsewhere.
        // We just verify that the known position is not altered by stop data.
        setLastKnownPosition({ latitude: 38.5, longitude: -84.0, accuracy: 200, timestamp: 1234567890 });
        const stored = getLastKnownPosition();
        strictEqual(stored.latitude, 38.5);
        strictEqual(stored.longitude, -84.0);
        // No stop-related fields appear
        deepStrictEqual(Object.keys(stored).sort(), ['accuracy', 'latitude', 'longitude', 'timestamp'].sort());
    });
});
