/**
 * trip_editor.js — Parent Manager trip editor UI (Vanilla ES6+, no dependencies).
 *
 * renderTripEditor(container, tripId, { onBack }):
 *   - Loads GET /api/trips/:id → { id, name, description, sort_order,
 *     legs, pois, images, time_references }.
 *   - Renders a header with "Back to Trips" (window.confirm when the
 *     metadata form has unsaved edits), a trip metadata form
 *     (name, description, sort_order) with Save (PATCH /api/trips/:id)
 *     and Cancel (reset fields), and three empty editor slots
 *     (#legs-editor-slot, #stop-poi-editor-slot, #time-ref-editor-slot).
 *   - #legs-editor-slot mounts renderLegEditor; #time-ref-editor-slot
 *     mounts renderTimeRefEditor.
 *   - #stop-poi-editor-slot renders renderStopEditor then renderPoiEditor
 *     (both with { onChanged: () => reload() }) and, for every stop,
 *     mounts renderChoiceEditor into its .pe-stop-choices-slot and
 *     renderImagePicker('stop_id') into its .pe-stop-images-slot; for
 *     every POI it mounts renderImagePicker('poi_id') into its
 *     .pe-poi-images-slot.
 *
 * Markup is scoped under .pe-trip-editor… classes and styled in styles/parent.css.
 */

import { apiGet, apiPatch } from '../services/api_client.js';
import { errorText } from '../auth/auth_ui.js';
import { renderLegEditor } from './leg_editor.js';
import { renderTimeRefEditor } from './time_ref_editor.js';
import { renderStopEditor } from './stop_editor.js';
import { renderPoiEditor } from './poi_editor.js';
import { renderChoiceEditor } from './choice_editor.js';
import { renderImagePicker } from './image_picker.js';

/**
 * Render the full trip editor into `container`.
 *
 * @param {HTMLElement} container
 * @param {number} tripId
 * @param {{ onBack?: () => void }} [options]
 */
export function renderTripEditor(container, tripId, { onBack } = {}) {
    if (!container) {
        throw new TypeError('renderTripEditor requires a container element');
    }
    if (!Number.isInteger(tripId)) {
        throw new TypeError('renderTripEditor requires an integer tripId');
    }

    container.innerHTML = `\n
        <section class="pe-trip-editor" aria-labelledby="pe-trip-editor-title">
            <header class="pe-trip-editor__header">
                <button type="button" class="pe-btn pe-btn--secondary pe-trip-editor__back">Back to Trips</button>
                <h2 id="pe-trip-editor-title" class="pe-trip-editor__title"></h2>
            </header>
            <p class="pe-trip-editor__status" role="status">Loading trip…</p>
            <p class="pe-trip-editor__error" role="alert" hidden></p>

            <form class="pe-form pe-trip-editor__form" novalidate>
                <div class="pe-field">
                    <label class="pe-label" for="pe-trip-ed-name">Name</label>
                    <input class="pe-input" type="text" id="pe-trip-ed-name" name="name" required />
                </div>
                <div class="pe-field">
                    <label class="pe-label" for="pe-trip-ed-description">Description <span class="pe-label__optional">(optional)</span></label>
                    <textarea class="pe-textarea" id="pe-trip-ed-description" name="description" rows="3"></textarea>
                </div>
                <div class="pe-field">
                    <label class="pe-label" for="pe-trip-ed-sort-order">Sort Order</label>
                    <input class="pe-input" type="number" step="1" id="pe-trip-ed-sort-order" name="sort_order" />
                </div>
                <p class="pe-form-error" role="alert" hidden></p>
                <div class="pe-actions">
                    <button class="pe-btn" type="submit">Save</button>
                    <button class="pe-btn pe-btn--secondary" type="button">Cancel</button>
                    <span class="pe-save-status" role="status" hidden></span>
                </div>
            </form>

            <div class="pe-trip-editor__slots">
                <div id="legs-editor-slot" class="pe-trip-editor__slot"></div>
                <div id="stop-poi-editor-slot" class="pe-trip-editor__slot"></div>
                <div id="time-ref-editor-slot" class="pe-trip-editor__slot"></div>
            </div>
        </section>\n
    `;

    const statusEl = container.querySelector('.pe-trip-editor__status');
    const loadErrorEl = container.querySelector('.pe-trip-editor__error');
    const titleEl = container.querySelector('.pe-trip-editor__title');
    const form = container.querySelector('.pe-trip-editor__form');
    const formError = form.querySelector('.pe-form-error');
    const nameInput = form.querySelector('#pe-trip-ed-name');
    const descInput = form.querySelector('#pe-trip-ed-description');
    const sortInput = form.querySelector('#pe-trip-ed-sort-order');
    const saveButton = form.querySelector('[type="submit"]');
    const saveStatusEl = form.querySelector('.pe-save-status');
    const cancelButton = form.querySelector('[type="button"]');
    const backButton = container.querySelector('.pe-trip-editor__back');

    /** Server-side field values (last loaded or saved). */
    let saved = null;
    let dirty = false;
    let saveStatusTimer = null;

    function hideSaveStatus() {
        if (saveStatusTimer != null) {
            clearTimeout(saveStatusTimer);
            saveStatusTimer = null;
        }
        if (saveStatusEl) {
            saveStatusEl.textContent = '';
            saveStatusEl.hidden = true;
        }
    }

    function showSaveStatus(message) {
        if (!saveStatusEl) return;
        hideSaveStatus();
        saveStatusEl.textContent = message;
        saveStatusEl.hidden = false;
        saveStatusTimer = setTimeout(hideSaveStatus, 3000);
    }

    function setDirty(value) {
        dirty = value;
    }

    function isDirty() {
        if (dirty) return true;
        if (saved == null) return false;
        return nameInput.value !== (saved.name ?? '')
            || descInput.value !== (saved.description ?? '')
            || sortInput.value !== (saved.sort_order == null ? '' : String(saved.sort_order));
    }

    function applyTrip(trip) {
        saved = {
            name: trip.name ?? '',
            description: trip.description ?? '',
            sort_order: trip.sort_order,
        };
        nameInput.value = saved.name;
        descInput.value = saved.description;
        sortInput.value = saved.sort_order == null ? '' : String(saved.sort_order);
        titleEl.textContent = saved.name || `Trip ${tripId}`;
        setDirty(false);
    }

    function markDirty() {
        setDirty(true);
        hideSaveStatus();
    }

    function showError(el, message) {
        if (!el) return;
        el.textContent = message;
        el.hidden = false;
    }

    function clearError(el) {
        if (!el) return;
        el.textContent = '';
        el.hidden = true;
    }

    backButton.addEventListener('click', () => {
        if (isDirty() && !window.confirm('You have unsaved changes. Leave anyway?')) {
            return;
        }
        if (typeof onBack === 'function') {
            onBack();
        }
    });

    for (const input of [nameInput, descInput, sortInput]) {
        input.addEventListener('input', markDirty);
    }

    cancelButton.addEventListener('click', () => {
        hideSaveStatus();
        if (saved == null) return;
        applyTrip(saved);
        clearError(formError);
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearError(formError);
        hideSaveStatus();
        const sortOrderRaw = sortInput.value.trim();
        const body = {
            name: nameInput.value.trim(),
            description: descInput.value.trim(),
        };
        if (sortOrderRaw !== '') {
            body.sort_order = Number(sortOrderRaw);
        }
        if (!body.name) {
            showError(formError, 'Name is required.');
            return;
        }
        if (sortOrderRaw !== '' && !Number.isFinite(body.sort_order)) {
            showError(formError, 'Sort order must be a number.');
            return;
        }
        if (saveButton) {
            saveButton.disabled = true;
            saveButton.textContent = 'Saving…';
        }
        try {
            const updated = await apiPatch(`/api/trips/${tripId}`, body);
            if (updated && typeof updated === 'object') {
                applyTrip({ id: tripId, ...updated });
            } else {
                applyTrip({ id: tripId, ...body });
            }
            showSaveStatus('Saved ✓');
        } catch (err) {
            hideSaveStatus();
            showError(formError, errorText(err));
        } finally {
            if (saveButton) {
                saveButton.disabled = false;
                saveButton.textContent = 'Save';
            }
        }
    });

    (async () => {
        try {
            const trip = await apiGet(`/api/trips/${tripId}`);
            statusEl.hidden = true;
            applyTrip(trip);
            const legsSlot = container.querySelector('#legs-editor-slot');
            const timeRefSlot = container.querySelector('#time-ref-editor-slot');
            const stopPoiSlot = container.querySelector('#stop-poi-editor-slot');

            function mountStopPoiEditors(t) {
                if (!stopPoiSlot) return;
                const stopsWrapper = document.createElement('div');
                const poisWrapper = document.createElement('div');
                const stopsHeading = document.createElement('h3');
                stopsHeading.className = 'pe-section-title';
                stopsHeading.textContent = 'Stops';
                const poisHeading = document.createElement('h3');
                poisHeading.className = 'pe-section-title';
                poisHeading.textContent = 'POIs';
                stopPoiSlot.replaceChildren(stopsHeading, stopsWrapper, poisHeading, poisWrapper);
                renderStopEditor(stopsWrapper, t, { onChanged: () => reload() });
                renderPoiEditor(poisWrapper, t, { onChanged: () => reload() });
                for (const leg of (t.legs || [])) {
                    for (const stop of (leg.stops || [])) {
                        const choicesSlot = stopPoiSlot.querySelector(`.pe-stop-choices-slot[data-stop-id="${stop.id}"]`);
                        if (choicesSlot) {
                            renderChoiceEditor(choicesSlot, stop, t.images || [], { onChanged: () => reload() });
                        }
                        const stopImagesSlot = stopPoiSlot.querySelector(`.pe-stop-images-slot[data-stop-id="${stop.id}"]`);
                        if (stopImagesSlot) {
                            renderImagePicker(stopImagesSlot, {
                                targetType: 'stop_id',
                                targetId: stop.id,
                                images: t.images || [],
                                onChanged: () => reload(),
                            });
                        }
                    }
                }
                for (const poi of (t.pois || [])) {
                    const poiImagesSlot = stopPoiSlot.querySelector(`.pe-poi-images-slot[data-poi-id="${poi.id}"]`);
                    if (poiImagesSlot) {
                        renderImagePicker(poiImagesSlot, {
                            targetType: 'poi_id',
                            targetId: poi.id,
                            images: t.images || [],
                            onChanged: () => reload(),
                        });
                    }
                }
            }

            const reload = () => {
                (async () => {
                    try {
                        const fresh = await apiGet(`/api/trips/${tripId}`);
                        applyTrip(fresh);
                        if (legsSlot) {
                            renderLegEditor(legsSlot, fresh, { onChanged: () => reload() });
                        }
                        mountStopPoiEditors(fresh);
                        if (timeRefSlot) {
                            renderTimeRefEditor(timeRefSlot, tripId);
                        }
                    } catch (err) {
                        console.error('[trip_editor] failed:', err);
                        showError(loadErrorEl, errorText(err));
                    }
                })();
            };
            if (legsSlot) {
                renderLegEditor(legsSlot, trip, { onChanged: () => reload() });
            }
            mountStopPoiEditors(trip);
            if (timeRefSlot) {
                renderTimeRefEditor(timeRefSlot, tripId);
            }
        } catch (err) {
            console.error('[trip_editor] failed:', err);
            statusEl.hidden = true;
            showError(loadErrorEl, errorText(err));
        }
    })();
}

export default renderTripEditor;