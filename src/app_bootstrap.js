/**
 * app_bootstrap.js — role-aware entry point for Van Explorer.
 *
 * Replaces the old "load data/real-trip.json immediately" bootstrap that lived
 * in src/main.js.  On DOMContentLoaded this script:
 *
 *   1. Calls GET /api/auth/status; when setup_required (fresh install, no
 *      users yet) it renders the first-run setup card (renderSetupView).  On
 *      success it re-runs this bootstrap (the new parent is signed in).
 *      Otherwise it continues to GET /api/auth/me.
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
 *
 * While authenticated, view navigation is driven by window.location.hash:
 *   #/parent            Trip List
 *   #/parent/trips/:id  Trip Editor (integer :id)
 *   #/parent/run        Live Run Panel
 *   #/parent/theme      Theme Editor
 *   #/child             Child View
 * navigate(hash) updates the hash (or renders directly when already there);
 * a hashchange listener re-renders the matching view so browser Back /
 * Forward update the view, the role-bar highlight, and container visibility.
 */
import { apiGet } from './services/api_client.js';
import { loadAndApplyTheme } from './services/theme_client.js';
import { loadMapConfig } from './services/map_config.js';
import { APP_VERSION } from './model/Constants.js';
import { renderLoginView, renderSetupView, renderRoleBar, requestLogout } from './auth/auth_ui.js';
import { renderTripList } from './parent/trip_list.js';
import { renderTripEditor } from './parent/trip_editor.js';
import { renderLiveRunPanel } from './parent/live_run_panel.js';
import { renderThemeEditor } from './parent/theme_editor.js';
import { renderUserManager } from './parent/user_manager.js';

// ---------------------------------------------------------------------------
// Cached user (offline reload fallback)
// ---------------------------------------------------------------------------

const CACHED_USER_KEY = 'van_explorer_cached_user';

function saveCachedUser(u) {
    try {
        if (u && typeof u === 'object') {
            localStorage.setItem(CACHED_USER_KEY, JSON.stringify(u));
        }
    } catch {
        // Best-effort: storage may be unavailable.
    }
}

function loadCachedUser() {
    try {
        const raw = localStorage.getItem(CACHED_USER_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

function clearCachedUser() {
    try {
        localStorage.removeItem(CACHED_USER_KEY);
    } catch {
        // Best-effort: storage may be unavailable.
    }
}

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

/** Session for hash routing; hashchange is ignored while unauthenticated. */
let currentUser = null;
let authenticated = false;
let hashListenerRegistered = false;
/** Latest paintBar closure from showRoleBarFor(), so routes can repaint. */
let paintRoleBar = null;

/**
 * Parse window.location.hash into a route.
 * @param {string} hash
 * @returns {{name:string, tripId?:number}|null}
 */
function parseHash(hash) {
    if (hash === '#/child') return { name: 'child' };
    if (hash === '#/parent') return { name: 'tripList' };
    if (hash === '#/parent/run') return { name: 'liveRun' };
    if (hash === '#/parent/theme') return { name: 'themeEditor' };
    if (hash === '#/parent/users') return { name: 'userManager' };
    const m = /^#\/parent\/trips\/(\d+)$/.exec(hash || '');
    if (m) return { name: 'tripEditor', tripId: Number(m[1]) };
    return null;
}

/**
 * Navigate to a hash route. If already at that hash no hashchange will
 * fire, so render directly; otherwise setting location.hash renders via
 * the hashchange listener.
 * @param {string} hash e.g. '#/parent/trips/3'
 */
function navigate(hash) {
    const target = hash && hash.startsWith('#') ? hash : `#${hash || ''}`;
    if (window.location.hash !== target) {
        window.location.hash = target;
    } else {
        renderRoute().catch((e) => console.error('renderRoute failed:', e));
    }
}

/** Register (once) the hashchange listener; guarded by `authenticated`. */
function ensureHashListener() {
    if (hashListenerRegistered) return;
    hashListenerRegistered = true;
    window.addEventListener('hashchange', () => {
        if (!authenticated || !currentUser) return;
        renderRoute().catch((e) => console.error('renderRoute failed:', e));
    });
}

/** Repaint the role bar highlight, if it has been rendered. */
function repaintRoleBar(mode) {
    if (typeof paintRoleBar === 'function') paintRoleBar(mode);
}

/**
 * Render the view matching the current hash (role guards enforced here).
 * Parent: empty/unknown → #/parent via replaceState. Child: any
 * non-#/child hash (incl. #/parent…) → #/child via replaceState.
 */
async function renderRoute() {
    if (!authenticated || !currentUser) return;
    const parentApp = byId('parent-app');
    const hash = window.location.hash || '';
    const route = parseHash(hash);

    if (currentUser.role === 'child') {
        if (hash !== '#/child') {
            window.history.replaceState(null, '', '#/child');
        }
        repaintRoleBar('child');
        await enterChildView();
        return;
    }

    // Parent role.
    if (!route) {
        window.history.replaceState(null, '', '#/parent');
    }
    if (route && route.name === 'child') {
        repaintRoleBar('child');
        await enterChildView();
        return;
    }
    setVisible('child-app', false);
    setVisible('parent-app', true);
    repaintRoleBar('parent');
    if (!parentApp) return;
    switch (route ? route.name : 'tripList') {
        case 'tripEditor':
            renderTripEditor(parentApp, route.tripId, { onBack: () => navigate('#/parent') });
            break;
        case 'liveRun':
            onStartRunView(parentApp);
            break;
        case 'themeEditor':
            renderThemeEditor(parentApp, { onBack: () => navigate('#/parent') });
            break;
        case 'userManager':
            renderUserManager(parentApp, {
                onBack: () => navigate('#/parent'),
                currentUserId: currentUser && currentUser.user_id,
            });
            break;
        default:
            renderParentTripList();
    }
}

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
    await startChildApp({ isParent: currentUser && currentUser.role === 'parent', onOpenParent: () => navigate('#/parent') });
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
 * Render the first-run setup screen. Creates the first parent account via
 * POST /api/auth/setup (the server signs it in), then re-runs bootstrap.
 * If setup is already complete (409), fall back to the login card.
 */
function showSetupScreen() {
    hideAppViews();
    showLogin();
    const overlay = byId('auth-overlay');
    if (overlay) {
        renderSetupView(
            overlay,
            async () => {
                await bootstrap();
            },
            {
                onAlreadySetup: () => showLoginScreen(),
            },
        );
    }
}

/**
 * Re-render the trip list into #parent-app, wiring its callbacks: trip
 * editing (renderTripEditor, then back here), live runs, and the theme
 * editor (renderThemeEditor in #parent-app, Back returns here).
 */
function renderParentTripList() {
    const parentApp = byId('parent-app');
    if (!parentApp) {
        return;
    }
    renderTripList(parentApp, {
        onEditTrip: (tripId) => navigate(`#/parent/trips/${tripId}`),
        onStartRun: () => navigate('#/parent/run'),
        onOpenThemeColors: () => navigate('#/parent/theme'),
        onOpenUsers: () => navigate('#/parent/users'),
    });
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
    // Route through the hash so Back/Forward and the role-bar highlight
    // stay in sync. When already at a parent hash, navigate() renders.
    const hash = window.location.hash || '';
    const route = parseHash(hash);
    if (!route) {
        // Parent with empty/unknown hash: default to #/parent in place.
        if (authenticated && currentUser && currentUser.role === 'parent') {
            window.history.replaceState(null, '', '#/parent');
            renderRoute().catch((e) => console.error('renderRoute failed:', e));
            return;
        }
        navigate('#/parent');
    } else if (route.name === 'child') {
        navigate('#/parent');
    } else {
        navigate(hash);
    }
}

/**
 * Render the live run panel into #parent-app. renderLiveRunPanel()
 * re-renders itself after every action, so onDone just returns to the
 * trip list once the parent clicks "Back to Trips".
 */
function onStartRunView(parentApp = byId('parent-app')) {
    if (!parentApp) {
        return;
    }
    renderLiveRunPanel(parentApp, {
        onDone: () => navigate('#/parent'),
    });
}

/** Trip-list onStartRun callback: drives navigation via the hash. */
function onStartRun() {
    navigate('#/parent/run');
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
        // mode after a switch. Exposed via paintRoleBar so hash-driven
        // rendering (Back/Forward) can repaint the highlight too.
        const paintBar = (mode) => renderRoleBar(bar, user, {
            activeMode: mode,
            onSwitchMode: (next) => {
                // Drive navigation through the hash; renderRoute() (via
                // hashchange, or directly when already there) repaints.
                navigate(next === 'child' ? '#/child' : '#/parent');
                paintBar(next);
            },
            onLogout: handleLogout,
        });
        paintRoleBar = paintBar;

        const route = parseHash(window.location.hash || '');
        paintBar(route && route.name === 'child' ? 'child' : (isParent ? 'parent' : 'child'));
    }
    setVisible('parent-app', isParent);
    if (isParent) {
        // Initial parent-mode entry via the hash (defaults to #/parent).
        enterParentView();
    }
}

/**
 * Logout from either role bar: POST /api/auth/logout (best-effort), then
 * return to the login screen.
 */
async function handleLogout() {
    await requestLogout();
    clearCachedUser();
    // Best-effort: drop this session's cached active run / queued mutations.
    try {
        const { createOfflineStore } = await import('./services/offline_store.js');
        await createOfflineStore().clearAll();
    } catch {
        // ignore cleanup failures (IndexedDB unavailable, etc.)
    }
    // Best-effort: drop cached /api/images responses so the next user can't
    // be served the previous session's images.
    try {
        if (typeof caches !== 'undefined') {
            for (const name of await caches.keys()) {
                const cache = await caches.open(name);
                for (const req of await cache.keys()) {
                    if (new URL(req.url).pathname.startsWith('/api/images/')) {
                        await cache.delete(req);
                    }
                }
            }
        }
    } catch {
        // ignore cleanup failures (Cache Storage unavailable, etc.)
    }
    authenticated = false;
    currentUser = null;
    paintRoleBar = null;
    window.history.replaceState(null, '', '#');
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
const SW_RESET_KEY = 'van_explorer_sw_version_reset';

/** Unregister every service worker and delete all Cache Storage entries. */
async function clearServiceWorkerState() {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.allSettled(registrations.map((registration) => registration.unregister()));
    if (typeof caches !== 'undefined') {
        const cacheNames = await caches.keys();
        await Promise.allSettled(cacheNames.map((name) => caches.delete(name)));
    }
}

export async function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) {
        return;
    }
    try {
        const config = await apiGet('/api/config');
        if (config && config.env === 'production') {
            const serverVersion = typeof config.appVersion === 'string' ? config.appVersion : '';
            // Self-heal a stale cached shell: the modules running in this page
            // can be from an older release than the server when a previous
            // service worker cache was never replaced. Drop the worker +
            // caches and reload once (sessionStorage-guarded so a persistent
            // mismatch cannot reload-loop).
            if (serverVersion && APP_VERSION && serverVersion !== APP_VERSION) {
                let alreadyTried = null;
                try { alreadyTried = sessionStorage.getItem(SW_RESET_KEY); } catch { /* ignore */ }
                if (alreadyTried !== serverVersion) {
                    try { sessionStorage.setItem(SW_RESET_KEY, serverVersion); } catch { /* ignore */ }
                    await clearServiceWorkerState();
                    window.location.reload();
                    return;
                }
            }
            const hadController = !!navigator.serviceWorker.controller;
            let refreshing = false;
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (refreshing || !hadController) {
                    return;
                }
                refreshing = true;
                window.location.reload();
            });
            // Cache-bust the worker script with the server version and bypass
            // the HTTP cache so a proxy/CDN can never pin an old worker.
            const swUrl = `./service-worker.js?v=${encodeURIComponent(serverVersion || APP_VERSION)}`;
            const registration = await navigator.serviceWorker.register(swUrl, { updateViaCache: 'none' });
            try { await registration.update(); } catch { /* best-effort */ }
        } else {
            await clearServiceWorkerState();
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
 * @returns {Promise<'setup'|'login'|'child'|'parent'>} which view was entered.
 */
export async function bootstrap() {
    // First-run setup: when no account exists yet, claim screen replaces login.
    // Fail-open: an unreachable status endpoint (offline) falls through to the
    // normal session check / cached-user path below.
    let authStatus = null;
    try {
        authStatus = await apiGet('/api/auth/status');
    } catch {
        // ignore — offline or status endpoint unavailable
    }
    if (authStatus && authStatus.setup_required) {
        authenticated = false;
        currentUser = null;
        paintRoleBar = null;
        showSetupScreen();
        return 'setup';
    }

    let me;
    let offlineFallback = false;
    try {
        me = await apiGet('/api/auth/me');
        saveCachedUser(me);
    } catch (e) {
        const offline = !e || !e.status || e.status === 0;
        if (offline) {
            const cachedUser = loadCachedUser();
            if (cachedUser && typeof cachedUser === 'object' && cachedUser.role) {
                me = cachedUser;
                offlineFallback = true;
            }
        } else if (e?.status === 401 || e?.status === 403) {
            clearCachedUser();
        }
        if (!me) {
            // 401 (expected when logged out) or any other failure: show the login
            // screen rather than a blank page — the user can retry by reloading.
            console.warn('Auth check failed (status %s):', (e && e.status) || 'unknown', e);
            authenticated = false;
            currentUser = null;
            hideLogin();
            showLoginScreen();
            return 'login';
        }
    }

    hideLogin();
    currentUser = me;
    authenticated = true;
    ensureHashListener();

    if (me && me.role === 'parent') {
        if (offlineFallback && (window.location.hash || '') === '#/child') {
            showRoleBarFor(me);
            // showRoleBarFor enters Parent View for parents; keep the child
            // route on an offline reload and enter Child View instead.
            window.history.replaceState(null, '', '#/child');
            repaintRoleBar('child');
            await enterChildView();
            return 'child';
        }
        showRoleBarFor(me);
        return 'parent';
    }

    // Default (and explicit 'child') → Child View, forced to #/child.
    showRoleBarFor(me);
    if ((window.location.hash || '') !== '#/child') {
        window.history.replaceState(null, '', '#/child');
    }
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
    loadMapConfig().catch((e) => console.warn('loadMapConfig failed:', e));
    setupServiceWorker();
    bootstrap().catch((e) => {
        console.error('Bootstrap failed:', e);
        showLoginScreen();
    });
});

export { hideLogin, showLogin, showLoginScreen, showSetupScreen, enterChildView, enterParentView, showRoleBarFor, handleLogout, navigate, parseHash, renderRoute, onStartRun };