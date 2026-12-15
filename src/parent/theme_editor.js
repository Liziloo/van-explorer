/**
 * theme_editor.js — Parent Manager theme editor (Vanilla ES6+, no deps).
 *
 * renderThemeEditor(container, { onBack }): loads GET /api/theme
 * ({ theme, presets }; presets is a slug -> theme map, first entry = the
 * default), renders clickable preset cards with color swatches plus five
 * <input type="color"> pickers that live-preview via applyTheme() as you
 * pick. Save Theme PUTs to /api/theme (parent-only, enforced server-side);
 * Reset to Default previews the default preset; Back to Trips restores the
 * last saved theme before onBack(), so unsaved previews never leak out.
 */
import client, { apiGet, ApiClientError } from '../services/api_client.js';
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
        const slugs = Object.keys(presets);
        if (slugs.length) defaultTheme = asTheme(presets[slugs[0]]);
        presetsEl.innerHTML = slugs.map((slug) => {
            const theme = asTheme(presets[slug]);
            const swatches = FIELDS.map(([key]) =>
                `<span class="pe-theme-swatch" title="${key}: ${theme[key]}" style="background-color:${theme[key]}"></span>`).join('');
            return `<button type="button" class="pe-theme-preset" data-preset="${escapeHtml(slug)}" aria-label="Apply ${escapeHtml(titleize(slug))} preset">
                        <span class="pe-theme-preset__name">${escapeHtml(titleize(slug))}</span>
                        <span class="pe-theme-preset__swatches">${swatches}</span></button>`;
        }).join('');
        presetsEl.addEventListener('click', (e) => {
            const slug = e.target.closest('[data-preset]')?.dataset.preset;
            if (slug && presets[slug]) applyPreset(presets[slug]);
        });
        panel.querySelector('.pe-theme-presets-section').hidden = slugs.length === 0;
        syncInputs();
        for (const input of inputs.values()) input.disabled = false;
        saveBtn.disabled = resetBtn.disabled = false;
        statusEl.textContent = 'Pick a preset or adjust a color, then Save Theme.';
    } catch (err) {
        statusEl.textContent = 'Could not load the theme.';
        showError(err);
    }
}

export default renderThemeEditor;
