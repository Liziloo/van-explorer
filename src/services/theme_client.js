/**
 * theme_client.js — apply the server theme (GET /api/theme) as CSS variables.
 *
 * Server shape: { bgDark, secondary, accent, accentWarm, danger } (#rrggbb),
 * wrapped as { theme, presets }; a bare theme object is also accepted.
 * Maps to styles/main.css variables --ve-bg-dark/--ve-secondary/--ve-accent/
 * --ve-accent-warm/--ve-danger on document.documentElement. styles/parent.css
 * already derives --pe-primary/--pe-primary-dark/--pe-danger and paints
 * .role-bar from --ve-bg-dark/--ve-accent, so no CSS sync is needed.
 *
 * Cache: the last applied theme is stored in localStorage
 * ('van_explorer_theme') and applied immediately at startup (avoids a flash
 * of default colours); a fresh fetch then overrides it. Offline/fetch
 * failures are ignored gracefully — the cached/default theme stays.
 */
import { apiGet } from './api_client.js';

const STORAGE_KEY = 'van_explorer_theme';

const VAR_BY_KEY = [
    ['bgDark', '--ve-bg-dark'],
    ['secondary', '--ve-secondary'],
    ['accent', '--ve-accent'],
    ['accentWarm', '--ve-accent-warm'],
    ['danger', '--ve-danger'],
];

/** Normalise empty/API error bodies and cached values to a plain theme or null. */
function asTheme(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const theme = value.theme && typeof value.theme === 'object' ? value.theme : value;
    return Object.keys(theme).length ? theme : null;
}

/** Read the cached theme, tolerating missing/corrupt/blocked storage. */
function readCachedTheme() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? asTheme(JSON.parse(raw)) : null;
    } catch {
        return null;
    }
}

/** Best-effort cache write (private-mode/quota errors must not break theming). */
function cacheTheme(theme) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
    } catch {
        // Ignore: theming still works for this session.
    }
}

/**
 * Apply a theme: set each provided --ve-* variable on the root element and
 * cache the theme. Unknown/missing keys are skipped (CSS defaults win).
 *
 * @param {{ bgDark?: string, secondary?: string, accent?: string,
 *           accentWarm?: string, danger?: string }} theme Server theme object.
 */
export function applyTheme(theme) {
    const t = asTheme(theme);
    if (!t || typeof document === 'undefined' || !document.documentElement?.style) return;
    for (const [key, variable] of VAR_BY_KEY) {
        if (typeof t[key] === 'string' && t[key] !== '') {
            document.documentElement.style.setProperty(variable, t[key]);
        }
    }
    cacheTheme(t);
}

/**
 * Apply the cached theme immediately (if any), then refresh from
 * GET /api/theme and apply/cache the server theme. Offline errors are
 * swallowed so startup never depends on the network.
 *
 * @returns {Promise<object|null>} The applied server theme, or the cached
 *   theme / null if the fetch failed.
 */
export async function loadAndApplyTheme() {
    const cached = readCachedTheme();
    if (cached) applyTheme(cached);
    try {
        const theme = asTheme(await apiGet('/api/theme'));
        if (theme) applyTheme(theme);
        return theme || cached;
    } catch (e) {
        console.warn('Theme fetch failed; keeping cached/default theme:', e);
        return cached;
    }
}
