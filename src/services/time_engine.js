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
        : [{ name: 'Bluey', durationSeconds: 480 }];

    // Sort descending by durationSeconds (largest first)
    refs.sort((a, b) => b.durationSeconds - a.durationSeconds);

    // Edge case: remaining time less than the smallest reference
    const smallestRef = refs[refs.length - 1];
    if (seconds < smallestRef.durationSeconds) {
        return 'Almost there!';
    }

    let remaining = seconds;
    const selectedUnits = []; // will hold { ref, count }

    for (let i = 0; i < refs.length && selectedUnits.length < 2; i++) {
        const ref = refs[i];
        // For the second unit, allow any positive remainder even if it's smaller than the reference
        // (will be rounded up to at least 1)
        if (remaining >= ref.durationSeconds || (selectedUnits.length === 1 && remaining > 0)) {
            let count;
            if (selectedUnits.length === 0) {
                // First unit: floor division
                count = Math.floor(remaining / ref.durationSeconds);
                remaining -= count * ref.durationSeconds;
            } else {
                // Second unit: round the remainder
                count = Math.round(remaining / ref.durationSeconds);
                if (count === 0 && remaining > 0) {
                    count = 1; // ensure at least one unit is displayed
                }
                // The remainder is considered insignificant after the second unit
                remaining = 0;
            }

            if (count >= 1) {
                selectedUnits.push({ ref, count });
            }
        }
    }

    // Fallback: should never happen because we handled seconds < smallestRef above
    if (selectedUnits.length === 0) {
        selectedUnits.push({ ref: smallestRef, count: 1 });
    }

    // Build human‑readable string
    const parts = selectedUnits.map(({ ref, count }) => {
        let name = ref.name;
        if (count !== 1) {
            // simple pluralization: just append 's' (matches example "Blueys")
            name += 's';
        }
        return `${count} ${name}`;
    });

    if (parts.length === 1) {
        return `About ${parts[0]}`;
    }
    return `About ${parts[0]} and ${parts[1]}`;
}
