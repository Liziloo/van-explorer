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
 *   - Leaves <div id="live-choices-slot"> in place for Step 6.2a-2.
 */

import { apiGet, apiPatch } from '../services/api_client.js';
import { escapeHtml, errorText } from '../auth/auth_ui.js';

const STATUS_LABEL = { active: 'Active', paused: 'Paused', ended: 'Ended' };
const STOP_TYPES = ['destination', 'overnight', 'break', 'planned_stop', 'optional_stop'];

const noRunHtml = `
    <div class="lvr-empty-state">
        <h2 class="lvr-title">No active run</h2>
        <p class="lvr-muted">Start a trip to see live run controls here.</p>
        <button type="button" class="lvr-btn lvr-btn--primary" data-back>Back</button>
    </div>`;

function panelHtml(run) {
    const progress = Number.isFinite(run.progress) ? Math.round(run.progress) : 0;
    const legs = Array.isArray(run.legs) ? run.legs : [];
    const stops = legs.flatMap((leg) => (leg.run_stops || []).map((s) => s))
        .sort((a, b) => a.sort_order - b.sort_order);
    const typeOpts = ['<option value="">—</option>', ...STOP_TYPES.map((t) => `<option value="${t}">${t}</option>`)].join('');

    const stopRows = stops.map((s) => `
        <li class="lvr-stop lvr-stop--${escapeHtml(s.status || 'planned')}" data-stop="${s.id}">
            <span class="lvr-stop__name"><strong>${escapeHtml(s.name)}</strong>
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
        <div class="lvr-actions">
            ${run.status === 'active'
                ? '<button type="button" class="lvr-btn lvr-btn--primary" data-status="paused">Pause</button>'
                : '<button type="button" class="lvr-btn lvr-btn--primary" data-status="active">Resume</button>'}
            <button type="button" class="lvr-btn lvr-btn--danger" data-status="ended">End Trip</button>
            <button type="button" class="lvr-btn" data-back>Back to Trips</button>
        </div>
        <p class="lvr-error" role="alert" hidden></p>
        <section class="lvr-stops">
            <h3>Stops</h3>
            <ol class="lvr-stoplist">${stopRows}</ol>
        </section>
        <section class="lvr-add">
            <h3>Add Unplanned Stop</h3>
            <form class="lvr-add__form" novalidate>
                <label>Name <input name="name" required></label>
                <label>Latitude <input type="number" step="any" name="lat" required></label>
                <label>Longitude <input type="number" step="any" name="lng" required></label>
                <label>Stop type <select name="stop_type">${typeOpts}</select></label>
                <button type="submit" class="lvr-btn lvr-btn--primary">Add Stop</button>
            </form>
            <p class="lvr-error" role="alert" hidden></p>
        </section>
        <div id="live-choices-slot"></div>`;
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

    const showError = (msg) => {
        const el = container.querySelector('.lvr-error[role="alert"]');
        if (el) { el.textContent = msg; el.hidden = false; }
    };

    container.addEventListener('click', async (event) => {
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
    });

    const form = container.querySelector('.lvr-add__form');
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
        const legId = Number.isInteger(run.cur_leg_id) ? run.cur_leg_id : (legs[0] ? legs[0].id : undefined);
        if (legId === undefined) return bad('This run has no leg to attach the stop to.');
        submit.disabled = true;
        try {
            await apiPatch(`/api/runs/${run.id}`, { stops: [{
                action: 'add', leg_id: legId, name, lat, lng,
                stop_type: form.elements.stop_type.value || null,
            }] });
            renderLiveRunPanel(container, opts);
        } catch (err) { bad(errorText(err)); }
    });
}