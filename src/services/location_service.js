export function startTracking(onLocationUpdate) {
    // Pure mock: move van linearly by 0.0001 deg/tick, update every 2 seconds
    const intervalMs = 2000;
    let lat = 51.505;
    let lng = -0.09;

    const intervalId = setInterval(() => {
        lat += 0.0001;
        lng += 0.0001;
        onLocationUpdate({ latitude: lat, longitude: lng });
    }, intervalMs);

    // Return a function that can stop the mock tracking
    return () => clearInterval(intervalId);
}
