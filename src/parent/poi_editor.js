/**
 * poi_editor.js — Parent Manager POI editor (Vanilla ES6+).
 *
 * renderPoiEditor(container, trip, { onChanged }):
 *   - Lists trip.pois (sorted by sort_order) with name, category, linked leg
 *     name (or "Trip-wide"), unlock radius, Edit and Delete
 *     (confirm + DELETE /api/pois/:poiId), and a per-POI
 *     <div class="pe-poi-images-slot" data-poi-id="..."></div> placeholder.
 *   - One shared Add/Edit form: name, category (POICategory), optional leg_id,
 *     description, trivia, unlock_radius_m (positive int, default 500),
 *     sort_order, lat/lng + Pick on Map. Save posts to
 *     POST /api/trips/:tripId/pois or PATCH /api/pois/:poiId, then calls
 *     onChanged().
 */

import { apiPost, apiPatch, apiDelete } from '../services/api_client.js';
import { escapeHtml, errorText } from '../auth/auth_ui.js';
import { openCoordinatePicker } from '../parent/map_picker.js';
import { POICategory } from '../model/Constants.js';

const CATEGORIES = Object.values(POICategory);
const DEFAULT_RADIUS = 500;

function sortedPois(trip) {
    return [...(trip.pois || [])].sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id));
}

function legName(trip, legId) {
    if (legId === null || legId === undefined || legId === '') return 'Trip-wide';
    return (trip.legs || []).find((l) => l.id === legId)?.name || 'Trip-wide';
}

function poiRow(poi, trip) {
    return `<li data-poi="${poi.id}">
        <strong>${escapeHtml(poi.name)}</strong>
        <em>(${escapeHtml(poi.category || 'other')})</em>
        <span class="pe-poi__leg">${escapeHtml(legName(trip, poi.leg_id))}</span>
        <span class="pe-poi__radius">${poi.unlock_radius_m ?? DEFAULT_RADIUS}m</span>
        <span>
            <button type="button" data-edit="${poi.id}">Edit</button>
            <button type="button" data-del="${poi.id}">Delete</button>
        </span>
        <div class="pe-poi-images-slot" data-poi-id="${poi.id}"></div></li>`;
}

function poiForm(trip, editing) {
    const legs = trip.legs || [];
    const legOpts = [`<option value="">Trip-wide</option>`,
        ...legs.map((l) => `<option value="${l.id}" ${editing?.leg_id === l.id ? 'selected' : ''}>${escapeHtml(l.name)}</option>`)].join('');
    const catOpts = CATEGORIES.map((c) => `<option value="${c}" ${editing?.category === c ? 'selected' : ''}>${c}</option>`).join('');
    const v = (name) => (editing ? escapeHtml(editing[name] ?? '') : '');
    const radius = editing?.unlock_radius_m ?? DEFAULT_RADIUS;
    const sort = editing?.sort_order ?? (trip.pois?.length ?? 0);
    return `<form class="pe-form__inner" novalidate ${editing ? `data-edit-id="${editing.id}"` : ''}>
        <h4 class="pe-form__title">${editing ? 'Edit POI' : 'Add POI'}${editing ? ` — ${escapeHtml(editing.name || '')}` : ''}</h4>
        <label>Name <input name="name" value="${v('name')}" required></label>
        <label>Category <select name="category">${catOpts}</select></label>
        <label>Leg <select name="leg_id">${legOpts}</select></label>
        <label>Description <textarea name="description" rows="2">${v('description')}</textarea></label>
        <label>Trivia <textarea name="trivia" rows="2">${v('trivia')}</textarea></label>
        <label>Unlock radius (m) <input type="number" min="1" step="1" name="unlock_radius_m" value="${radius}" required></label>
        <label>Sort order <input type="number" step="1" name="sort_order" value="${sort}"></label>
        <label>Latitude <input type="number" step="any" name="lat" value="${editing?.lat ?? ''}" required></label>
        <label>Longitude <input type="number" step="any" name="lng" value="${editing?.lng ?? ''}" required></label>
        <button class="pe-btn" type="button" data-pick>Pick on Map</button>
        <p class="pe-form__error" role="alert" hidden></p>
        <div class="pe-form__actions"><button class="pe-btn pe-btn--primary" type="submit">${editing ? 'Save' : 'Add'}</button>
        <button class="pe-btn" type="button" data-cancel>Cancel</button></div></form>`;
}

function readForm(form) {
    const name = form.elements.name.value.trim();
    const lat = Number(form.elements.lat.value);
    const lng = Number(form.elements.lng.value);
    if (!name) return { ok: false, message: 'Name is required.' };
    if (form.elements.lat.value === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) return { ok: false, message: 'Latitude must be a number between -90 and 90.' };
    if (form.elements.lng.value === '' || !Number.isFinite(lng) || lng < -180 || lng > 180) return { ok: false, message: 'Longitude must be a number between -180 and 180.' };
    const radius = Number(form.elements.unlock_radius_m.value);
    if (!Number.isInteger(radius) || radius < 1) return { ok: false, message: 'Unlock radius must be a positive whole number (metres).' };
    const sort = Number(form.elements.sort_order.value);
    const legId = form.elements.leg_id.value === '' ? null : Number(form.elements.leg_id.value);
    return { ok: true, payload: {
        name, lat, lng,
        category: form.elements.category.value,
        leg_id: legId,
        description: form.elements.description.value.trim(),
        trivia: form.elements.trivia.value.trim() || null,
        unlock_radius_m: radius,
        sort_order: Number.isInteger(sort) ? sort : 0,
    } };
}

export function renderPoiEditor(container, trip, { onChanged } = {}) {
    if (!container) throw new TypeError('renderPoiEditor requires a container element');
    if (!trip || !Array.isArray(trip.pois)) throw new TypeError('renderPoiEditor requires a trip with a pois array');

    const refresh = () => { if (typeof onChanged === 'function') onChanged(); };
    const poiById = (id) => (trip.pois || []).find((p) => p.id === id) || null;
    const setError = (f, msg) => { const el = f.querySelector('.pe-form__error'); el.textContent = msg; el.hidden = !msg; };

    container.classList.add('pe-poi-editor');
    container.innerHTML = `<p class="pe-status" role="status" hidden></p>
        <ol class="pe-poi-list">${sortedPois(trip).map((p) => poiRow(p, trip)).join('') || '<li class="pe-poi-list__empty">No POIs yet.</li>'}</ol>
        <button class="pe-btn" type="button" data-toggle>+ Add POI</button>
        <div class="pe-add" hidden>${poiForm(trip, null)}</div>`;

    const addPanel = container.querySelector('.pe-add');
    const toggleBtn = container.querySelector('[data-toggle]');
    const updateToggle = () => { toggleBtn.textContent = addPanel.hidden ? '+ Add POI' : 'Close'; };
    let form = addPanel.querySelector('form');
    updateToggle();
    const openForm = (editing) => {
        form.outerHTML = poiForm(trip, editing);
        form = addPanel.querySelector('form');
        addPanel.hidden = false;
        addPanel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        updateToggle();
        form.querySelector('[name=name]').focus();
    };

    container.addEventListener('click', async (event) => {
        const status = (msg) => { const s = container.querySelector('.pe-status'); s.textContent = msg; s.hidden = !msg; };
        if (event.target.closest('[data-toggle]')) { addPanel.hidden ? openForm(null) : (addPanel.hidden = true, updateToggle()); return; }
        if (event.target.closest('[data-cancel]')) { addPanel.hidden = true; updateToggle(); return; }
        if (event.target.closest('[data-pick]')) {
            openCoordinatePicker({
                lat: form.elements.lat.value !== '' ? Number(form.elements.lat.value) : null,
                lng: form.elements.lng.value !== '' ? Number(form.elements.lng.value) : null,
                onPick: (p) => { form.elements.lat.value = p.lat; form.elements.lng.value = p.lng; },
            });
            return;
        }
        const editBtn = event.target.closest('[data-edit]');
        if (editBtn) { openForm(poiById(Number(editBtn.dataset.edit))); return; }
        const delBtn = event.target.closest('[data-del]');
        if (delBtn) {
            const id = Number(delBtn.dataset.del);
            if (!window.confirm(`Delete POI "${poiById(id)?.name || ''}"?`)) return;
            try { await apiDelete(`/api/pois/${id}`); refresh(); } catch (err) { status(errorText(err)); }
        }
    });

    container.addEventListener('submit', async (event) => {
        if (event.target !== form) return;
        event.preventDefault();
        const read = readForm(form);
        if (!read.ok) { setError(form, read.message); return; }
        setError(form, '');
        const submit = form.querySelector('[type=submit]');
        submit.disabled = true;
        try {
            if (form.dataset.editId) await apiPatch(`/api/pois/${form.dataset.editId}`, read.payload);
            else await apiPost(`/api/trips/${trip.id}/pois`, read.payload);
            addPanel.hidden = true;
            updateToggle();
            refresh();
        } catch (err) {
            setError(form, errorText(err));
        } finally {
            submit.disabled = false;
        }
    });
}

export default renderPoiEditor;
