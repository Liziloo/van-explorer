export function formatClockTime(seconds) {
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) {
        return `${minutes} mins`;
    }
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return `${hours} hr ${remainingMinutes} min`;
}

export function formatKidTime(seconds, timeReferences = []) {
    // Default Bluey duration in seconds = 480 (8 minutes)
    const blueyDuration = 480;
    const numBlueys = Math.round(seconds / blueyDuration);
    if (numBlueys === 1) {
        return `About 1 Bluey`;
    }
    return `About ${numBlueys} Blueys`;
}
