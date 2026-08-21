export function startTracking(onLocationUpdate) {
    // Simulate a van moving from first stop toward second stop
    // over 2 minutes, updating every 2 seconds

    const startLat = 51.505;      // approx location of first stop
    const startLng = -0.09;
    const endLat   = 51.510;
    const endLng   = -0.08;

    const totalSteps = 60;                 // 2 minutes / 2 seconds = 60 steps
    const intervalMs = 2000;
    let step = 0;

    const intervalId = setInterval(() => {
        step += 1;
        if (step > totalSteps) {
            clearInterval(intervalId);
            return;
        }
        const fraction = step / totalSteps;
        const lat = startLat + (endLat - startLat) * fraction;
        const lng = startLng + (endLng - startLng) * fraction;
        onLocationUpdate({ latitude: lat, longitude: lng });
    }, intervalMs);

    // Return a function that can stop the mock tracking
    return () => clearInterval(intervalId);
}
