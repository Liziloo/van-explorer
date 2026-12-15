export function showLocationCard(poi, discoveredIds, userChoices, currentLocation, onDiscover, onSelectChoice) {
    userChoices = userChoices || {};
    const card = document.getElementById('location-card');

    // Determine if this is a POI (not a Stop) by checking type
    const isStop = poi.type !== undefined;
    let isLocked = !isStop && discoveredIds && !discoveredIds.has(poi.id);

    // Tap-to-unlock logic (more generous radius than toast)
    if (isLocked && currentLocation && poi.location) {
        const dLat = Math.abs(currentLocation.latitude - poi.location.latitude);
        const dLng = Math.abs(currentLocation.longitude - poi.location.longitude);
        const radiusUnlock = (poi.importance === 'major' || poi.category === 'highway_visible') ? 0.18 : 0.03;
        console.log(`Distance to ${poi.name}: ${dLat.toFixed(3)}, ${dLng.toFixed(3)} vs Required: ${radiusUnlock}`);
        if (dLat <= radiusUnlock && dLng <= radiusUnlock) {
            // Within range: unlock and notify
            isLocked = false;
            if (typeof onDiscover === 'function') {
                onDiscover(poi);
            }
        }
    }

    // Override display data if locked
    const displayName = isLocked ? '❓ Mystery Spot!' : (poi.name || '');
    let displayDescription;
    if (isLocked) {
        displayDescription = 'Too far away! ❓';
    } else {
        displayDescription = poi.description || '';
    }
    const photoUrls = isLocked ? [] : (poi.photoUrls || poi.photos || []);
    const funFacts = isLocked ? [] : (poi.funFacts || []);
    const thingsToLookFor = isLocked ? [] : (poi.thingsToLookFor || []);
    const trivia = isLocked ? '' : (poi.trivia || '');
    const historicalInformation = isLocked ? '' : (poi.historicalInformation || '');
    const activities = isLocked ? [] : (poi.activities || []);
    const familyConnection = isLocked ? '' : (poi.familyConnection || '');
    const choiceGroups = isLocked ? [] : (poi.choiceGroups || []);

    // Build discovered badge
    let discoveredBadgeHtml = '';
    if (discoveredIds && discoveredIds.has(poi.id)) {
        discoveredBadgeHtml = '<div style="background:#28a745;color:white;padding:10px;border-radius:10px;font-size:1.5rem;text-align:center;margin-bottom:10px;">✅ DISCOVERED!</div>';
    }

    // Build photos section
    let photosHtml = '';
    if (poi.image_id != null && poi.image_id !== '') {
        photosHtml = `<div class="card-photos"><img src="/api/images/${poi.image_id}" alt="${displayName}" class="card-photo" /></div>`;
    } else if (photoUrls.length > 0) {
        photosHtml = `<div class="card-photos">${photoUrls.map(url =>
            `<img src="${url}" alt="${displayName}" class="card-photo" />`
        ).join('')}</div>`;
    }

    // Build funFacts bullet list
    let funFactsHtml = '';
    if (funFacts.length > 0) {
        const items = funFacts.map(f => `<li>${f}</li>`).join('');
        funFactsHtml = `<ul class="fun-facts">${items}</ul>`;
    }

    // Build thingsToLookFor section (Backseat Challenges)
    let thingsToLookForHtml = '';
    if (thingsToLookFor.length > 0) {
        const items = thingsToLookFor.map(t => `<li>${t}</li>`).join('');
        thingsToLookForHtml = `<div class="can-you-see"><strong>Backseat Challenges</strong><ul>${items}</ul></div>`;
    }

    // Build trivia section
    let triviaHtml = '';
    if (trivia) {
        triviaHtml = `<p class="trivia">🧠 Did you know? ${trivia}</p>`;
    }

    // Build historicalInformation section
    let historicalInformationHtml = '';
    if (historicalInformation) {
        historicalInformationHtml = `<div class="history-section"><h2>History</h2><p>${historicalInformation}</p></div>`;
    }

    // Build activities section
    let activitiesHtml = '';
    if (activities.length > 0) {
        const items = activities.map(a => `<li>${a}</li>`).join('');
        activitiesHtml = `<ul class="activities-list"><strong>Activities</strong>${items}</ul>`;
    }

    // Build familyConnection section
    let familyConnectionHtml = '';
    if (familyConnection) {
        familyConnectionHtml = `<div class="family-note"><strong>Family Note</strong><p>${familyConnection}</p></div>`;
    }

    // Build choice groups
    let choiceGroupsHtml = '';
    if (choiceGroups.length > 0) {
        choiceGroupsHtml = choiceGroups.map(group => {
            const rawState = userChoices ? userChoices[group.id] : null;
            // V2: { status, selected_choice_id, response }; legacy: scalar choice id.
            const state = (rawState && typeof rawState === 'object') ? rawState : null;
            const selectedChoiceId = state ? state.selected_choice_id : rawState;
            const isResponded = !!state && state.status === 'responded';
            const groupTitle = group.name || group.title || '';
            const promptHtml = group.prompt_text ? `<p class="choice-group-prompt">${group.prompt_text}</p>` : '';
            const choicesHtml = (group.choices || []).map(choice => {
                const label = choice.label || choice.name || '';
                const selectedAttr = selectedChoiceId === choice.id ? ' selected' : '';
                const disabledAttr = isResponded ? ' disabled' : '';
                const imgHtml = (choice.image_id != null && choice.image_id !== '')
                    ? `<img src="/api/images/${choice.image_id}/thumb" alt="${label}" class="choice-thumbnail" />` : '';
                return `<button class="choice-button${selectedAttr}" data-choice-id="${choice.id}" data-choice-name="${label}" data-group-id="${group.id}"${disabledAttr}>${imgHtml}${label}</button>`;
            }).join('');
            let trailerHtml = '';
            if (isResponded && state.response) {
                trailerHtml = `<p class="choice-response">${state.response}</p>`;
            } else if (selectedChoiceId) {
                trailerHtml = '<p class="great-choice">Great choice! 🎉</p>';
            }
            return `<div class="choice-group" data-group-id="${group.id}">
                <h2 class="choice-group-title">${groupTitle}</h2>
                ${promptHtml}
                <div class="choices-container">${choicesHtml}${trailerHtml}</div>
            </div>`;
        }).join('');
    }

    card.innerHTML = `
        <div class="card-inner">
            ${discoveredBadgeHtml}
            ${photosHtml}
            <h1>${displayName}</h1>
            <h3>${isLocked ? '' : (poi.category ? poi.category.replace(/_/g, ' ') : '')}</h3>
            <p class="description">${displayDescription}</p>
            <div id="where-we-are">Where we are: ${currentLocation && currentLocation.latitude ? `${currentLocation.latitude.toFixed(4)}, ${currentLocation.longitude.toFixed(4)}` : 'Unknown'}</div>
            ${funFactsHtml}
            ${thingsToLookForHtml}
            ${triviaHtml}
            ${historicalInformationHtml}
            ${activitiesHtml}
            ${familyConnectionHtml}
            ${choiceGroupsHtml}
            <div class="can-you-see">
                <strong>Can you see it?</strong>
                <p>Look for: ${displayName} nearby!</p>
            </div>
            <button class="close-btn" id="close-card-btn">CLOSE</button>
        </div>
    `;
    card.style.display = 'block';

    // Map stringified dataset ids back to the original (possibly numeric) ids
    const originalGroupId = new Map();
    const originalChoiceId = new Map();
    for (const group of choiceGroups) {
        originalGroupId.set(String(group.id), group.id);
        for (const choice of (group.choices || [])) {
            originalChoiceId.set(`${group.id}:${choice.id}`, choice.id);
        }
    }

    // Attach choice button handlers after DOM is built
    const choiceButtons = card.querySelectorAll('.choice-button');
    choiceButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            // Remove selected class from all siblings in same group
            const container = btn.closest('.choices-container');
            container.querySelectorAll('.choice-button').forEach(b => b.classList.remove('selected'));
            // Add selected class to this button
            btn.classList.add('selected');
            // Log selection
            const choiceId = btn.dataset.choiceId;
            const choiceName = btn.dataset.choiceName;
            console.log(`Child selected: ${choiceName} (id: ${choiceId})`);
            // Show a small "Great choice!" message below this group
            const existingMsg = container.querySelector('.great-choice');
            if (existingMsg) existingMsg.remove();
            const msg = document.createElement('p');
            msg.className = 'great-choice';
            msg.textContent = 'Great choice! 🎉';
            container.appendChild(msg);

            // Delegate persistence to the caller (server-backed choice state)
            if (typeof onSelectChoice === 'function') {
                const groupId = originalGroupId.get(btn.dataset.groupId) ?? btn.dataset.groupId;
                const origChoiceId = originalChoiceId.get(`${btn.dataset.groupId}:${choiceId}`) ?? choiceId;
                onSelectChoice(groupId, origChoiceId);
            }
        });
    });

    // close button uses id to avoid inline onclick
    const closeBtn = card.querySelector('#close-card-btn');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            card.style.display = 'none';
        });
    }
}
