/**
 * leg_editor.js — Parent Manager trip leg editor (Vanilla ES6+, no deps).
 *
 * renderLegEditor(container, trip, { onChanged }):
 *   - Renders trip.legs sorted by sort_order, one row per leg with:
 *       * inline Rename input + Save → PATCH /api/legs/:id { name }
 *       * Up / Down → swap sort_order with the adjacent leg via two
 *         PATCH /api/legs/:id { sort_order } calls
 *       * Delete → window.confirm + DELETE /api/legs/:id
 *   - Add Leg form (name; sort_order defaults to trip.legs.length) →
 *     POST /api/trips/:tripId/legs.
 *   - Every mutation calls onChanged(); API errors surface inline via
 *     errorText() from auth_ui.js.
 */

import { apiPost, apiPatch, apiDelete } from '../services/api_client.js';
import { escapeHtml, errorText } from '../auth/auth_ui.js';

function sortedLegs(trip) {
    return [...(trip.legs || [])].sort((a, b) => (a.sort_order - b.sort_order));
}

function legRow(leg) {
    return `
        <li class="pe-row" data-leg-id="${leg.id}">
            <input class="pe-input pe-leg__rename" type="text" value="${escapeHtml(leg.name)}" required />
            <button class="pe-btn pe-btn--primary pe-leg__save" type="button">Save</button>
            <button class="pe-btn pe-leg__up" type="button">Up</button>
            <button class="pe-btn pe-leg__down" type="button">Down</button>
            <button class="pe-btn pe-btn--danger pe-leg__delete" type="button">Delete</button>
            <p class="pe-form__error" role="alert" hidden></p>
        </li>
    `;
}

function showError(el, err) {
    el.textContent = errorText(err);
    el.hidden = false;
}

function clearError(el) {
    el.hidden = true;
    el.textContent = '';
}

function withBusy(btn, fn) {
    btn.disabled = true;
    return fn().finally(() => { btn.disabled = false; });
}

export function renderLegEditor(container, trip, { onChanged } = {}) {
    const notify = () => { if (typeof onChanged === 'function') { onChanged(); } };

    container.innerHTML = `
        <div class="pe-leg-editor">
            <ol class="pe-leg-editor__list"></ol>
            <form class="pe-form pe-leg-editor__add" novalidate>
                <label class="pe-field"><span>Leg name</span>
                    <input class="pe-input" type="text" name="name" required /></label>
                <p class="pe-form__error" role="alert" hidden></p>
                <button class="pe-btn pe-btn--primary" type="submit">Add Leg</button>
            </form>
        </div>
    `;

    const list = container.querySelector('.pe-leg-editor__list');
    const addForm = container.querySelector('.pe-leg-editor__add');
    const addError = addForm.querySelector('.pe-form__error');

    function render() {
        list.innerHTML = sortedLegs(trip).map(legRow).join('');
        list.querySelectorAll('.pe-row').forEach(wireRow);
    }

    function wireRow(row) {
        const legId = Number(row.dataset.legId);
        const errorEl = row.querySelector('.pe-form__error');
        const legs = sortedLegs(trip);
        const index = legs.findIndex((l) => l.id === legId);
        const leg = index >= 0 ? legs[index] : null;

        const upBtn = row.querySelector('.pe-leg__up');
        const downBtn = row.querySelector('.pe-leg__down');
        if (index <= 0) { upBtn.disabled = true; }
        if (index < 0 || index === legs.length - 1) { downBtn.disabled = true; }

        row.querySelector('.pe-leg__save').addEventListener('click', () => {
            const name = row.querySelector('.pe-leg__rename').value.trim();
            if (name === '') {
                showError(errorEl, new Error('Name is required.'));
                return;
            }
            withBusy(row.querySelector('.pe-leg__save'), async () => {
                try {
                    clearError(errorEl);
                    await apiPatch(`/api/legs/${legId}`, { name });
                    notify();
                } catch (err) {
                    showError(errorEl, err);
                }
            });
        });

        const swap = (other) => {
            withBusy(upBtn, async () => {
                try {
                    clearError(errorEl);
                    await Promise.all([
                        apiPatch(`/api/legs/${legId}`, { sort_order: other.sort_order }),
                        apiPatch(`/api/legs/${other.id}`, { sort_order: leg.sort_order }),
                    ]);
                    notify();
                } catch (err) {
                    showError(errorEl, err);
                }
            });
        };

        upBtn.addEventListener('click', () => {
            if (index > 0) { swap(legs[index - 1]); }
        });
        downBtn.addEventListener('click', () => {
            if (index >= 0 && index < legs.length - 1) { swap(legs[index + 1]); }
        });

        row.querySelector('.pe-leg__delete').addEventListener('click', () => {
            if (!window.confirm('Delete this leg?')) { return; }
            withBusy(row.querySelector('.pe-leg__delete'), async () => {
                try {
                    clearError(errorEl);
                    await apiDelete(`/api/legs/${legId}`);
                    notify();
                } catch (err) {
                    showError(errorEl, err);
                }
            });
        });
    }

    addForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = addForm.elements.name.value.trim();
        if (name === '') {
            showError(addError, new Error('Name is required.'));
            return;
        }
        withBusy(addForm.querySelector('button[type="submit"]'), async () => {
            try {
                clearError(addError);
                await apiPost(`/api/trips/${trip.id}/legs`, { name, sort_order: trip.legs.length });
                addForm.elements.name.value = '';
                notify();
            } catch (err) {
                showError(addError, err);
            }
        });
    });

    render();
}
