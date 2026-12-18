function pluralizeName(name) {
    // Already plural-looking (e.g. "Bluey episodes") — leave as-is.
    if (/s$/i.test(name)) return name;
    // Sibilant endings take -es (e.g. "Box" → "Boxes", "Dish" → "Dishes").
    if (/(?:x|z|ch|sh)$/i.test(name)) return `${name}es`;
    // Consonant + y → ies (e.g. "Story" → "Stories"); vowel + y → +s ("Bluey" → "Blueys").
    if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
    return `${name}s`;
}

function singularizeName(name) {
    if (/(?:xes|zes|ches|shes)$/i.test(name)) return name.slice(0, -2);
    if (/s$/i.test(name)) return name.slice(0, -1);
    return name;
}

export function formatClockTime(seconds) {
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) {
        return `${minutes} ${minutes === 1 ? 'min' : 'mins'}`;
    }
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    const hrLabel = hours === 1 ? 'hr' : 'hrs';
    const minLabel = remainingMinutes === 1 ? 'min' : 'mins';
    return `${hours} ${hrLabel} ${remainingMinutes} ${minLabel}`;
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
        // Names may be stored singular ("Bluey Episode") or plural
        // ("Bluey episodes"): match the form to the count.
        const name = count === 1 ? singularizeName(ref.name) : pluralizeName(ref.name);
        return `${count} ${name}`;
    });

    if (parts.length === 1) {
        return `About ${parts[0]}`;
    }
    return `About ${parts[0]} and ${parts[1]}`;
}
