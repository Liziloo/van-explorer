/**
 * trip_list.js — Parent Manager trip list UI (Vanilla ES6+, no dependencies).
 *
 * renderTripList(container, { onEditTrip, onStartRun, onOpenThemeColors, onOpenUsers }):
 *   - Loads GET /api/trips and renders each trip's name, description, and
 *     updated timestamp as a card in a list.
 *   - "Create New Trip" form: POST /api/trips with name, description?, sort_order.
 *   - Per trip: Edit (delegates to onEditTrip(trip.id)),
 *     Duplicate (POST /api/trips/:id/duplicate), Delete (window.confirm,
 *     DELETE /api/trips/:id), and a "Start Trip Run" button (POST
 *     /api/trips/:id/runs, then onStartRun()).
 *   - On load, checks GET /api/runs/active; if a run is active, shows a
 *     "View Active Run" button in the header (calls onStartRun()).
 *   - All API validation/auth errors surface inline (per-action error slot +
 *     a shared error banner), reusing errorText() from auth_ui.js.
 *
 * Markup is scoped under .pe-trip-… classes and styled in styles/parent.css.
 */

import { apiGet, apiPost, apiDelete } from '../services/api_client.js';
import { ApiClientError } from '../services/api_client.js';
import { errorText } from '../auth/auth_ui.js';

/**
 * Format a trip `updated_at` value for display (falls back gracefully if the
 * field is missing or not a valid date).
 * @param {string|number|Date|null|undefined} value
 * @returns {string}
 */
function formatUpdatedAt(value) {
    if (value == null || value === '') {
        return '';
    }
    const d = (value instanceof Date) ? value : new Date(value);
    if (Number.isNaN(d.getTime())) {
        return String(value);
    }
    return d.toLocaleString();
}

/**
 * Render a single trip card into `ul`.
 *
 * @param {HTMLElement} ul
 * @param {{ id: number, name?: string, description?: string|null, sort_order?: number, updated_at?: string|null }} trip
 * @param {{
 *   onEditTrip?: (tripId: number) => void,
 *   onStartRun?: () => void,
 *   showBanner: (message: string) => void,
 *   refresh: () => Promise<void>,
 * }} handlers
 */
function renderTripCard(ul, trip, handlers) {
    const { onEditTrip, onStartRun, showBanner, refresh } = handlers;

    const li = document.createElement('li');
    li.className = 'pe-trip-card';
    li.dataset.tripId = trip.id;
    li.innerHTML = `
        <div class="pe-trip-card__body">
            <p class="pe-trip-card__name"></p>
            <p class="pe-trip-card__desc" hidden></p>
            <p class="pe-trip-card__meta"></p>
            <p class="pe-trip-card__error" role="alert" hidden></p>
        </div>
        <div class="pe-trip-card__actions">
            <button type="button" class="pe-btn pe-btn--secondary pe-trip-card__btn pe-trip-card__btn--edit">Edit</button>
            <button type="button" class="pe-btn pe-btn--secondary pe-trip-card__btn pe-trip-card__btn--duplicate">Duplicate</button>
            <button type="button" class="pe-btn pe-btn--danger pe-trip-card__btn pe-trip-card__btn--delete">Delete</button>
            <button type="button" class="pe-btn pe-trip-card__btn pe-trip-card__btn--run">Start Trip Run</button>
        </div>
    `;

    const nameEl = li.querySelector('.pe-trip-card__name');
    const descEl = li.querySelector('.pe-trip-card__desc');
    const metaEl = li.querySelector('.pe-trip-card__meta');
    const errorEl = li.querySelector('.pe-trip-card__error');
    const editBtn = li.querySelector('.pe-trip-card__btn--edit');
    const duplicateBtn = li.querySelector('.pe-trip-card__btn--duplicate');
    const deleteBtn = li.querySelector('.pe-trip-card__btn--delete');
    const runBtn = li.querySelector('.pe-trip-card__btn--run');

    const name = (trip.name && String(trip.name).trim() !== '') ? trip.name : `Trip #${trip.id}`;
    nameEl.textContent = name;

    const desc = (trip.description != null) ? String(trip.description).trim() : '';
    if (desc !== '') {
        descEl.textContent = desc;
        descEl.hidden = false;
    }

    const metaBits = [];
    if (typeof trip.sort_order === 'number') {
        metaBits.push(`Order ${trip.sort_order}`);
    }
    const updated = formatUpdatedAt(trip.updated_at);
    if (updated) {
        metaBits.push(`Updated ${updated}`);
    }
    if (metaBits.length > 0) {
        metaEl.textContent = metaBits.join(' · ');
    }

    function showError(err) {
        errorEl.textContent = errorText(err);
        errorEl.hidden = false;
        showBanner(errorText(err));
    }

    function clearError() {
        errorEl.textContent = '';
        errorEl.hidden = true;
    }

    function setButtonsDisabled(disabled) {
        editBtn.disabled = disabled;
        duplicateBtn.disabled = disabled;
        deleteBtn.disabled = disabled;
        runBtn.disabled = disabled;
    }

    editBtn.addEventListener('click', () => {
        clearError();
        if (typeof onEditTrip === 'function') {
            onEditTrip(trip.id);
        } else {
            showError(new ApiClientError(0, { error: 'no_editor' }));
        }
    });

    duplicateBtn.addEventListener('click', async () => {
        clearError();
        setButtonsDisabled(true);
        duplicateBtn.textContent = 'Duplicating…';
        try {
            await apiPost(`/api/trips/${trip.id}/duplicate`, {});
            await refresh();
        } catch (err) {
            showError(err);
        } finally {
            setButtonsDisabled(false);
            duplicateBtn.textContent = 'Duplicate';
        }
    });

    deleteBtn.addEventListener('click', async () => {
        clearError();
        if (!window.confirm(`Delete "${name}"? This removes the trip definition and cannot be undone.`)) {
            return;
        }
        setButtonsDisabled(true);
        deleteBtn.textContent = 'Deleting…';
        try {
            await apiDelete(`/api/trips/${trip.id}`);
            await refresh();
        } catch (err) {
            showError(err);
        } finally {
            setButtonsDisabled(false);
            deleteBtn.textContent = 'Delete';
        }
    });

    runBtn.addEventListener('click', async () => {
        clearError();
        setButtonsDisabled(true);
        runBtn.textContent = 'Checking…';
        let activeRun = null;
        try {
            activeRun = await apiGet('/api/runs/active');
        } catch (err) {
            if (err && err.status === 404) {
                activeRun = null;
            } else {
                showError(err);
                setButtonsDisabled(false);
                runBtn.textContent = 'Start Trip Run';
                return;
            }
        }
        let confirmMessage;
        if (activeRun) {
            const activeTitle = (activeRun.title && String(activeRun.title).trim()) || `Run #${activeRun.id}`;
            confirmMessage = `WARNING: "${activeTitle}" is currently ${activeRun.status || 'active'}.\n\nStarting a run for "${name}" will END "${activeTitle}" and discard its live progress.\n\nEnd "${activeTitle}" and start "${name}"?`;
        } else {
            confirmMessage = `Start a run for "${name}"?`;
        }
        if (!window.confirm(confirmMessage)) {
            setButtonsDisabled(false);
            runBtn.textContent = 'Start Trip Run';
            return;
        }
        runBtn.textContent = 'Starting…';
        try {
            await apiPost(`/api/trips/${trip.id}/runs`, {});
            if (typeof onStartRun === 'function') {
                onStartRun();
            } else {
                showBanner('Trip run started.');
                await refresh();
            }
        } catch (err) {
            showError(err);
        } finally {
            setButtonsDisabled(false);
            runBtn.textContent = 'Start Trip Run';
        }
    });

    ul.appendChild(li);
}


/**
 * Render the Parent Manager trip list into `container`.
 *
 * The container is fully rebuilt on every call: a "Create New Trip" form,
 * a shared error banner, and the list of saved trips (name, description,
 * updated timestamp) with per-trip Edit / Duplicate / Delete / Start Trip Run
 * actions.
 *
 * @param {HTMLElement} container  e.g. the #parent-app element.
 * @param {{ onEditTrip?: (tripId: number) => void, onStartRun?: () => void, onOpenThemeColors?: () => void, onOpenUsers?: () => void }} [options]
 *        onEditTrip is invoked with the trip id when its Edit button is
 *        clicked. (The full trip editor lands in Step 4.2b — until then the
 *        bootstrap shows a temporary notice.)
 *        onStartRun is invoked after a trip run is started (or when
 *        "View Active Run" is clicked for an already-active run) so the
 *        caller can navigate to the live run panel.
 *        onOpenThemeColors is invoked by the "Theme Colors" button so the
 *        caller (app_bootstrap.js, parent role) can open renderThemeEditor
 *        inside #parent-app.
 *        onOpenUsers is invoked by the "Manage Users" button so the caller
 *        can open renderUserManager inside #parent-app.
 */
export async function renderTripList(container, options = {}) {
    if (!container) {
        throw new TypeError('renderTripList requires a container element');
    }
    const { onEditTrip, onStartRun, onOpenThemeColors, onOpenUsers } = options;

    container.innerHTML = '';
    container.classList.add('parent-app');

    const panel = document.createElement('div');
    panel.className = 'parent-app__panel';
    panel.innerHTML = `
        <h2>Trip Management</h2>
        <p class="pe-triplist__banner" role="alert" hidden></p>
        <div class="pe-triplist__header">
            <button type="button" class="pe-btn pe-btn--primary pe-triplist__view-run" hidden>View Active Run</button>
            <button type="button" class="pe-btn pe-btn--secondary pe-triplist__theme-colors">Theme Colors</button>
            <button type="button" class="pe-btn pe-btn--secondary pe-triplist__manage-users">Manage Users</button>
        </div>

        <section class="pe-trip-create" aria-labelledby="pe-trip-create-title">
            <h3 id="pe-trip-create-title" class="pe-trip-create__title">Create New Trip</h3>
            <form class="pe-form pe-trip-create__form" novalidate>
                <div class="pe-field">
                    <label class="pe-label" for="pe-trip-name">Name</label>
                    <input class="pe-input" type="text" id="pe-trip-name" name="name" required />
                    <p class="pe-field-error" role="alert" hidden></p>
                </div>
                <div class="pe-field">
                    <label class="pe-label" for="pe-trip-description">Description <span class="pe-label__optional">(optional)</span></label>
                    <textarea class="pe-textarea" id="pe-trip-description" name="description" rows="3"></textarea>
                </div>
                <div class="pe-field">
                    <label class="pe-label" for="pe-trip-sort-order">Sort Order</label>
                    <input class="pe-input" type="number" step="1" id="pe-trip-sort-order" name="sort_order" />
                    <p class="pe-field-error" role="alert" hidden></p>
                </div>
                <p class="pe-form-error" role="alert" hidden></p>
                <div class="pe-actions">
                    <button class="pe-btn" type="submit">Create Trip</button>
                </div>
            </form>
        </section>

        <section class="pe-trips" aria-labelledby="pe-trips-title">
            <h3 id="pe-trips-title" class="pe-trips__title">Your Trips</h3>
            <p class="pe-trips__status" role="status">Loading trips…</p>
            <ul class="pe-trip-list pe-list" role="list"></ul>
        </section>
    `;

    const banner = panel.querySelector('.pe-triplist__banner');
    const viewRunBtn = panel.querySelector('.pe-triplist__view-run');
    const nameInput = panel.querySelector('#pe-trip-name');
    const descInput = panel.querySelector('#pe-trip-description');
    const sortOrderInput = panel.querySelector('#pe-trip-sort-order');
    const nameError = nameInput.closest('.pe-field').querySelector('.pe-field-error');
    const sortOrderError = sortOrderInput.closest('.pe-field').querySelector('.pe-field-error');
    const formError = panel.querySelector('.pe-form-error');
    const submitBtn = panel.querySelector('.pe-trip-create__form .pe-btn');
    const statusEl = panel.querySelector('.pe-trips__status');
    const listEl = panel.querySelector('.pe-trip-list');

    function showBanner(message) {
        banner.textContent = message;
        banner.hidden = !message;
    }

    viewRunBtn.addEventListener('click', () => {
        if (typeof onStartRun === 'function') {
            onStartRun();
        }
    });

    const themeColorsBtn = panel.querySelector('.pe-triplist__theme-colors'); // opens theme_editor.js
    themeColorsBtn.addEventListener('click', () => {
        if (typeof onOpenThemeColors === 'function') {
            onOpenThemeColors();
        } else {
            showBanner('Theme Colors is unavailable right now.');
        }
    });

    const manageUsersBtn = panel.querySelector('.pe-triplist__manage-users'); // opens user_manager.js
    manageUsersBtn.addEventListener('click', () => {
        if (typeof onOpenUsers === 'function') {
            onOpenUsers();
        } else {
            showBanner('Manage Users is unavailable right now.');
        }
    });

    function setFieldError(inputEl, errorEl, message) {
        if (message) {
            errorEl.textContent = message;
            errorEl.hidden = false;
            inputEl.classList.add('pe-input-invalid');
        } else {
            errorEl.textContent = '';
            errorEl.hidden = true;
            inputEl.classList.remove('pe-input-invalid');
        }
    }

    function clearFormErrors() {
        setFieldError(nameInput, nameError, '');
        setFieldError(sortOrderInput, sortOrderError, '');
        formError.textContent = '';
        formError.hidden = true;
    }

    function setFormError(message) {
        formError.textContent = message;
        formError.hidden = !message;
    }

    /**
     * Load GET /api/trips and (re)render the trip list.
     * @returns {Promise<void>}
     */
    async function loadTrips() {
        statusEl.textContent = 'Loading trips…';
        statusEl.hidden = false;
        try {
            const result = await apiGet('/api/trips');
            const trips = Array.isArray(result)
                ? result
                : (result && Array.isArray(result.trips)) ? result.trips : [];

            listEl.innerHTML = '';
            if (trips.length === 0) {
                statusEl.textContent = 'No trips yet — create your first one above.';
                statusEl.hidden = false;
            } else {
                statusEl.hidden = true;
                for (const trip of trips) {
                    renderTripCard(listEl, trip, { onEditTrip, onStartRun, showBanner, refresh: loadTrips });
                }
            }
        } catch (err) {
            listEl.innerHTML = '';
            statusEl.textContent = errorText(err);
            statusEl.hidden = false;
            showBanner(errorText(err));
        }
    }

    const createForm = panel.querySelector('.pe-trip-create__form');
    createForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFormErrors();
        showBanner('');

        const name = nameInput.value.trim();
        const description = descInput.value.trim();
        const sortOrderRaw = sortOrderInput.value.trim();
        const sortOrder = sortOrderRaw === '' ? null : Number(sortOrderRaw);

        if (name === '') {
            setFieldError(nameInput, nameError, 'Trip name is required.');
            nameInput.focus();
            return;
        }
        if (sortOrderRaw !== '' && (!Number.isFinite(sortOrder) || !Number.isInteger(sortOrder))) {
            setFieldError(sortOrderInput, sortOrderError, 'Sort order must be a whole number.');
            sortOrderInput.focus();
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Creating…';
        const body = { name, description };
        if (sortOrder !== null) {
            body.sort_order = sortOrder;
        }
        try {
            await apiPost('/api/trips', body);
            createForm.reset();
            await loadTrips();
        } catch (err) {
            if (err instanceof ApiClientError && err.status === 400 && err.field && err.field !== 'body') {
                if (err.field === 'name') {
                    setFieldError(nameInput, nameError, 'Please provide a valid trip name.');
                    nameInput.focus();
                } else if (err.field === 'sort_order') {
                    setFieldError(sortOrderInput, sortOrderError, 'Sort order must be a whole number.');
                    sortOrderInput.focus();
                } else {
                    setFormError(errorText(err));
                }
            } else {
                setFormError(errorText(err));
            }
            showBanner(errorText(err));
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Create Trip';
        }
    });

    container.appendChild(panel);
    try {
        await apiGet('/api/runs/active');
        viewRunBtn.hidden = false;
    } catch (err) {
        if (!(err instanceof ApiClientError && err.status === 404)) {
            showBanner(errorText(err));
        }
    }
    await loadTrips();
    nameInput.focus();
}

export default renderTripList;
