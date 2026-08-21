export function startTracking(tripData, onLocationUpdate) {
    // Mock: move van along the stops from tripData.stops
    const intervalMs = 2000;
    let currentStopIndex = 0;
    let progress = 0; // 0..1 between currentStopIndex and next stop

    // Helper to get lat/lng of a stop
    function getLatLng(stop) {
        return { latitude: stop.location.latitude, longitude: stop.location.longitude };
    }

    const intervalId = setInterval(() => {
        if (!tripData || !tripData.stops || tripData.stops.length < 2) {
            return;
        }
        // Ensure we don't go past last stop
        if (currentStopIndex >= tripData.stops.length - 1) {
            // loop back or just keep sending last position
            const last = getLatLng(tripData.stops[tripData.stops.length - 1]);
            onLocationUpdate(last);
            return;
        }

        const stopA = tripData.stops[currentStopIndex];
        const stopB = tripData.stops[currentStopIndex + 1];

        const latA = stopA.location.latitude;
        const lngA = stopA.location.longitude;
        const latB = stopB.location.latitude;
        const lngB = stopB.location.longitude;

        progress += 0.1; // 20% of segment per tick
        if (progress >= 1.0) {
            progress = 0;
            currentStopIndex++;
            // After increment, if there is a next stop, start moving; else stay at last position
            if (currentStopIndex >= tripData.stops.length - 1) {
                const last = getLatLng(tripData.stops[tripData.stops.length - 1]);
                onLocationUpdate(last);
                return;
            }
        } else {
            const newLat = latA + (latB - latA) * progress;
            const newLng = lngA + (lngB - lngA) * progress;
            onLocationUpdate({ latitude: newLat, longitude: newLng });
        }
    }, intervalMs);

    // Return a function that can stop the mock tracking
    return () => clearInterval(intervalId);
}
