export function startTracking(onLocationUpdate, onError) {
    if (!navigator.geolocation) {
        const error = new Error('Geolocation is not supported by this browser');
        if (onError) onError(error);
        return;
    }

    console.log('Geolocation started');
    const watchId = navigator.geolocation.watchPosition(
        (position) => {
            const { latitude, longitude } = position.coords;
            if (onLocationUpdate) {
                onLocationUpdate({ latitude, longitude });
            }
        },
        (error) => {
            if (onError) {
                onError(error);
            }
        },
        {
            enableHighAccuracy: true,
        }
    );

    // Return the watchId so the caller can stop tracking if needed
    return watchId;
}
