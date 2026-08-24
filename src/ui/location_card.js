export function showLocationCard(poi, discoveredIds, userChoices, currentLocation, onDiscover) {
    userChoices = userChoices || {};
    const card = document.getElementById('location-card');

    // Determine if this is a POI (not a Stop) by checking type
    const isStop = poi.type === 'stop';
    let isLocked = !isStop && discoveredIds && !discoveredIds.has(poi.id);

    // Tap-to-unlock logic
    if (isLocked && currentLocation && poi.location) {
        const dLat = Math.abs(currentLocation.latitude - poi.location.latitude);
        const dLng = Math.abs(currentLocation.longitude - poi.location.longitude);
        const radius = (poi.importance === 'major' || poi.category === 'highway_visible') ? 0.07 : 0.02;
        if (dLat < radius && dLng < radius) {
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
        if (currentLocation && poi.location) {
            const dLat = Math.abs(currentLocation.latitude - poi.location.latitude);
            const dLng = Math.abs(currentLocation.longitude - poi.location.longitude);
            const radius = (poi.importance === 'major' || poi.category === 'highway_visible') ? 0.07 : 0.02;
            if (dLat >= radius || dLng >= radius) {
                displayDescription = 'Too far away! Get closer to unlock.';
            } else {
                displayDescription = 'This place is a secret! Keep driving to find out what it is.';
            }
        } else {
            displayDescription = 'This place is a secret! Keep driving to find out what it is.';
        }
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
    if (photoUrls.length > 0) {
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
            const selectedChoiceId = userChoices ? userChoices[group.id] : null;
            const choicesHtml = group.choices.map(choice => {
                const selectedAttr = selectedChoiceId === choice.id ? ' selected' : '';
                return `<button class="choice-button${selectedAttr}" data-choice-id="${choice.id}" data-choice-name="${choice.name}" data-group-id="${group.id}">${choice.name}</button>`;
            }).join('');
            const selectedMsgHtml = selectedChoiceId ? '<p class="great-choice">Great choice! 🎉</p>' : '';
            return `<div class="choice-group" data-group-id="${group.id}">
                <h2 class="choice-group-title">${group.title}</h2>
                <div class="choices-container">${choicesHtml}${selectedMsgHtml}</div>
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

            // Save selection to localStorage
            const groupId = btn.dataset.groupId;
            if (groupId) {
                userChoices[groupId] = choiceId;
                localStorage.setItem('van_explorer_choices', JSON.stringify(userChoices));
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
