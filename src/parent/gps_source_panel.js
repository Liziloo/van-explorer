/**
 * gps_source_panel.js — parent "Shared GPS (parent phone)" settings panel.
 *
 * Rendered inside the live run panel (#/parent/run). Loads
 * GET /api/settings/gps-source, lets a parent switch between device GPS and
 * the shared GPS source, copy the OwnTracks webhook URL, and rotate the token.
 * Errors are shown inline and never break the surrounding live-run panel.
 */

import { apiGet, apiPatch, apiPost } from '../services/api_client.js';
import { escapeHtml, errorText } from '../auth/auth_ui.js';

const MODE_DEVICE = 'device';
const MODE_SHARED = 'shared';

function webhookUrl(settings) {
    const origin = (typeof window !== 'undefined' && window.location && typeof window.location.origin === 'string')
        ? window.location.origin
        : '';
    const path = typeof settings?.webhook_path === 'string' ? settings.webhook_path : '';
    return `${origin}${path}`;
}

function panelHtml(settings, { notice = '', error = '' } = {}) {
    const mode = settings.mode === MODE_SHARED ? MODE_SHARED : MODE_DEVICE;
    const url = webhookUrl(settings);
    const sharedSection = mode === MODE_SHARED ? `
        <div class="lvr-gps__webhook">
            <h4>OwnTracks webhook URL</h4>
            <div class="lvr-gps__url-row">
                <input type="text" class="lvr-gps__url" data-gps-url readonly
                    value="${escapeHtml(url)}" aria-label="OwnTracks webhook URL">
                <button type="button" class="lvr-btn" data-gps-copy>Copy</button>
                <button type="button" class="lvr-btn" data-gps-rotate>Rotate token</button>
            </div>
            <p class="lvr-gps__hint">Keep this URL private — anyone who has it can update the van position.</p>
            <ol class="lvr-gps__steps">
                <li>Install OwnTracks on a parent's phone.</li>
                <li>In OwnTracks: Preferences → Connection → Mode: <strong>HTTP</strong>.</li>
                <li>Paste the URL above and save.</li>
                <li>Start a trip run; the phone's location updates the run whenever OwnTracks reports a location.</li>
            </ol>
            <p class="lvr-gps__hint">The phone must reach Van Explorer over HTTPS (public reverse proxy or VPN).
                Behind an auth proxy (Authelia/Authentik), add a bypass rule for <code>/api/hooks/*</code>.</p>
        </div>` : '';

    return `
        <section class="lvr-gps" data-gps-source>
            <h3>Shared GPS (parent phone)</h3>
            <p class="lvr-gps__hint">Tablet devices without GPS follow the position supplied by a parent phone.
                When enabled, all child devices follow the shared position; if no fresh shared position exists
                they fall back to their own device GPS.</p>
            <p class="lvr-gps__error lvr-error" role="alert"${error ? '' : ' hidden'}>${escapeHtml(error)}</p>
            <p class="lvr-gps__notice" role="status"${notice ? '' : ' hidden'}>${escapeHtml(notice)}</p>
            <label class="lvr-gps__field">GPS source
                <select class="lvr-gps__mode">
                    <option value="${MODE_DEVICE}"${mode === MODE_DEVICE ? ' selected' : ''}>Device GPS (default)</option>
                    <option value="${MODE_SHARED}"${mode === MODE_SHARED ? ' selected' : ''}>Shared GPS from parent phone</option>
                </select>
            </label>
            ${sharedSection}
        </section>`;
}

async function copyText(input, text) {
    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard
            && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // fall through to the legacy path
    }
    try {
        input.focus();
        input.select();
        if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
            return document.execCommand('copy');
        }
    } catch {
        // ignore — report failure below
    }
    return false;
}

/**
 * Render the shared-GPS settings panel into `container`.
 * Loads settings on mount; failures are displayed inline.
 *
 * @param {HTMLElement} container
 */
export async function renderGpsSourcePanel(container) {
    if (!container) return;

    let settings;
    try {
        settings = await apiGet('/api/settings/gps-source');
    } catch (err) {
        container.innerHTML = `
            <section class="lvr-gps" data-gps-source>
                <h3>Shared GPS (parent phone)</h3>
                <p class="lvr-gps__error lvr-error" role="alert">${escapeHtml(errorText(err))}</p>
            </section>`;
        return;
    }

    const paint = ({ notice = '', error = '' } = {}) => {
        container.innerHTML = panelHtml(settings, { notice, error });

        const modeSelect = container.querySelector('.lvr-gps__mode');
        if (modeSelect) {
            modeSelect.addEventListener('change', async () => {
                const nextMode = modeSelect.value === MODE_SHARED ? MODE_SHARED : MODE_DEVICE;
                modeSelect.disabled = true;
                try {
                    settings = await apiPatch('/api/settings/gps-source', { mode: nextMode });
                    paint({ notice: nextMode === MODE_SHARED ? 'Shared GPS enabled.' : 'Using device GPS.' });
                } catch (err) {
                    paint({ error: errorText(err) });
                }
            });
        }

        const copyBtn = container.querySelector('[data-gps-copy]');
        if (copyBtn) {
            copyBtn.addEventListener('click', async () => {
                const input = container.querySelector('[data-gps-url]');
                const copied = input ? await copyText(input, webhookUrl(settings)) : false;
                paint({ notice: copied ? 'Webhook URL copied.' : 'Could not copy automatically — select the URL and copy it manually.' });
            });
        }

        const rotateBtn = container.querySelector('[data-gps-rotate]');
        if (rotateBtn) {
            rotateBtn.addEventListener('click', async () => {
                rotateBtn.disabled = true;
                try {
                    settings = await apiPost('/api/settings/gps-source/rotate-token', {});
                    paint({ notice: 'Token rotated — update the URL in OwnTracks.' });
                } catch (err) {
                    paint({ error: errorText(err) });
                }
            });
        }
    };

    paint();
}

export default renderGpsSourcePanel;