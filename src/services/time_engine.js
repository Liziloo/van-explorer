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
    // Ensure we have a working list of references
    let refs = timeReferences && timeReferences.length > 0
        ? [...timeReferences]
        : [{ name: 'Bluey episodes', durationSeconds: 480 }];

    // Sort descending by durationSeconds (largest first)
    refs.sort((a, b) => b.durationSeconds - a.durationSeconds);

    // Edge case: remaining time less than the smallest reference
    const smallestRef = refs[refs.length - 1];
    if (seconds < smallestRef.durationSeconds) {
        return 'Almost there!';
    }

    let remaining = seconds;
    const selectedUnits = [];

    // Greedy algorithm: take as many of the largest unit as fit,
    // then as many of the next unit as fit (max two units)
    for (let i = 0; i < refs.length && selectedUnits.length < 2; i++) {
        const ref = refs[i];
        if (remaining >= ref.durationSeconds) {
            const count = Math.floor(remaining / ref.durationSeconds);
            remaining -= count * ref.durationSeconds;
            if (count > 0) {
                selectedUnits.push({ ref, count });
            }
        }
    }

    // Fallback: should never happen because we handled seconds < smallestRef above
    if (selectedUnits.length === 0) {
        selectedUnits.push({ ref: smallestRef, count: 1 });
    }

    // Build human‑readable string with proper plurals
    const parts = selectedUnits.map(({ ref, count }) => {
        let name = ref.name;
        // For count===1, derive singular by stripping trailing 's' if present
        if (count === 1 && name.endsWith('s')) {
            name = name.slice(0, -1);
        }
        return `${count} ${name}`;
    });

    if (parts.length === 1) {
        return `About ${parts[0]}`;
    }
    return `About ${parts[0]} and ${parts[1]}`;
}
