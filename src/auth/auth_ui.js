/**
 * auth_ui.js — login view + role bar UI (Vanilla ES6+, no dependencies).
 *
 * - renderLoginView(container, onSuccess): username/password form posting to
 *   POST /api/auth/login, with inline validation and server error display.
 * - renderSetupView(container, onSuccess, { onAlreadySetup }): first-run form
 *   posting to POST /api/auth/setup to create the first parent account.
 * - renderRoleBar(container, user, { activeMode, onSwitchMode, onLogout }):
 *     * parent → role label + "Child View" / "Parent Manager" / "Logout"
 *     * child  → role label + a single small "Logout" button (zero parent controls)
 *
 * All markup is scoped under #auth-overlay / .role-bar / .auth-… classes and
 * styled in styles/parent.css so it never leaks into styles/main.css.
 */

import { apiPost } from '../services/api_client.js';
import { ApiClientError } from '../services/api_client.js';

/** Escape user-provided strings before interpolating into innerHTML. */
export function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Human-readable message for a failed API call.
 * @param {ApiClientError | Error} err
 */
export function errorText(err) {
    if (err instanceof ApiClientError) {
        switch (err.status) {
            case 0:
                return 'Network error — check that the server is running and try again.';
            case 400:
                return err.field && err.field !== 'body'
                    ? `Please check the "${err.field}" field.`
                    : 'Please check your input and try again.';
            case 401:
                return 'Username or password is incorrect.';
            case 403:
                return err.reason === 'owner'
                    ? 'You do not own this resource.'
                    : 'Your account does not have permission for that.';
            case 404:
                return 'Not found.';
            case 429:
                return 'Too many attempts. Please wait a few minutes and try again.';
            default:
                return 'Something went wrong. Try again.';
        }
    }
    return 'Something went wrong. Try again.';
}

/**
 * Render the login card into `container` (e.g. the #auth-overlay element).
 *
 * @param {HTMLElement} container
 * @param {(result: { token: string|null, user_id: number, role: string }) => void} onSuccess
 *        Called with the parsed POST /api/auth/login response once login succeeds.
 */
export function renderLoginView(container, onSuccess) {
    if (!container) {
        throw new TypeError('renderLoginView requires a container element');
    }
    if (typeof onSuccess !== 'function') {
        throw new TypeError('renderLoginView requires an onSuccess callback');
    }

    container.classList.add('auth-overlay');
    container.innerHTML = `
        <div class="auth-card" role="dialog" aria-labelledby="auth-title">
            <h1 class="auth-title" id="auth-title">Van Explorer</h1>
            <p class="auth-subtitle">Who's riding along?</p>
            <form class="auth-form" novalidate>
                <div class="auth-field">
                    <label class="auth-label" for="auth-username">Username</label>
                    <input class="auth-input" type="text" id="auth-username" name="username"
                           autocomplete="username" required />
                    <p class="auth-field-error" id="auth-username-error" role="alert" hidden></p>
                </div>
                <div class="auth-field">
                    <label class="auth-label" for="auth-password">Password</label>
                    <input class="auth-input" type="password" id="auth-password" name="password"
                           autocomplete="current-password" required />
                    <p class="auth-field-error" id="auth-password-error" role="alert" hidden></p>
                </div>
                <p class="auth-error" id="auth-form-error" role="alert" hidden></p>
                <button class="auth-submit" type="submit">Log In</button>
            </form>
        </div>
    `;

    const form = container.querySelector('.auth-form');
    const usernameInput = container.querySelector('#auth-username');
    const passwordInput = container.querySelector('#auth-password');
    const usernameError = container.querySelector('#auth-username-error');
    const passwordError = container.querySelector('#auth-password-error');
    const formError = container.querySelector('#auth-form-error');
    const submitButton = container.querySelector('.auth-submit');

    function setFieldError(inputEl, errorEl, message) {
        if (message) {
            errorEl.textContent = message;
            errorEl.hidden = false;
            inputEl.classList.add('auth-input-invalid');
        } else {
            errorEl.textContent = '';
            errorEl.hidden = true;
            inputEl.classList.remove('auth-input-invalid');
        }
    }

    function clearErrors() {
        setFieldError(usernameInput, usernameError, '');
        setFieldError(passwordInput, passwordError, '');
        formError.textContent = '';
        formError.hidden = true;
    }

    function setFormError(message) {
        formError.textContent = message;
        formError.hidden = !message;
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors();

        const username = usernameInput.value.trim();
        const password = passwordInput.value;
        if (username === '') {
            setFieldError(usernameInput, usernameError, 'Username is required.');
            usernameInput.focus();
            return;
        }
        if (password === '') {
            setFieldError(passwordInput, passwordError, 'Password is required.');
            passwordInput.focus();
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Logging in…';
        try {
            const result = await apiPost('/api/auth/login', { username, password });
            onSuccess(result);
        } catch (err) {
            if (err instanceof ApiClientError && err.status === 400 && err.field) {
                if (err.field === 'password') {
                    setFieldError(passwordInput, passwordError, 'Password is required.');
                    passwordInput.focus();
                } else if (err.field !== 'body') {
                    setFieldError(usernameInput, usernameError, 'Username is required.');
                    usernameInput.focus();
                } else {
                    setFormError('Please check your input and try again.');
                }
            } else {
                setFormError(errorText(err));
            }
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = 'Log In';
        }
    });

    usernameInput.focus();
}

/**
 * Render the first-run setup card into `container` (the #auth-overlay element).
 * Shown only while GET /api/auth/status reports `setup_required`: creates the
 * first parent account via POST /api/auth/setup (which also signs it in).
 *
 * @param {HTMLElement} container
 * @param {(result: { token: string|null, user_id: number, role: string }) => void} onSuccess
 *        Called with the parsed POST /api/auth/setup response once setup succeeds.
 * @param {{ onAlreadySetup?: () => void }} [options]
 *        onAlreadySetup is called when the server answers 409 (setup already
 *        complete) so the caller can switch to the login card.
 */
export function renderSetupView(container, onSuccess, options = {}) {
    if (!container) {
        throw new TypeError('renderSetupView requires a container element');
    }
    if (typeof onSuccess !== 'function') {
        throw new TypeError('renderSetupView requires an onSuccess callback');
    }
    const { onAlreadySetup } = options;

    container.classList.add('auth-overlay');
    container.innerHTML = `
        <div class="auth-card" role="dialog" aria-labelledby="setup-title">
            <h1 class="auth-title" id="setup-title">Welcome to Van Explorer</h1>
            <p class="auth-subtitle">Create the first parent account to get started.</p>
            <form class="auth-form" novalidate>
                <div class="auth-field">
                    <label class="auth-label" for="setup-username">Username</label>
                    <input class="auth-input" type="text" id="setup-username" name="username"
                           autocomplete="username" required />
                    <p class="auth-field-error" id="setup-username-error" role="alert" hidden></p>
                </div>
                <div class="auth-field">
                    <label class="auth-label" for="setup-display-name">Display Name <span class="pe-label__optional">(optional)</span></label>
                    <input class="auth-input" type="text" id="setup-display-name" name="display_name"
                           autocomplete="name" />
                    <p class="auth-field-error" id="setup-display-name-error" role="alert" hidden></p>
                </div>
                <div class="auth-field">
                    <label class="auth-label" for="setup-password">Password</label>
                    <input class="auth-input" type="password" id="setup-password" name="password"
                           autocomplete="new-password" required />
                    <p class="auth-field-error" id="setup-password-error" role="alert" hidden></p>
                </div>
                <div class="auth-field">
                    <label class="auth-label" for="setup-password-confirm">Confirm Password</label>
                    <input class="auth-input" type="password" id="setup-password-confirm" name="password_confirm"
                           autocomplete="new-password" required />
                    <p class="auth-field-error" id="setup-password-confirm-error" role="alert" hidden></p>
                </div>
                <p class="auth-error" id="setup-form-error" role="alert" hidden></p>
                <button class="auth-submit" type="submit">Create Parent Account</button>
            </form>
        </div>
    `;

    const form = container.querySelector('.auth-form');
    const usernameInput = container.querySelector('#setup-username');
    const displayNameInput = container.querySelector('#setup-display-name');
    const passwordInput = container.querySelector('#setup-password');
    const confirmInput = container.querySelector('#setup-password-confirm');
    const usernameError = container.querySelector('#setup-username-error');
    const displayNameError = container.querySelector('#setup-display-name-error');
    const passwordError = container.querySelector('#setup-password-error');
    const confirmError = container.querySelector('#setup-password-confirm-error');
    const formError = container.querySelector('#setup-form-error');
    const submitButton = container.querySelector('.auth-submit');
    function setFieldError(inputEl, errorEl, message) {
        if (message) {
            errorEl.textContent = message;
            errorEl.hidden = false;
            inputEl.classList.add('auth-input-invalid');
        } else {
            errorEl.textContent = '';
            errorEl.hidden = true;
            inputEl.classList.remove('auth-input-invalid');
        }
    }

    function clearErrors() {
        setFieldError(usernameInput, usernameError, '');
        setFieldError(displayNameInput, displayNameError, '');
        setFieldError(passwordInput, passwordError, '');
        setFieldError(confirmInput, confirmError, '');
        formError.textContent = '';
        formError.hidden = true;
    }

    function setFormError(message) {
        formError.textContent = message;
        formError.hidden = !message;
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors();

        const username = usernameInput.value.trim();
        const displayName = displayNameInput.value.trim();
        const password = passwordInput.value;
        const confirm = confirmInput.value;

        if (username === '') {
            setFieldError(usernameInput, usernameError, 'Username is required.');
            usernameInput.focus();
            return;
        }
        if (password === '') {
            setFieldError(passwordInput, passwordError, 'Password is required.');
            passwordInput.focus();
            return;
        }
        if (confirm === '') {
            setFieldError(confirmInput, confirmError, 'Please confirm the password.');
            confirmInput.focus();
            return;
        }
        if (confirm !== password) {
            setFieldError(confirmInput, confirmError, 'Passwords do not match.');
            confirmInput.focus();
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Creating…';
        try {
            const body = { username, password };
            if (displayName !== '') {
                body.display_name = displayName;
            }
            const result = await apiPost('/api/auth/setup', body);
            onSuccess(result);
        } catch (err) {
            if (err instanceof ApiClientError && err.status === 400 && err.field && err.field !== 'body') {
                if (err.field === 'password') {
                    setFieldError(passwordInput, passwordError, 'Password is required.');
                    passwordInput.focus();
                } else if (err.field === 'display_name') {
                    setFieldError(displayNameInput, displayNameError, 'Please check the display name.');
                    displayNameInput.focus();
                } else {
                    setFieldError(usernameInput, usernameError, 'Username is required.');
                    usernameInput.focus();
                }
            } else if (err instanceof ApiClientError && err.status === 409) {
                if (typeof onAlreadySetup === 'function') {
                    onAlreadySetup();
                } else {
                    setFormError('Setup is already complete — please log in.');
                }
            } else if (err instanceof ApiClientError && err.status === 403) {
                setFormError('First-run setup is unavailable on this server.');
            } else {
                setFormError(errorText(err));
            }
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = 'Create Parent Account';
        }
    });

    usernameInput.focus();
}

/**
 * Render the role bar into `container` (e.g. the #role-bar element).
 *
 * @param {HTMLElement} container
 * @param {{ user_id: number, role: 'parent'|'child' }} user
 * @param {{
 *   activeMode?: 'child'|'parent',
 *   onSwitchMode?: (mode: 'child'|'parent') => void,
 *   onLogout?: () => void,
 * }} [options]
 */
export function renderRoleBar(container, user, options = {}) {
    if (!container) {
        throw new TypeError('renderRoleBar requires a container element');
    }
    if (!user || typeof user.role !== 'string') {
        throw new TypeError('renderRoleBar requires a user object with a role');
    }
    const { activeMode, onSwitchMode, onLogout } = options;
    const isParent = user.role === 'parent';

    container.innerHTML = '';
    container.classList.add('role-bar');
    // Clear any variant modifier left over from a previous render so the bar
    // doesn't accumulate both parent and child styling after a role switch.
    container.classList.remove('role-bar--parent', 'role-bar--child');
    if (isParent) {
        container.classList.add('role-bar--parent');
    } else {
        container.classList.add('role-bar--child');
    }

    const roleLabel = document.createElement('span');
    roleLabel.className = 'role-bar__label';
    roleLabel.textContent = isParent ? 'Parent' : 'Child';

    const actions = document.createElement('div');
    actions.className = 'role-bar__actions';

    const logoutButton = document.createElement('button');
    logoutButton.type = 'button';
    logoutButton.className = 'role-bar__btn role-bar__btn--logout';
    logoutButton.textContent = 'Logout';
    logoutButton.addEventListener('click', () => {
        if (typeof onLogout === 'function') {
            onLogout();
        }
    });

    if (isParent) {
        const childButton = document.createElement('button');
        childButton.type = 'button';
        childButton.className = 'role-bar__btn role-bar__btn--mode';
        childButton.dataset.mode = 'child';
        childButton.textContent = 'Child View';
        if (activeMode === 'child') {
            childButton.classList.add('role-bar__btn--active');
        }
        childButton.addEventListener('click', () => {
            if (typeof onSwitchMode === 'function') {
                onSwitchMode('child');
            }
        });

        const parentButton = document.createElement('button');
        parentButton.type = 'button';
        parentButton.className = 'role-bar__btn role-bar__btn--mode';
        parentButton.dataset.mode = 'parent';
        parentButton.textContent = 'Parent Manager';
        if (activeMode === 'parent') {
            parentButton.classList.add('role-bar__btn--active');
        }
        parentButton.addEventListener('click', () => {
            if (typeof onSwitchMode === 'function') {
                onSwitchMode('parent');
            }
        });

        actions.appendChild(childButton);
        actions.appendChild(parentButton);
        actions.appendChild(logoutButton);
    } else {
        // Child: a single compact logout — never any parent controls.
        actions.appendChild(logoutButton);
    }

    container.appendChild(roleLabel);
    container.appendChild(actions);
}

/**
 * Best-effort session logout: the server clears the cookie regardless,
 * so treat a 401 (session already gone) as success too.
 * @returns {Promise<boolean>} true if the server acknowledged the logout.
 */
export async function requestLogout() {
    try {
        const result = await apiPost('/api/auth/logout', {});
        return Boolean(result && result.success);
    } catch {
        return true;
    }
}