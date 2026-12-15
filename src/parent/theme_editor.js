/**
 * theme_editor.js — Parent Manager theme editor (Vanilla ES6+, no deps).
 *
 * renderThemeEditor(container, { onBack }): loads GET /api/theme
 * ({ theme, presets, customPresets }; presets is a slug -> theme map, first
 * entry = the default, customPresets is a list of saved { id, name, ...colors }),
 * renders clickable preset cards with color swatches plus five
 * <input type="color"> pickers that live-preview via applyTheme() as you
 * pick. Save Theme PUTs to /api/theme (parent-only, enforced server-side);
 * Save as New Theme POSTs /api/theme/presets then PUTs /api/theme to make it
 * active; custom presets can be deleted via DELETE /api/theme/presets/:id.
 * Reset to Default previews the default preset; Back to Trips restores the
 * last saved theme before onBack(), so unsaved previews never leak out.
 */
import client, { apiGet, apiPost, apiDelete, ApiClientError } from '../services/api_client.js';
import { applyTheme } from '../services/theme_client.js';
import { errorText, escapeHtml } from '../auth/auth_ui.js';

const FIELDS = [
    ['bgDark', 'Background Dark', '#3d348b'], ['secondary', 'Secondary', '#7678ed'],
    ['accent', 'Accent', '#f7b801'], ['accentWarm', 'Accent Warm', '#f18701'],
    ['danger', 'Danger', '#f35b04'],
];
const HEX_RE = /^#[0-9a-f]{6}$/i;

/** Complete theme from any candidate, falling back per-field to defaults. */
function asTheme(value) {
    const src = value && value.theme && typeof value.theme === 'object' ? value.theme : value;
    return Object.fromEntries(FIELDS.map(([key, , fallback]) =>
        [key, src && typeof src[key] === 'string' && HEX_RE.test(src[key]) ? src[key].toLowerCase() : fallback]));
}
/** 'ocean-breeze' -> 'Ocean Breeze' */
function titleize(slug) {
    return String(slug).split(/[-_]+/).filter(Boolean)
        .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || 'Preset';
}

/** PUT /api/theme; api_client has no put(), so use a same-origin fetch. */
async function putTheme(theme) {
    if (typeof client.put === 'function') return client.put('/api/theme', theme);
    const res = await fetch('/api/theme', {
        method: 'PUT', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(theme),
    });
    let body = null;
    try { body = await res.json(); } catch { /* ignore */ }
    if (!res.ok) throw new ApiClientError(res.status, body || {});
    return body;
}

/** POST /api/theme/presets with { name, ...colors }. */
function postThemePreset(body) {
    if (typeof apiPost === 'function') return apiPost('/api/theme/presets', body);
    if (typeof client.post === 'function') return client.post('/api/theme/presets', body);
    return fetch('/api/theme/presets', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).then(async (res) => {
        let parsed = null;
        try { parsed = await res.json(); } catch { /* ignore */ }
        if (!res.ok) throw new ApiClientError(res.status, parsed || {});
        return parsed;
    });
}

/** DELETE /api/theme/presets/${preset.id} for a custom preset. */
function deleteThemePreset(presetId) {
    if (typeof apiDelete === 'function') return apiDelete(`/api/theme/presets/${presetId}`);
    if (typeof client.del === 'function') return client.del(`/api/theme/presets/${presetId}`);
    if (typeof client.delete === 'function') return client.delete(`/api/theme/presets/${presetId}`);
    return fetch(`/api/theme/presets/${presetId}`, {
        method: 'DELETE', credentials: 'same-origin',
    }).then(async (res) => {
        let parsed = null;
        try { parsed = await res.json(); } catch { /* ignore */ }
        if (!res.ok) throw new ApiClientError(res.status, parsed || {});
        return parsed;
    });
}

/**
 * Render the theme editor into `container` (e.g. #parent-app).
 * @param {HTMLElement} container
 * @param {{ onBack?: () => void }} [options] Called by "Back to Trips" after
 *        the saved theme has been re-applied.
 */
export async function renderThemeEditor(container, { onBack } = {}) {
    if (!container) throw new TypeError('renderThemeEditor requires a container element');
    container.innerHTML = '';
    container.classList.add('parent-app');
    let savedTheme = asTheme(null);
    let defaultTheme = { ...savedTheme };
    let current = { ...savedTheme };
    let builtInPresets = {};
    let customPresets = [];

    const panel = document.createElement('div');
    panel.className = 'parent-app__panel pe-theme-editor';
    panel.innerHTML = `
        <h2>Theme Colors</h2>
        <p class="pe-theme-editor__status" role="status">Loading theme…</p>
        <p class="pe-form-error pe-theme-editor__error" role="alert" hidden></p>
        <section class="pe-theme-presets-section" aria-labelledby="pe-theme-presets-title">
            <h3 id="pe-theme-presets-title">Presets</h3>
            <div class="pe-theme-presets"></div>
        </section>
        <section aria-labelledby="pe-theme-custom-title">
            <h3 id="pe-theme-custom-title">Custom Colors</h3>
            <div class="pe-theme-fields"></div>
            <div class="pe-field pe-theme-save-new">
                <label class="pe-label" for="pe-theme-new-name">Save as New Theme</label>
                <input type="text" id="pe-theme-new-name" class="pe-input pe-theme-new-name"
                    placeholder="New theme name" maxlength="40" disabled />
                <button type="button" class="pe-btn pe-btn--secondary pe-theme-save-new__btn" disabled>Save as New Theme</button>
            </div>
        </section>
        <div class="pe-actions pe-theme-editor__actions">
            <button type="button" class="pe-btn pe-theme-editor__save" disabled>Save Theme</button>
            <button type="button" class="pe-btn pe-btn--secondary pe-theme-editor__reset" disabled>Reset to Default</button>
            <button type="button" class="pe-btn pe-btn--secondary pe-theme-editor__back">Back to Trips</button>
        </div>`;
    container.appendChild(panel);
    const [statusEl, errorEl, presetsEl, fieldsEl] = [
        '.pe-theme-editor__status', '.pe-theme-editor__error',
        '.pe-theme-presets', '.pe-theme-fields'].map((s) => panel.querySelector(s));
    const [saveBtn, resetBtn, backBtn] = [
        '.pe-theme-editor__save', '.pe-theme-editor__reset', '.pe-theme-editor__back']
        .map((s) => panel.querySelector(s));
    const newNameInput = panel.querySelector('.pe-theme-new-name');
    const saveNewBtn = panel.querySelector('.pe-theme-save-new__btn');
    const inputs = new Map();
    const showError = (err) => { errorEl.textContent = errorText(err); errorEl.hidden = false; };

    function syncInputs() {
        for (const [key, input] of inputs) {
            input.value = current[key];
            input.closest('.pe-theme-field').querySelector('.pe-theme-field__hex').textContent = current[key];
        }
    }
    function preview(msg) { applyTheme(current); if (msg) statusEl.textContent = msg; }
    function applyPreset(theme) {
        current = asTheme(theme); syncInputs(); preview('Preset applied — Save Theme to keep it.');
    }
    function presetCard(slugOrId, label, theme, isCustom, presetId) {
        const resolvedTheme = asTheme(theme);
        const swatches = FIELDS.map(([key]) =>
            `<span class="pe-theme-swatch" title="${key}: ${resolvedTheme[key]}" style="background-color:${resolvedTheme[key]}"></span>`).join('');
        const namePart = `<span class="pe-theme-preset__name">${escapeHtml(label)}</span>`;
        const badgePart = isCustom ? ' <span class="pe-theme-preset__badge">Custom</span>' : '';
        const applyPart = `<button type="button" class="pe-theme-preset" data-preset="${escapeHtml(slugOrId)}" aria-label="Apply ${escapeHtml(label)} preset">${namePart}${badgePart}<span class="pe-theme-preset__swatches">${swatches}</span></button>`;
        if (!isCustom) return applyPart;
        return `<div class="pe-theme-preset-card pe-theme-preset-card--custom" data-custom-preset-card="${escapeHtml(presetId)}">${applyPart}<button type="button" class="pe-theme-preset__delete" data-delete-preset="${escapeHtml(presetId)}" aria-label="Delete ${escapeHtml(label)} preset">Delete</button></div>`;
    }
    function renderPresets() {
        builtInPresets = builtInPresets && typeof builtInPresets === 'object' ? builtInPresets : {};
        customPresets = Array.isArray(customPresets) ? customPresets : [];
        const builtInHtml = Object.keys(builtInPresets).map((slug) =>
            presetCard(slug, titleize(slug), builtInPresets[slug], false)).join('');
        const customHtml = customPresets.filter((preset) => preset && preset.id != null).map((preset) =>
            presetCard(preset.id, preset.name ? String(preset.name) : titleize(preset.id), preset, true, preset.id)).join('');
        presetsEl.innerHTML = builtInHtml + customHtml;
        panel.querySelector('.pe-theme-presets-section').hidden =
            Object.keys(builtInPresets).length === 0 && customPresets.length === 0;
    }

    fieldsEl.innerHTML = FIELDS.map(([key, label]) => `
        <div class="pe-field pe-theme-field">
            <label class="pe-label" for="pe-theme-${key}">${label}</label>
            <input type="color" id="pe-theme-${key}" data-theme-field="${key}" disabled />
            <span class="pe-theme-field__hex"></span>
        </div>`).join('');
    for (const input of fieldsEl.querySelectorAll('input[type="color"]')) inputs.set(input.dataset.themeField, input);
    fieldsEl.addEventListener('input', (e) => {
        const key = e.target.dataset?.themeField;
        if (!key) return;
        current[key] = e.target.value;
        e.target.closest('.pe-theme-field').querySelector('.pe-theme-field__hex').textContent = e.target.value;
        preview('Unsaved changes — previewing.');
    });
    syncInputs();

    presetsEl.addEventListener('click', async (e) => {
        const deleteBtn = e.target.closest?.('[data-delete-preset]');
        if (deleteBtn) {
            const presetId = deleteBtn.dataset.deletePreset;
            const preset = customPresets.find((p) => String(p.id) === String(presetId));
            const label = preset?.name ? String(preset.name) : titleize(presetId);
            if (!window.confirm(`Delete the "${label}" theme preset?`)) return;
            errorEl.hidden = true;
            deleteBtn.disabled = true;
            try {
                const result = await deleteThemePreset(presetId);
                customPresets = Array.isArray(result?.customPresets)
                    ? result.customPresets
                    : customPresets.filter((p) => String(p.id) !== String(presetId));
                renderPresets();
                statusEl.textContent = 'Custom preset deleted.';
            } catch (err) {
                deleteBtn.disabled = false;
                showError(err);
            }
            return;
        }
        const presetKey = e.target.closest?.('[data-preset]')?.dataset.preset;
        if (!presetKey) return;
        if (builtInPresets[presetKey]) { applyPreset(builtInPresets[presetKey]); return; }
        const customPreset = customPresets.find((p) => String(p.id) === String(presetKey));
        if (customPreset) applyPreset(customPreset);
    });

    saveNewBtn.addEventListener('click', async () => {
        errorEl.hidden = true;
        const name = newNameInput.value.trim();
        if (!name) {
            errorEl.textContent = 'Please enter a name for the new theme.';
            errorEl.hidden = false;
            newNameInput.focus();
            return;
        }
        saveNewBtn.disabled = true; saveNewBtn.textContent = 'Saving…';
        try {
            const currentColors = { ...current };
            const result = await postThemePreset({ name, ...currentColors });
            const putResult = await putTheme({ ...currentColors });
            savedTheme = asTheme(putResult?.theme ?? putResult ?? currentColors);
            if (Array.isArray(result?.customPresets)) customPresets = result.customPresets;
            else if (result?.preset) customPresets = [...customPresets, result.preset];
            renderPresets();
            newNameInput.value = '';
            statusEl.textContent = `Saved "${name}" as a new theme.`;
        } catch (err) { showError(err); }
        finally { saveNewBtn.disabled = false; saveNewBtn.textContent = 'Save as New Theme'; }
    });

    backBtn.addEventListener('click', () => {
        applyTheme(savedTheme); // cancel: restore the last saved theme
        if (typeof onBack === 'function') onBack();
    });
    resetBtn.addEventListener('click', () => applyPreset(defaultTheme));
    saveBtn.addEventListener('click', async () => {
        errorEl.hidden = true;
        saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
        try {
            const result = await putTheme({ ...current });
            savedTheme = asTheme(result); current = { ...savedTheme };
            syncInputs(); preview('Theme saved.');
        } catch (err) { showError(err); }
        finally { saveBtn.disabled = false; saveBtn.textContent = 'Save Theme'; }
    });

    try {
        const data = await apiGet('/api/theme');
        savedTheme = asTheme(data); current = { ...savedTheme };
        const presets = data && data.presets && typeof data.presets === 'object' ? data.presets : {};
        builtInPresets = presets;
        customPresets = Array.isArray(data?.customPresets) ? data.customPresets : [];
        const slugs = Object.keys(presets);
        if (slugs.length) defaultTheme = asTheme(presets[slugs[0]]);
        renderPresets();
        syncInputs();
        for (const input of inputs.values()) input.disabled = false;
        saveBtn.disabled = resetBtn.disabled = false;
        newNameInput.disabled = saveNewBtn.disabled = false;
        statusEl.textContent = 'Pick a preset or adjust a color, then Save Theme.';
    } catch (err) {
        statusEl.textContent = 'Could not load the theme.';
        showError(err);
    }
}

export default renderThemeEditor;
