/**
 * time_ref_editor.js — Parent Manager time-reference editor (Vanilla ES6+).
 *
 * renderTimeRefEditor(container, tripId):
 *   - GET /api/time-references?trip_id=<tripId> → list of
 *     { id, trip_id, name, minutes, icon } (trip_id === null = shared).
 *   - Renders a compact list with icon, name, minutes, a
 *     "Shared" / "This Trip" badge, and inline Edit (PATCH) / Delete (DELETE).
 *   - Add form (name, positive integer minutes, icon, "Shared across all trips"
 *     checkbox → trip_id: null | tripId) posts to POST /api/time-references.
 */

import { apiGet, apiPost, apiPatch, apiDelete } from '../services/api_client.js';
import { escapeHtml, errorText } from '../auth/auth_ui.js';

function renderRow(ref) {
    const shared = ref.trip_id === null;
    return `
        <li class="pe-row">
            <span class="pe-row__icon" aria-hidden="true">${escapeHtml(ref.icon || '⏰')}</span>
            <span class="pe-row__name">${escapeHtml(ref.name)}</span>
            <span class="pe-row__minutes">${Number.isFinite(ref.minutes) ? ref.minutes : ''} min</span>
            <span class="pe-row__badge${shared ? ' pe-row__badge--shared' : ''}">${shared ? 'Shared' : 'This Trip'}</span>
            <button class="pe-row__btn pe-row__btn--edit" type="button" data-edit="${ref.id}">Edit</button>
            <button class="pe-row__btn pe-row__btn--delete" type="button" data-delete="${ref.id}">Delete</button>
        </li>
    `;
}

function renderEditForm(ref) {
    const shared = ref.trip_id === null;
    return `
        <li class="pe-form pe-form--edit">
            <form class="pe-form__inner" data-edit-id="${ref.id}" novalidate>
                <label class="pe-field"><span>Name</span>
                    <input class="pe-input" type="text" name="name" value="${escapeHtml(ref.name)}" required /></label>
                <label class="pe-field"><span>Minutes</span>
                    <input class="pe-input" type="number" name="minutes" min="1" step="1" value="${ref.minutes}" required /></label>
                <label class="pe-field"><span>Icon</span>
                    <input class="pe-input" type="text" name="icon" value="${escapeHtml(ref.icon || '')}" maxlength="8" /></label>
                <label class="pe-check"><input type="checkbox" name="shared" ${shared ? 'checked' : ''} />
                    Shared across all trips</label>
                <p class="pe-form__error" role="alert" hidden></p>
                <div class="pe-form__actions">
                    <button class="pe-btn pe-btn--primary" type="submit">Save</button>
                    <button class="pe-btn" type="button" data-cancel>Cancel</button>
                </div>
            </form>
        </li>
    `;
}

function readForm(form, tripId) {
    const name = form.elements.name.value.trim();
    if (name === '') {
        return { ok: false, message: 'Name is required.' };
    }
    const minutes = parseInt(form.elements.minutes.value, 10);
    if (!Number.isInteger(minutes) || minutes <= 0) {
        return { ok: false, message: 'Minutes must be a positive whole number.' };
    }
    return {
        ok: true,
        payload: {
            name,
            minutes,
            icon: form.elements.icon.value.trim(),
            trip_id: form.elements.shared.checked ? null : tripId,
        },
    };
}

function showFormError(form, message) {
    const errorEl = form.querySelector('.pe-form__error');
    errorEl.textContent = message;
    errorEl.hidden = !message;
}

/**
 * Render the time-reference editor into `container`.
 *
 * @param {HTMLElement} container
 * @param {number} tripId Current trip id (used for trip-scoped references).
 */
export function renderTimeRefEditor(container, tripId) {
    if (!container) {
        throw new TypeError('renderTimeRefEditor requires a container element');
    }
    if (!Number.isInteger(tripId)) {
        throw new TypeError('renderTimeRefEditor requires an integer tripId');
    }

    container.classList.add('pe-editor');
    container.innerHTML = `
        <div class="pe-editor__head">
            <h2 class="pe-editor__title">Time References</h2>
            <button class="pe-btn pe-btn--toggle" type="button" aria-expanded="false">+ Add</button>
        </div>
        <p class="pe-status" role="status" hidden></p>
        <ul class="pe-list" aria-live="polite"></ul>
        <div class="pe-add" hidden>
            <form class="pe-form__inner" novalidate>
                <label class="pe-field"><span>Name</span>
                    <input class="pe-input" type="text" name="name" required /></label>
                <label class="pe-field"><span>Minutes</span>
                    <input class="pe-input" type="number" name="minutes" min="1" step="1" required /></label>
                <label class="pe-field"><span>Icon</span>
                    <input class="pe-input" type="text" name="icon" maxlength="8" /></label>
                <label class="pe-check"><input type="checkbox" name="shared" />
                    Shared across all trips</label>
                <p class="pe-form__error" role="alert" hidden></p>
                <div class="pe-form__actions">
                    <button class="pe-btn pe-btn--primary" type="submit">Add</button>
                    <button class="pe-btn" type="button" data-cancel>Cancel</button>
                </div>
            </form>
        </div>
    `;

    const list = container.querySelector('.pe-list');
    const status = container.querySelector('.pe-status');
    const addPanel = container.querySelector('.pe-add');
    const toggleBtn = container.querySelector('.pe-btn--toggle');
    const addForm = addPanel.querySelector('form');

    const setStatus = (message) => {
        status.textContent = message;
        status.hidden = !message;
    };

    const toggleAdd = (show) => {
        addPanel.hidden = !show;
        toggleBtn.setAttribute('aria-expanded', String(show));
        if (show) {
            addForm.querySelector('[name=name]').focus();
        }
    };

    async function loadList() {
        setStatus('Loading…');
        try {
            const refs = await apiGet(`/api/time-references?trip_id=${encodeURIComponent(tripId)}`);
            list.innerHTML = (refs || []).map(renderRow).join('');
            setStatus('');
        } catch (err) {
            setStatus(errorText(err));
        }
    }

    const setBusy = (form, busy, label) => {
        const btn = form.querySelector('[type=submit]');
        btn.disabled = busy;
        btn.textContent = busy ? 'Saving…' : label;
    };

    list.addEventListener('click', async (event) => {
        const editBtn = event.target.closest('[data-edit]');
        const deleteBtn = event.target.closest('[data-delete]');
        if (!editBtn && !deleteBtn) return;

        if (deleteBtn) {
            if (!window.confirm('Delete this time reference?')) return;
            try {
                await apiDelete(`/api/time-references/${deleteBtn.dataset.delete}`);
                await loadList();
            } catch (err) {
                setStatus(errorText(err));
            }
            return;
        }

        // Switch the list into an inline edit form for this reference.
        const id = Number(editBtn.dataset.edit);
        let ref;
        try {
            const refs = await apiGet(`/api/time-references?trip_id=${encodeURIComponent(tripId)}`);
            ref = (refs || []).find((r) => r.id === id);
            if (!ref) throw new Error('not_found');
        } catch (err) {
            setStatus(errorText(err));
            return;
        }
        list.innerHTML = renderEditForm(ref);
        list.querySelector('form').querySelector('[name=name]').focus();
    });

    const submitForm = async (form) => {
        const read = readForm(form, tripId);
        if (!read.ok) {
            showFormError(form, read.message);
            return;
        }
        showFormError(form, '');
        const editId = form.dataset.editId;
        setBusy(form, true, editId ? 'Save' : 'Add');
        try {
            if (editId) {
                await apiPatch(`/api/time-references/${editId}`, read.payload);
            } else {
                await apiPost('/api/time-references', read.payload);
            }
            form.reset();
            toggleAdd(false);
            await loadList();
        } catch (err) {
            showFormError(form, errorText(err));
        } finally {
            setBusy(form, false, editId ? 'Save' : 'Add');
        }
    };

    addForm.addEventListener('submit', (event) => {
        event.preventDefault();
        submitForm(addForm);
    });
    list.addEventListener('submit', (event) => {
        event.preventDefault();
        submitForm(event.target.closest('form'));
    });
    container.addEventListener('click', (event) => {
        if (event.target.closest('[data-cancel]')) {
            if (addPanel.querySelector('form')) {
                addForm.reset();
            }
            toggleAdd(false);
        }
    });
    toggleBtn.addEventListener('click', () => {
        toggleAdd(addPanel.hidden);
    });

    loadList();
}

export default renderTimeRefEditor;
