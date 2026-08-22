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
    // If no references provided, fall back to default Bluey (480s)
    if (!timeReferences || timeReferences.length === 0) {
        const defaultDuration = 480;
        const count = Math.round(seconds / defaultDuration);
        if (count === 1) {
            return `About 1 Bluey`;
        }
        return `About ${count} Blueys`;
    }

    // Try to find a reference where the count is between 1 and 10
    let bestRef = null;
    let bestCount = 0;
    for (const ref of timeReferences) {
        const count = Math.round(seconds / ref.durationSeconds);
        if (count >= 1 && count <= 10) {
            bestRef = ref;
            bestCount = count;
            break; // pick first that fits
        }
    }

    // If none fits, pick the one with count closest to 1 (i.e., largest duration)
    if (!bestRef) {
        // sort by duration descending so we get the largest duration
        const sorted = [...timeReferences].sort((a, b) => b.durationSeconds - a.durationSeconds);
        bestRef = sorted[0];
        bestCount = Math.round(seconds / bestRef.durationSeconds);
    }

    const name = bestRef.name;
    const count = bestCount;
    if (count === 1) {
        return `About 1 ${name}`;
    }
    return `About ${count} ${name}s`;
}
