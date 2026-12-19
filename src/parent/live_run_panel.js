/**
 * live_run_panel.js — Parent live run panel (Vanilla ES6+).
 *
 * renderLiveRunPanel(container, { onDone }):
 *   - GET /api/runs/active; on 404 shows "No active run" + a Back button.
 *   - Otherwise renders run title, status badge, progress %,
 *     Pause / Resume / End Trip (PATCH /api/runs/:id) and Back to Trips.
 *   - Lists every run_stop (legs → run_stops) with its status and a Skip
 *     button (PATCH /api/runs/:id with stops: [{ action: 'skip', stop_id }]),
 *     plus an Add Unplanned Stop mini-form (name, lat, lng, stop_type)
 *     posted as stops: [{ action: 'add', ... }] on the current leg.
 *   - Populates #live-choices-slot with each run_choice_group: its
 *     run_choice_states status (available / selected / responded), the choice
 *     label the child picked, and a response form posting to
 *     POST /api/runs/:id/choice-groups/:groupId/respond.
 */

import { apiGet, apiPatch, apiPost } from '../services/api_client.js';
import { escapeHtml, errorText } from '../auth/auth_ui.js';
import { attachAddressSearch } from './address_search.js';
import { renderGpsSourcePanel } from './gps_source_panel.js';
import { openCoordinatePicker } from './map_picker.js';
import { getTripOrigin } from './trip_origin.js';

const STATUS_LABEL = { active: 'Active', paused: 'Paused', ended: 'Ended' };
const STOP_TYPES = ['destination', 'overnight', 'break', 'planned_stop', 'optional_stop'];

const noRunHtml = `
    <div class="lvr-empty-state">
        <h2 class="lvr-title">No active run</h2>
        <p class="lvr-muted">Start a trip to see live run controls here.</p>
        <button type="button" class="lvr-btn lvr-btn--primary" data-back>Back</button>
    </div>`;

function panelHtml(run) {
    const progress = Number.isFinite(run.progress) ? Math.round(run.progress * 100) : 0;
    const legs = Array.isArray(run.legs) ? run.legs : [];
    const origin = getTripOrigin(run);
    const multiLeg = legs.length > 1;
    const stops = legs.flatMap((leg) => (leg.run_stops || []).slice()
        .sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id))
        .map((s) => ({ ...s, _legName: leg.name || 'Leg' })));
    const typeOpts = ['<option value="">—</option>', ...STOP_TYPES.map((t) => `<option value="${t}">${t}</option>`)].join('');

    const stopRows = stops.map((s) => `
        <li class="lvr-stop lvr-stop--${escapeHtml(s.status || 'planned')}" data-stop="${s.id}">
            <span class="lvr-stop__name"><strong>${escapeHtml(s.name)}</strong>
            ${multiLeg ? `<span class="lvr-stop__leg">[${escapeHtml(s._legName)}]</span>` : ''}
            ${s.stop_type ? `<em>(${escapeHtml(s.stop_type)})</em>` : ''}</span>
            <span class="lvr-stop__status">${escapeHtml(s.status || 'planned')}</span>
            ${s.status !== 'skipped' && s.status !== 'completed'
                ? `<button type="button" class="lvr-btn lvr-btn--skip" data-skip="${s.id}">Skip</button>` : ''}
        </li>`).join('') || '<li class="lvr-empty">No stops on this run yet.</li>';

    return `
        <div class="lvr-head">
            <div>
                <h2 class="lvr-title">${escapeHtml(run.title)}</h2>
                <span class="lvr-badge lvr-badge--${escapeHtml(run.status)}">${escapeHtml(STATUS_LABEL[run.status] || run.status)}</span>
            </div>
            <div class="lvr-progress">
                <span class="lvr-progress__label">Progress</span>
                <progress class="lvr-progress__bar" max="100" value="${escapeHtml(progress)}"></progress>
                <span class="lvr-progress__num">${escapeHtml(progress)}%</span>
            </div>
        </div>
        <p class="lvr-origin" role="note">🚐 Route starts at: ${origin.firstStop ? `<strong>${escapeHtml(origin.firstStop.name)}</strong>` : 'no stop yet'}
            ${origin.startsAtOvernight ? `<span class="lvr-origin__warn">— that is an overnight stop. If you meant to start from home, end this run and add Home as the first stop of leg 1 in the Trip Editor.</span>` : ''}
        </p>
        <div class="lvr-actions">
            ${run.status === 'active'
                ? '<button type="button" class="lvr-btn lvr-btn--primary" data-status="paused">Pause</button>'
                : '<button type="button" class="lvr-btn lvr-btn--primary" data-status="active">Resume</button>'}
            <button type="button" class="lvr-btn lvr-btn--danger" data-status="ended">End Trip</button>
            <button type="button" class="lvr-btn" data-back>Back to Trips</button>
        </div>
        <p class="lvr-error" role="alert" hidden></p>
        <section class="lvr-gps" id="gps-source-slot"></section>
        <section class="lvr-stops">
            <h3>Stops</h3>
            <ol class="lvr-stoplist">${stopRows}</ol>
        </section>
        <section class="lvr-add">
            <h3>Add Unplanned Stop</h3>
            <form class="lvr-add__form" novalidate>
                <label>Leg <select name="leg_id">${legs.map((l) => `<option value="${l.id}"${l.id === run.cur_leg_id ? ' selected' : ''}>${escapeHtml(l.name || 'Leg')}</option>`).join('')}</select></label>
                <label>Position <select name="position"></select></label>
                <label>Search address <input type="search" name="addr_query" placeholder="Search address or place…" autocomplete="off"></label>
                <div class="lvr-add__results"></div>
                <label>Name <input name="name" required></label>
                <label>Latitude <input type="number" step="any" name="lat" required></label>
                <label>Longitude <input type="number" step="any" name="lng" required></label>
                <button type="button" class="lvr-btn" data-pick>Pick on Map</button>
                <label>Stop type <select name="stop_type">${typeOpts}</select></label>
                <button type="submit" class="lvr-btn lvr-btn--primary">Add Stop</button>
            </form>
            <p class="lvr-error" role="alert" hidden></p>
        </section>
        <section class="lvr-choices">
            <h3>Choices</h3>
            <p class="lvr-error" role="alert" hidden></p>
            <div id="live-choices-slot"></div>
        </section>`;
}

/**
 * @param {HTMLElement} container
 * @param {{ onDone?: () => void }} opts
 */
export async function renderLiveRunPanel(container, opts = {}) {
    const { onDone } = opts;
    const back = () => { if (typeof onDone === 'function') onDone(); };
    container.innerHTML = noRunHtml;

    let run;
    try {
        run = await apiGet('/api/runs/active');
    } catch (err) {
        if (err && err.status === 404) return; // keep the "No active run" view
        container.innerHTML = `<p class="lvr-error" role="alert">${escapeHtml(errorText(err))}</p>
            <button type="button" class="lvr-btn lvr-btn--primary" data-back>Back</button>`;
        return;
    }

    container.innerHTML = panelHtml(run);

    // Shared GPS (OwnTracks / parent beacon) settings; loads and handles its
    // own errors so a failure here never breaks the rest of the panel.
    const gpsSlot = container.querySelector('#gps-source-slot');
    if (gpsSlot) {
        renderGpsSourcePanel(gpsSlot).catch((err) => console.warn('Shared GPS panel failed:', err));
    }

    const addForm = container.querySelector('.lvr-add__form');
    const addrInput = addForm && addForm.querySelector('[name="addr_query"]');
    const addrResults = container.querySelector('.lvr-add__results');
    const suggestions = (addForm && addrInput && addrResults)
        ? attachAddressSearch({
            input: addrInput,
            resultsEl: addrResults,
            onPick: (result) => {
                addForm.elements.lat.value = result.lat;
                addForm.elements.lng.value = result.lng;
            },
        })
        : null;

    const legSelect = addForm && addForm.elements.leg_id;
    const positionSelect = addForm && addForm.elements.position;
    const populatePositions = (legId) => {
        if (!positionSelect) return;
        const leg = (Array.isArray(run.legs) ? run.legs : []).find((l) => l.id === legId);
        const legStops = (leg?.run_stops || []).slice().sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id));
        if (legStops.length === 0) {
            positionSelect.innerHTML = '<option value="0" selected>1 — First stop</option>';
            return;
        }
        let opts = `<option value="0">1 — Before ${escapeHtml(legStops[0].name)}</option>`;
        for (let i = 0; i < legStops.length; i++) {
            const isLast = i === legStops.length - 1;
            opts += `<option value="${i + 1}"${isLast ? ' selected' : ''}>${i + 2} — After ${escapeHtml(legStops[i].name)}${isLast ? ' (end)' : ''}</option>`;
        }
        positionSelect.innerHTML = opts;
    };
    if (legSelect) {
        populatePositions(Number(legSelect.value));
        legSelect.addEventListener('change', () => populatePositions(Number(legSelect.value)));
    }

    // --- Choice groups: status, picked choice label, and respond form ---
    const groups = (run.legs || []).flatMap((leg) => (leg.run_stops || [])
        .flatMap((stop) => stop.run_choice_groups || []));
    const states = new Map((Array.isArray(run.choice_states) ? run.choice_states : [])
        .map((state) => [state.group_id, state]));
    const slot = container.querySelector('#live-choices-slot');
    if (groups.length === 0) {
        slot.innerHTML = '<p class="lvr-muted">No choice groups on this run yet.</p>';
    } else {
        slot.innerHTML = groups.map((group) => {
            const state = states.get(group.id) || {};
            const status = state.status || 'available';
            const choices = Array.isArray(group.run_choices) ? group.run_choices : [];
            const picked = choices.find((c) => c.id === state.selected_choice_id);
            const showResponseForm = status === 'selected';
            return `
                <div class="lvr-choice lvr-choice--${escapeHtml(status)}" data-group="${escapeHtml(group.id)}">
                    <h4 class="lvr-choice__name">${escapeHtml(group.name)}
                        ${group.prompt_text ? `<small>${escapeHtml(group.prompt_text)}</small>` : ''}</h4>
                    <span class="lvr-badge lvr-choice__status lvr-choice__status--${escapeHtml(status)}">${escapeHtml(status)}</span>
                    ${picked
                        ? `<p class="lvr-choice__picked">Picked: <strong>${escapeHtml(picked.label)}</strong></p>`
                        : `<p class="lvr-muted">No choice picked yet.</p>`}
                    ${state.response
                        ? `<p class="lvr-choice__response">Response: ${escapeHtml(state.response)}</p>` : ''}
                    ${showResponseForm ? `
                    <form class="lvr-choice__respond" novalidate data-group="${escapeHtml(group.id)}">
                        <label>Response <input name="response" required placeholder="Tell the child…"></label>
                        <button type="submit" class="lvr-btn lvr-btn--primary">Send Response</button>
                    </form>` : ''}
                </div>`;
        }).join('');
    }

    const showError = (msg) => {
        const el = container.querySelector('.lvr-choices .lvr-error[role="alert"]');
        if (el) { el.textContent = msg; el.hidden = false; }
    };

    container.querySelector('.lvr-choices').addEventListener('submit', async (event) => {
        const form = event.target.closest('.lvr-choice__respond');
        if (!form) return;
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]');
        const response = form.elements.response.value.trim();
        if (!response) { submit.disabled = false; return showError('Response is required.'); }
        submit.disabled = true;
        try {
            await apiPost(
                `/api/runs/${run.id}/choice-groups/${form.dataset.group}/respond`,
                { response }
            );
            renderLiveRunPanel(container, opts);
        } catch (err) {
            submit.disabled = false;
            showError(errorText(err));
        }
    });

    container.onclick = async (event) => {
        const pickBtn = event.target.closest('[data-pick]');
        if (pickBtn && pickBtn.closest('.lvr-add__form')) {
            const pickedForm = pickBtn.closest('.lvr-add__form');
            openCoordinatePicker({
                lat: pickedForm.elements.lat.value !== '' ? Number(pickedForm.elements.lat.value) : null,
                lng: pickedForm.elements.lng.value !== '' ? Number(pickedForm.elements.lng.value) : null,
                onPick: (p) => { pickedForm.elements.lat.value = p.lat; pickedForm.elements.lng.value = p.lng; },
            });
            return;
        }
        const btn = event.target.closest('button[data-back], button[data-status], button[data-skip]');
        if (!btn) return;
        btn.disabled = true;
        try {
            if (btn.hasAttribute('data-back')) { back(); return; }
            if (btn.hasAttribute('data-status')) {
                await apiPatch(`/api/runs/${run.id}`, { status: btn.dataset.status });
                if (btn.dataset.status === 'ended') { back(); return; }
            } else {
                await apiPatch(`/api/runs/${run.id}`, { stops: [{ action: 'skip', stop_id: Number(btn.dataset.skip) }] });
            }
            renderLiveRunPanel(container, opts);
        } catch (err) {
            btn.disabled = false;
            showError(errorText(err));
        }
    };

    const form = addForm;
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]');
        const addError = form.parentElement.querySelector('.lvr-error');
        const bad = (msg) => {
            submit.disabled = false;
            if (addError) { addError.textContent = msg; addError.hidden = false; }
        };
        const name = form.elements.name.value.trim();
        const lat = Number(form.elements.lat.value);
        const lng = Number(form.elements.lng.value);
        if (!name) return bad('Name is required.');
        if (form.elements.lat.value === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) return bad('Latitude must be between -90 and 90.');
        if (form.elements.lng.value === '' || !Number.isFinite(lng) || lng < -180 || lng > 180) return bad('Longitude must be between -180 and 180.');
        const legs = Array.isArray(run.legs) ? run.legs : [];
        if (!legs.length) return bad('This run has no leg to attach the stop to.');
        const legId = Number(form.elements.leg_id.value);
        if (!Number.isInteger(legId) || legId <= 0) return bad('Please choose a leg for the new stop.');
        const leg = legs.find((l) => l.id === legId);
        const legStops = (leg?.run_stops || []).slice().sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id));
        const rawPos = Number(form.elements.position.value);
        const insertIdx = Number.isInteger(rawPos)
            ? Math.max(0, Math.min(rawPos, legStops.length))
            : legStops.length;
        const edits = [];
        for (let i = 0; i < insertIdx; i++) {
            if (legStops[i].sort_order !== i) {
                edits.push({ action: 'update', stop_id: legStops[i].id, sort_order: i });
            }
        }
        edits.push({
            action: 'add', leg_id: legId, name, lat, lng,
            stop_type: form.elements.stop_type.value || null,
            sort_order: insertIdx,
        });
        for (let i = insertIdx; i < legStops.length; i++) {
            if (legStops[i].sort_order !== i + 1) {
                edits.push({ action: 'update', stop_id: legStops[i].id, sort_order: i + 1 });
            }
        }
        submit.disabled = true;
        try {
            await apiPatch(`/api/runs/${run.id}`, { stops: edits });
            if (suggestions) suggestions.clear();
            renderLiveRunPanel(container, opts);
        } catch (err) { bad(errorText(err)); }
    });
}