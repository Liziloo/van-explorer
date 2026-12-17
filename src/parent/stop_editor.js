/**
 * stop_editor.js — Parent Manager stops editor (Vanilla ES6+).
 *
 * renderStopEditor(container, trip, { onChanged }):
 *   - Lists each leg's stops (sorted by sort_order) with Up / Down
 *     (PATCH /api/stops/:stopId), Edit (fills the shared form), Delete
 *     (confirm + DELETE /api/stops/:stopId), and per-stop
 *     pe-stop-choices-slot / pe-stop-images-slot placeholders.
 *   - One shared Add/Edit form: leg select (new stops), name, stop_type,
 *     city/county/state, description, lat/lng + Pick on Map. Save posts to
 *     POST /api/legs/:legId/stops or PATCH /api/stops/:stopId, then calls
 *     onChanged().
 */

import { apiPost, apiPatch, apiDelete } from '../services/api_client.js';
import { escapeHtml, errorText } from '../auth/auth_ui.js';
import { openCoordinatePicker } from '../parent/map_picker.js';

const TYPES = ['destination', 'overnight', 'break', 'planned_stop', 'optional_stop'];

function stopRow(stop, leg) {
    const n = leg.stops.length;
    return `<li data-leg="${leg.id}" data-stop="${stop.id}">
        <strong>${escapeHtml(stop.name)}</strong>
        ${stop.stop_type ? `<em>(${escapeHtml(stop.stop_type)})</em>` : ''}
        <span>
            <button type="button" data-up="${stop.id}" ${n <= 1 ? 'disabled' : ''}>Up</button>
            <button type="button" data-down="${stop.id}" ${n <= 1 ? 'disabled' : ''}>Down</button>
            <button type="button" data-edit="${stop.id}">Edit</button>
            <button type="button" data-del="${stop.id}">Delete</button>
        </span>
        <div class="pe-stop-choices-slot" data-stop-id="${stop.id}"></div>
        <div class="pe-stop-images-slot" data-stop-id="${stop.id}"></div></li>`;
}

function legBlock(leg) {
    const stops = (leg.stops || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    return `<div class="pe-leg"><h3>${escapeHtml(leg.name)}</h3>
        <ol>${stops.map((s) => stopRow(s, leg)).join('') || '<li class="pe-leg__empty">No stops yet.</li>'}</ol></div>`;
}

function stopForm(legs, editing) {
    const legOpts = legs.map((l) => `<option value="${l.id}" ${(editing ? editing.leg_id : legs[0]?.id) === l.id ? 'selected' : ''}>${escapeHtml(l.name)}</option>`).join('');
    const typeOpts = [`<option value="">—</option>`, ...TYPES.map((t) => `<option value="${t}" ${editing?.stop_type === t ? 'selected' : ''}>${t}</option>`)].join('');
    const v = (name) => (editing ? escapeHtml(editing[name] ?? '') : '');
    return `<form class="pe-form__inner" novalidate ${editing ? `data-edit-id="${editing.id}"` : ''}>
        <h4 class="pe-form__title">${editing ? 'Edit Stop' : 'Add Stop'}${editing ? ` — ${escapeHtml(editing.name || '')}` : ''}</h4>
        <label>Leg <select name="leg_id" ${editing ? 'disabled' : ''}>${legOpts}</select></label>
        <label>Name <input name="name" value="${v('name')}" required></label>
        <label>Type <select name="stop_type">${typeOpts}</select></label>
        <label>City <input name="city" value="${v('city')}"></label>
        <label>County <input name="county" value="${v('county')}"></label>
        <label>State <input name="state" value="${v('state')}" maxlength="2"></label>
        <label>Description <textarea name="description" rows="2">${v('description')}</textarea></label>
        <label>Latitude <input type="number" step="any" name="lat" value="${editing?.lat ?? ''}" required></label>
        <label>Longitude <input type="number" step="any" name="lng" value="${editing?.lng ?? ''}" required></label>
        <button class="pe-btn" type="button" data-pick>Pick on Map</button>
        <p class="pe-form__error" role="alert" hidden></p>
        <div class="pe-form__actions"><button class="pe-btn pe-btn--primary" type="submit">${editing ? 'Save' : 'Add'}</button>
        <button class="pe-btn" type="button" data-cancel>Cancel</button></div></form>`;
}

function readForm(form) {
    const name = form.elements.name.value.trim();
    const legId = Number(form.elements.leg_id.value);
    const lat = Number(form.elements.lat.value);
    const lng = Number(form.elements.lng.value);
    if (!name) return { ok: false, message: 'Name is required.' };
    if (!Number.isInteger(legId) || legId <= 0) return { ok: false, message: 'Leg is required.' };
    if (form.elements.lat.value === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) return { ok: false, message: 'Latitude must be a number between -90 and 90.' };
    if (form.elements.lng.value === '' || !Number.isFinite(lng) || lng < -180 || lng > 180) return { ok: false, message: 'Longitude must be a number between -180 and 180.' };
    return { ok: true, legId, payload: {
        name, lat, lng,
        city: form.elements.city.value.trim() || null,
        county: form.elements.county.value.trim() || null,
        state: form.elements.state.value.trim() || null,
        stop_type: form.elements.stop_type.value || null,
        description: form.elements.description.value.trim(),
    } };
}

export function renderStopEditor(container, trip, { onChanged } = {}) {
    if (!container) throw new TypeError('renderStopEditor requires a container element');
    if (!trip || !Array.isArray(trip.legs) || trip.legs.length === 0) {
        container.classList.add('pe-stop-editor');
        container.innerHTML = '<p class="pe-status" role="status">Add a leg above before adding stops.</p>';
        return;
    }
    const refresh = () => { if (typeof onChanged === 'function') onChanged(); };
    const stopById = (id) => trip.legs.flatMap((l) => l.stops || []).find((s) => s.id === id) || null;
    const error = (f, msg) => { const el = f.querySelector('.pe-form__error'); el.textContent = msg; el.hidden = !msg; };

    container.classList.add('pe-stop-editor');
    container.innerHTML = `<p class="pe-status" role="status" hidden></p>${trip.legs.map(legBlock).join('')}
        <button class="pe-btn" type="button" data-toggle>+ Add Stop</button>
        <div class="pe-add" hidden>${stopForm(trip.legs, null)}</div>`;

    const addPanel = container.querySelector('.pe-add');
    const toggleBtn = container.querySelector('[data-toggle]');
    const updateToggle = () => { toggleBtn.textContent = addPanel.hidden ? '+ Add Stop' : 'Close'; };
    let form = addPanel.querySelector('form');
    updateToggle();
    const openForm = (editing) => {
        form.outerHTML = stopForm(trip.legs, editing);
        form = addPanel.querySelector('form');
        addPanel.hidden = false;
        addPanel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        updateToggle();
        form.querySelector('[name=name]').focus();
    };

    container.addEventListener('click', async (event) => {
        const status = (msg) => { const s = container.querySelector('.pe-status'); s.textContent = msg; s.hidden = !msg; };
        if (event.target.closest('[data-toggle]')) { if (addPanel.hidden) { openForm(null); } else { addPanel.hidden = true; updateToggle(); } return; }
        if (event.target.closest('[data-cancel]')) { addPanel.hidden = true; updateToggle(); return; }
        if (event.target.closest('[data-pick]')) {
            openCoordinatePicker({
                lat: form.elements.lat.value !== '' ? Number(form.elements.lat.value) : null,
                lng: form.elements.lng.value !== '' ? Number(form.elements.lng.value) : null,
                onPick: (p) => {
                    form.elements.lat.value = p.lat; form.elements.lng.value = p.lng;
                    for (const field of ['city', 'county', 'state']) {
                        if (p[field] && !form.elements[field].value.trim()) form.elements[field].value = p[field];
                    }
                },
            });
            return;
        }
        const dir = event.target.closest('[data-up]') ? -1 : event.target.closest('[data-down]') ? 1 : 0;
        if (dir) {
            const btn = event.target.closest(dir < 0 ? '[data-up]' : '[data-down]');
            const id = Number(btn.dataset.up ?? btn.dataset.down);
            const leg = trip.legs.find((l) => l.id === Number(btn.closest('li').dataset.leg));
            const stops = leg.stops.slice().sort((a, b) => a.sort_order - b.sort_order);
            const i = stops.findIndex((s) => s.id === id);
            const j = i + dir;
            if (i < 0 || j < 0 || j >= stops.length) return;
            [stops[i], stops[j]] = [stops[j], stops[i]];
            try {
                for (const [k, s] of stops.entries()) await apiPatch(`/api/stops/${s.id}`, { sort_order: k });
                refresh();
            } catch (err) { status(errorText(err)); }
            return;
        }
        const editBtn = event.target.closest('[data-edit]');
        if (editBtn) { openForm(stopById(Number(editBtn.dataset.edit))); return; }
        const delBtn = event.target.closest('[data-del]');
        if (delBtn) {
            const id = Number(delBtn.dataset.del);
            if (!window.confirm(`Delete stop "${stopById(id)?.name || ''}"?`)) return;
            try { await apiDelete(`/api/stops/${id}`); refresh(); } catch (err) { status(errorText(err)); }
        }
    });

    container.addEventListener('submit', async (event) => {
        if (event.target !== form) return;
        event.preventDefault();
        const read = readForm(form);
        if (!read.ok) { error(form, read.message); return; }
        error(form, '');
        const submit = form.querySelector('[type=submit]');
        submit.disabled = true;
        try {
            if (form.dataset.editId) await apiPatch(`/api/stops/${form.dataset.editId}`, read.payload);
            else await apiPost(`/api/legs/${read.legId}/stops`, read.payload);
            addPanel.hidden = true;
            updateToggle();
            refresh();
        } catch (err) {
            error(form, errorText(err));
        } finally {
            submit.disabled = false;
        }
    });
}

export default renderStopEditor;
