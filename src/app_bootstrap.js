/**
 * app_bootstrap.js — role-aware entry point for Van Explorer.
 *
 * Replaces the old "load data/real-trip.json immediately" bootstrap that lived
 * in src/main.js.  On DOMContentLoaded this script:
 *
 *   1. Calls GET /api/auth/me.
 *   2. 401 / unauthenticated → hide the child + parent views and render the
 *      login card (renderLoginView).  On successful login it re-runs this
 *      bootstrap so the freshly-set session cookie is honoured.
 *   3. Authenticated as child → hide #parent-app and go straight into the
 *      Child View (startChildApp()).
 *   4. Authenticated as parent → render the role bar (renderRoleBar), show
 *      #parent-app by default (trip_list.js will populate it later), and
 *      switch cleanly to the Child View when "Child View" is clicked.
 *   5. Logout (from either bar) → POST /api/auth/logout, then return to the
 *      login screen.
 *
 * View toggling is done by hiding/showing existing containers rather than
 * rebuilding DOM, so the child app (initialized once, see main.js) and the
 * future parent trip list survive role switches.
 */
import { apiGet } from './services/api_client.js';
import { loadAndApplyTheme } from './services/theme_client.js';
import { renderLoginView, renderRoleBar, requestLogout } from './auth/auth_ui.js';
import { renderTripList } from './parent/trip_list.js';
import { renderTripEditor } from './parent/trip_editor.js';
import { renderLiveRunPanel } from './parent/live_run_panel.js';

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

/**
 * @param {string} id
 * @returns {HTMLElement|null}
 */
function byId(id) {
    return document.getElementById(id);
}

/**
 * Show or hide a top-level view container without destroying its contents,
 * so switching back and forth is cheap and state-preserving.
 *
 * @param {string} id
 * @param {boolean} visible
 */
function setVisible(id, visible) {
    const el = byId(id);
    if (el) {
        el.hidden = !visible;
        el.style.display = visible ? '' : 'none';
    }
}

/**
 * Hide every non-auth view (child app, role bar, parent workspace) so the
 * login overlay is the only thing visible.
 */
function hideAppViews() {
    setVisible('child-app', false);
    setVisible('role-bar', false);
    setVisible('parent-app', false);
}

/**
 * Hide the login overlay.
 */
function hideLogin() {
    setVisible('auth-overlay', false);
}

/**
 * Show the login overlay.
 */
function showLogin() {
    setVisible('auth-overlay', true);
}

// ---------------------------------------------------------------------------
// View routing
// ---------------------------------------------------------------------------

/**
 * Enter the Child View.  main.js is imported dynamically (see below) so that
 * Login and Parent Manager never pull in the child map modules at startup —
 * they only load once the user actually enters the Child View.
 * startChildApp() is guarded (see main.js) so calling this multiple times is
 * safe — the map and listeners are created only once.
 */
async function enterChildView() {
    setVisible('child-app', true);
    setVisible('parent-app', false);
    // Lazy-load the child app so the child map stack is not a startup
    // dependency of the login/parent flow.
    const { startChildApp } = await import('./main.js');
    await startChildApp();
}

/**
 * Render the login screen.  On successful login the callback re-runs the full
 * bootstrap so /api/auth/me is re-checked with the new session cookie.
 */
function showLoginScreen() {
    hideAppViews();
    showLogin();
    const overlay = byId('auth-overlay');
    if (overlay) {
        renderLoginView(overlay, async () => {
            await bootstrap();
        });
    }
}

/**
 * Enter the Parent Manager workspace: render the trip list into #parent-app.
 * renderTripList() rebuilds the container on every call, so re-entering the
 * parent mode always shows the latest saved trips.
 *
 * The full trip editor is wired in Step 4.2b — until then onEditTrip shows a
 * temporary notice (alert + console) so the parent knows what they clicked.
 */
function enterParentView() {
    setVisible('child-app', false);
    setVisible('parent-app', true);
    const parentApp = byId('parent-app');
    if (parentApp) {
        renderTripList(parentApp, {
            onEditTrip: (tripId) => {
                const onBack = () => {
                    if (parentApp) {
                        renderTripList(parentApp, {
                            onEditTrip: (nextTripId) => {
                                renderTripEditor(parentApp, nextTripId, { onBack });
                            },
                            onStartRun,
                        });
                    }
                };
                renderTripEditor(parentApp, tripId, { onBack });
            },
            onStartRun,
        });
    }
}

/**
 * Navigate to the live run panel.  renderLiveRunPanel() re-renders itself
 * after every action (respond / skip / add stop), so onDone just needs to
 * return to the trip list once the parent clicks "Back to Trips".
 */
function onStartRun() {
    const parentApp = byId('parent-app');
    if (!parentApp) {
        return;
    }
    renderLiveRunPanel(parentApp, {
        onDone: () => {
            renderTripList(parentApp, {
                onEditTrip: (tripId) => {
                    const onBack = () => {
                        if (parentApp) {
                            renderTripList(parentApp, {
                                onEditTrip: (nextTripId) => {
                                    renderTripEditor(parentApp, nextTripId, { onBack });
                                },
                                onStartRun,
                            });
                        }
                    };
                    renderTripEditor(parentApp, tripId, { onBack });
                },
                onStartRun,
            });
        },
    });
}

/**
 * Render the role bar for the given role and show/hide the parent workspace
 * accordingly.  For a parent, the bar's "Child View" button swaps to the child
 * app; for a child the bar is just a label + logout.
 *
 * @param {{ user_id: number, role: 'parent'|'child' }} user
 */
function showRoleBarFor(user) {
    const isParent = user && user.role === 'parent';
    setVisible('role-bar', true);
    const bar = byId('role-bar');
    if (bar) {

        // Re-render the bar so the active button highlight tracks the current
        // mode after a switch.
        const paintBar = (mode) => renderRoleBar(bar, user, {
            activeMode: mode,
            onSwitchMode: (next) => {
                if (next === 'child') {
                    enterChildView();
                } else {
                    enterParentView();
                }
                paintBar(next);
            },
            onLogout: handleLogout,
        });

        paintBar(isParent ? 'parent' : 'child');
    }
    setVisible('parent-app', isParent);
    if (isParent) {
        // Initial parent-mode entry: render the trip list now so it is ready
        // before the user's first click.
        enterParentView();
    }
}

/**
 * Logout from either role bar: POST /api/auth/logout (best-effort), then
 * return to the login screen.
 */
async function handleLogout() {
    await requestLogout();
    hideAppViews();
    showLogin();
    const overlay = byId('auth-overlay');
    if (overlay) {
        renderLoginView(overlay, async () => {
            await bootstrap();
        });
    }
}

// ---------------------------------------------------------------------------
// Service worker
// ---------------------------------------------------------------------------

/**
 * Set up the production service worker (.../service-worker.js), or make sure
 * none is active outside production.
 *
 * The environment comes from GET /api/config ({ env, appVersion }):
 *   - env === 'production' → register ./service-worker.js and reload cleanly
 *     when a new worker takes control (controllerchange), so an updated
 *     cached shell is picked up without a manual hard-refresh. The reload is
 *     guarded: skipped on the first install (there was no previous controller
 *     and this page load is already fresh) and never fired twice.
 *   - env !== 'production' → unregister every service worker and clear all
 *     Cache Storage, so a worker/caches left over from a production visit on
 *     the same origin can never serve stale assets during development.
 *
 * Best-effort: any failure (config endpoint unreachable, unsupported browser)
 * is logged and swallowed so it can never block the auth bootstrap.
 *
 * @returns {Promise<void>}
 */
export async function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) {
        return;
    }
    try {
        const config = await apiGet('/api/config');
        if (config && config.env === 'production') {
            const hadController = !!navigator.serviceWorker.controller;
            let refreshing = false;
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (refreshing || !hadController) {
                    return;
                }
                refreshing = true;
                window.location.reload();
            });
            await navigator.serviceWorker.register('./service-worker.js');
        } else {
            const registrations = await navigator.serviceWorker.getRegistrations();
            await Promise.allSettled(registrations.map((registration) => registration.unregister()));
            if (typeof caches !== 'undefined') {
                const cacheNames = await caches.keys();
                await Promise.allSettled(cacheNames.map((name) => caches.delete(name)));
            }
        }
    } catch (e) {
        console.warn('Service worker setup failed:', e);
    }
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

/**
 * Resolve the current session and route into the correct view.  Exported so
 * tests and the login-success callback can invoke it directly.
 *
 * @returns {Promise<'login'|'child'|'parent'>} which view was entered.
 */
export async function bootstrap() {
    let me;
    try {
        me = await apiGet('/api/auth/me');
    } catch (e) {
        // 401 (expected when logged out) or any other failure: show the login
        // screen rather than a blank page — the user can retry by reloading.
        console.warn('Auth check failed (status %s):', (e && e.status) || 'unknown', e);
        hideLogin();
        showLoginScreen();
        return 'login';
    }

    hideLogin();

    if (me && me.role === 'parent') {
        showRoleBarFor(me);
        return 'parent';
    }

    // Default (and explicit 'child') → Child View.
    showRoleBarFor(me);
    await enterChildView();
    return 'child';
}

document.addEventListener('DOMContentLoaded', () => {
    // Default: keep the app hidden until we know the session.  This prevents
    // a flash of the parent workspace for a logged-out user.
    hideAppViews();
    showLogin();
    // Apply the cached theme immediately, then refresh from GET /api/theme.
    // Fire-and-forget: loadAndApplyTheme swallows offline errors internally,
    // so it must never block the auth bootstrap below.
    loadAndApplyTheme().catch((e) => console.warn('loadAndApplyTheme failed:', e));
    setupServiceWorker();
    bootstrap().catch((e) => {
        console.error('Bootstrap failed:', e);
        showLoginScreen();
    });
});

export { hideLogin, showLogin, showLoginScreen, enterChildView, enterParentView, showRoleBarFor, handleLogout };