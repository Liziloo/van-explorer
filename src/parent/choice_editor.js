/**
 * choice_editor.js — Parent Manager choice editor (Vanilla ES6+).
 *
 * renderChoiceEditor(container, stop, images, { onChanged }):
 *   - Lists stop.choice_groups (sorted by sort_order) showing name,
 *     prompt_text, an Active toggle (PATCH /api/choice-groups/:id),
 *     Edit, and Delete (confirm + DELETE /api/choice-groups/:id).
 *   - Each group lists its choices (label / value / Delete) and a
 *     renderImagePicker slot bound to choice_id, plus an inline
 *     Add Choice form (POST /api/choice-groups/:groupId/choices).
 *   - One shared Add / Edit group form posts to
 *     POST /api/stops/:stopId/choice-groups or PATCH /api/choice-groups/:id.
 *   - Every mutation calls onChanged() so the parent re-renders.
 */

import { apiPost, apiPatch, apiDelete } from '../services/api_client.js';
import { escapeHtml, errorText } from '../auth/auth_ui.js';
import { renderImagePicker } from './image_picker.js';

function choiceRow(choice, group) {
    return `<li class="ce-choice" data-choice-id="${choice.id}">
        <strong>${escapeHtml(choice.label)}</strong>
        ${choice.value ? `<code>${escapeHtml(choice.value)}</code>` : ''}
        <button type="button" class="ce-btn ce-btn--danger" data-choice-del="${choice.id}">Delete</button>
        <div class="ce-choice-images" data-choice-id="${choice.id}" data-group-id="${group.id}"></div></li>`;
}

function groupBlock(group, stop) {
    const choices = (group.choices || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    const checked = group.is_active ? ' checked' : '';
    return `<li class="ce-group" data-group-id="${group.id}">
        <div class="ce-group__head">
            <strong>${escapeHtml(group.name)}</strong>
            ${group.prompt_text ? `<p class="ce-group__prompt">${escapeHtml(group.prompt_text)}</p>` : ''}
            <label class="ce-group__active"><input type="checkbox" data-group-active="${group.id}"${checked}> Active</label>
            <button type="button" class="ce-btn" data-group-edit="${group.id}">Edit</button>
            <button type="button" class="ce-btn ce-btn--danger" data-group-del="${group.id}">Delete</button>
        </div>
        <ol class="ce-group__choices">${choices.map((c) => choiceRow(c, group)).join('') || '<li class="ce-group__empty">No choices yet.</li>'}</ol>
        <form class="ce-add-choice" data-group-id="${group.id}" novalidate>
            <input name="label" placeholder="Label" required>
            <input name="value" placeholder="Value (optional)">
            <button type="submit" class="ce-btn">Add Choice</button>
        </form>
        <p class="ce-choice-error" role="alert" hidden></p></li>`;
}

function groupForm(stop, editing) {
    const v = (name) => (editing ? escapeHtml(editing[name] ?? '') : '');
    const checked = editing ? (editing.is_active ? ' checked' : '') : ' checked';
    return `<form class="ce-form__inner" novalidate ${editing ? `data-edit-id="${editing.id}"` : ''}>
        <label>Name <input name="name" value="${v('name')}" required></label>
        <label>Prompt <input name="prompt_text" value="${v('prompt_text')}"></label>
        <label class="ce-form__active"><input type="checkbox" name="is_active"${checked}> Active</label>
        <p class="ce-form__error" role="alert" hidden></p>
        <div class="ce-form__actions">
            <button class="ce-btn ce-btn--primary" type="submit">${editing ? 'Save' : 'Add'}</button>
            <button class="ce-btn" type="button" data-cancel>Cancel</button></div></form>`;
}

function readGroupForm(form) {
    const name = form.elements.name.value.trim();
    if (!name) return { ok: false, message: 'Name is required.' };
    return { ok: true, payload: {
        name,
        prompt_text: form.elements.prompt_text.value.trim() || null,
        is_active: form.elements.is_active.checked ? 1 : 0,
    } };
}

export function renderChoiceEditor(container, stop, images, { onChanged } = {}) {
    if (!container) throw new TypeError('renderChoiceEditor requires a container element');
    if (!stop || !Number.isInteger(stop.id)) throw new TypeError('renderChoiceEditor requires a stop with an id');
    const groups = (stop.choice_groups || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    const refresh = () => { if (typeof onChanged === 'function') onChanged(); };
    const groupById = (id) => groups.find((g) => g.id === id) || null;
    const error = (el, msg) => { const e = el.querySelector('.ce-form__error, .ce-choice-error'); if (e) { e.textContent = msg; e.hidden = !msg; } };

    container.classList.add('ce-editor');
    container.innerHTML = `<p class="ce-status" role="status" hidden></p>
        <ol class="ce-groups">${groups.map((g) => groupBlock(g, stop)).join('') || '<li class="ce-groups__empty">No choice groups yet.</li>'}</ol>
        <button class="ce-btn" type="button" data-toggle>+ Add Choice Group</button>
        <div class="ce-add" hidden>${groupForm(stop, null)}</div>`;

    container.querySelectorAll('.ce-choice-images').forEach((slot) => {
        renderImagePicker(slot, {
            targetType: 'choice_id',
            targetId: Number(slot.dataset.choiceId),
            images,
            onChanged: refresh,
        });
    });

    const addPanel = container.querySelector('.ce-add');
    let form = addPanel.querySelector('form');
    const openForm = (editing) => {
        form.outerHTML = groupForm(stop, editing);
        form = addPanel.querySelector('form');
        addPanel.hidden = false;
        form.querySelector('[name=name]').focus();
    };

    container.addEventListener('click', async (event) => {
        const status = (msg) => { const s = container.querySelector('.ce-status'); s.textContent = msg; s.hidden = !msg; };
        if (event.target.closest('[data-toggle]')) { addPanel.hidden ? openForm(null) : (addPanel.hidden = true); return; }
        if (event.target.closest('[data-cancel]')) { addPanel.hidden = true; return; }
        const activeChk = event.target.closest('input[data-group-active]');
        if (activeChk) {
            try { await apiPatch(`/api/choice-groups/${activeChk.dataset.groupActive}`, { is_active: activeChk.checked ? 1 : 0 }); refresh(); }
            catch (err) { status(errorText(err)); }
            return;
        }
        const editBtn = event.target.closest('[data-group-edit]');
        if (editBtn) { openForm(groupById(Number(editBtn.dataset.groupEdit))); return; }
        const delBtn = event.target.closest('[data-group-del]');
        if (delBtn) {
            const id = Number(delBtn.dataset.groupDel);
            if (!window.confirm(`Delete choice group "${groupById(id)?.name || ''}" and all of its choices?`)) return;
            try { await apiDelete(`/api/choice-groups/${id}`); refresh(); } catch (err) { status(errorText(err)); }
            return;
        }
        const choiceDel = event.target.closest('[data-choice-del]');
        if (choiceDel) {
            const id = Number(choiceDel.dataset.choiceDel);
            if (!window.confirm('Delete this choice?')) return;
            try { await apiDelete(`/api/choices/${id}`); refresh(); } catch (err) { status(errorText(err)); }
        }
    });

    container.addEventListener('submit', async (event) => {
        event.preventDefault();
        const f = event.target;
        if (f.classList.contains('ce-add-choice')) {
            const label = f.elements.label.value.trim();
            if (!label) { error(f.parentElement, 'Label is required.'); return; }
            const groupId = Number(f.dataset.groupId);
            f.querySelector('[type=submit]').disabled = true;
            try {
                await apiPost(`/api/choice-groups/${groupId}/choices`, {
                    label,
                    value: f.elements.value.value.trim() || null,
                    sort_order: (groupById(groupId)?.choices || []).length,
                });
                refresh();
            } catch (err) { error(f.parentElement, errorText(err)); }
            finally { f.querySelector('[type=submit]').disabled = false; }
            return;
        }
        if (f !== form) return;
        const read = readGroupForm(f);
        if (!read.ok) { error(f, read.message); return; }
        error(f, '');
        const submit = f.querySelector('[type=submit]');
        submit.disabled = true;
        try {
            if (f.dataset.editId) await apiPatch(`/api/choice-groups/${f.dataset.editId}`, read.payload);
            else await apiPost(`/api/stops/${stop.id}/choice-groups`, { ...read.payload, sort_order: groups.length });
            addPanel.hidden = true;
            refresh();
        } catch (err) {
            error(f, errorText(err));
        } finally {
            submit.disabled = false;
        }
    });
}

export default renderChoiceEditor;
