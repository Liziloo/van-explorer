/**
 * user_manager.js — Parent Manager user management UI (Vanilla ES6+, no deps).
 *
 * renderUserManager(container, { onBack, currentUserId }):
 *   - Loads GET /api/users and lists each account's display name, username,
 *     role and created timestamp.
 *   - "Add User" form: POST /api/users with username, display_name, role
 *     (child|parent) and password; reloads the list on success.
 *   - Per-account Delete button (DELETE /api/users/:id) for every account
 *     except the signed-in parent (currentUserId). The server transfers any
 *     trips/images/runs owned by the deleted account to the acting parent and
 *     keeps run history (choices/discoveries unattributed).
 *   - All API validation/auth errors surface inline (per-field errors + shared
 *     error banner), reusing errorText() from auth_ui.js.
 *
 * Markup is scoped under .pe-user-… classes and styled in styles/parent.css.
 */

import { apiGet, apiPost, apiDelete } from '../services/api_client.js';
import { ApiClientError } from '../services/api_client.js';
import { errorText } from '../auth/auth_ui.js';

/**
 * Format a user `created_at` value for display (falls back gracefully if the
 * field is missing or not a valid date).
 * @param {string|number|Date|null|undefined} value
 * @returns {string}
 */
function formatCreatedAt(value) {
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
 * Render a single account card into `ul`.
 *
 * @param {HTMLElement} ul
 * @param {{ user_id: number, username: string, display_name?: string|null, role: string,
 *           created_at?: string|null, has_password?: boolean }} user
 * @param {{ isSelf?: boolean, reload?: () => Promise<void>, showBanner?: (message: string) => void }} [handlers]
 */
function renderUserCard(ul, user, handlers = {}) {
    const { isSelf = false, reload, showBanner } = handlers;

    const li = document.createElement('li');
    li.className = 'pe-user-card';
    li.dataset.userId = String(user.user_id);

    li.innerHTML = `
        <div class="pe-user-card__body">
            <p class="pe-user-card__name"></p>
            <p class="pe-user-card__username"></p>
            <p class="pe-user-card__meta"></p>
            <p class="pe-user-card__error" role="alert" hidden></p>
        </div>
        <span class="pe-user-card__role"></span>
        <div class="pe-user-card__actions"></div>
    `;

    const nameEl = li.querySelector('.pe-user-card__name');
    const usernameEl = li.querySelector('.pe-user-card__username');
    const metaEl = li.querySelector('.pe-user-card__meta');
    const errorEl = li.querySelector('.pe-user-card__error');
    const roleEl = li.querySelector('.pe-user-card__role');
    const actionsEl = li.querySelector('.pe-user-card__actions');

    const displayName = (user.display_name && String(user.display_name).trim() !== '')
        ? String(user.display_name).trim()
        : user.username;
    nameEl.textContent = displayName;
    usernameEl.textContent = `@${user.username}`;

    const metaBits = [];
    const created = formatCreatedAt(user.created_at);
    if (created) {
        metaBits.push(`Added ${created}`);
    }
    if (user.has_password === false) {
        metaBits.push('Proxy account (no local password)');
    }
    if (metaBits.length > 0) {
        metaEl.textContent = metaBits.join(' · ');
    } else {
        metaEl.hidden = true;
    }

    const role = user.role === 'parent' ? 'parent' : 'child';
    roleEl.textContent = role === 'parent' ? 'Parent' : 'Child';
    roleEl.classList.add(`pe-user-card__role--${role}`);

    if (isSelf) {
        const youBadge = document.createElement('span');
        youBadge.className = 'pe-user-card__you';
        youBadge.textContent = 'You';
        actionsEl.appendChild(youBadge);
    } else {
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'pe-btn pe-btn--danger pe-btn--sm pe-user-card__delete';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', async () => {
            errorEl.textContent = '';
            errorEl.hidden = true;
            const confirmed = window.confirm(
                `Delete account "${displayName}" (@${user.username})?\n\n` +
                'Their discoveries and choices stay in run history. ' +
                'Any trips, images, or runs they own are transferred to you. ' +
                'This cannot be undone.'
            );
            if (!confirmed) {
                return;
            }
            deleteBtn.disabled = true;
            deleteBtn.textContent = 'Deleting…';
            try {
                await apiDelete(`/api/users/${user.user_id}`);
                if (typeof reload === 'function') {
                    await reload();
                }
            } catch (err) {
                const message = (err instanceof ApiClientError && err.status === 409 && err.error === 'cannot_delete_self')
                    ? 'You cannot delete your own account.'
                    : errorText(err);
                errorEl.textContent = message;
                errorEl.hidden = false;
                if (typeof showBanner === 'function') {
                    showBanner(message);
                }
                deleteBtn.disabled = false;
                deleteBtn.textContent = 'Delete';
            }
        });
        actionsEl.appendChild(deleteBtn);
    }

    ul.appendChild(li);
}
/**
 * Render the Parent Manager user management screen into `container`.
 *
 * The container is fully rebuilt on every call: an "Add User" form, a shared
 * error banner, the list of existing accounts, and a Back button.
 *
 * @param {HTMLElement} container  e.g. the #parent-app element.
 * @param {{ onBack?: () => void, currentUserId?: number }} [options]
 *        currentUserId is the signed-in parent's user id (from /api/auth/me);
 *        their own card shows a "You" badge instead of a Delete button.
 */
export async function renderUserManager(container, options = {}) {
    if (!container) {
        throw new TypeError('renderUserManager requires a container element');
    }
    const { onBack, currentUserId } = options;

    container.innerHTML = '';
    container.classList.add('parent-app');

    const panel = document.createElement('div');
    panel.className = 'parent-app__panel';
    panel.innerHTML = `
        <h2>Manage Users</h2>
        <p class="pe-user-manager__banner" role="alert" hidden></p>

        <section class="pe-user-create" aria-labelledby="pe-user-create-title">
            <h3 id="pe-user-create-title" class="pe-user-create__title">Add User</h3>
            <form class="pe-form pe-user-create__form" novalidate>
                <div class="pe-field">
                    <label class="pe-label" for="pe-user-username">Username</label>
                    <input class="pe-input" type="text" id="pe-user-username" name="username"
                           autocomplete="off" required />
                    <p class="pe-field-error" role="alert" hidden></p>
                </div>
                <div class="pe-field">
                    <label class="pe-label" for="pe-user-display-name">Display Name</label>
                    <input class="pe-input" type="text" id="pe-user-display-name" name="display_name"
                           autocomplete="off" required />
                    <p class="pe-field-error" role="alert" hidden></p>
                </div>
                <div class="pe-field">
                    <label class="pe-label" for="pe-user-role">Role</label>
                    <select class="pe-select" id="pe-user-role" name="role">
                        <option value="child">Child</option>
                        <option value="parent">Parent</option>
                    </select>
                    <p class="pe-field-error" role="alert" hidden></p>
                </div>
                <div class="pe-field">
                    <label class="pe-label" for="pe-user-password">Password</label>
                    <input class="pe-input" type="password" id="pe-user-password" name="password"
                           autocomplete="new-password" required />
                    <p class="pe-field-error" role="alert" hidden></p>
                </div>
                <div class="pe-field">
                    <label class="pe-label" for="pe-user-password-confirm">Confirm Password</label>
                    <input class="pe-input" type="password" id="pe-user-password-confirm" name="password_confirm"
                           autocomplete="new-password" required />
                    <p class="pe-field-error" role="alert" hidden></p>
                </div>
                <p class="pe-form-error" role="alert" hidden></p>
                <div class="pe-actions">
                    <button class="pe-btn" type="submit">Add User</button>
                </div>
            </form>
        </section>

        <section class="pe-users" aria-labelledby="pe-users-title">
            <h3 id="pe-users-title" class="pe-users__title">Family Accounts</h3>
            <p class="pe-users__hint">Deleting an account keeps its discoveries and choices in run history. Any trips, images, or runs it owns are transferred to you.</p>
            <p class="pe-users__status" role="status">Loading users…</p>
            <ul class="pe-user-list pe-list" role="list"></ul>
        </section>

        <div class="pe-actions pe-user-manager__actions">
            <button type="button" class="pe-btn pe-btn--secondary pe-user-manager__back">Back to Trips</button>
        </div>
    `;

    const banner = panel.querySelector('.pe-user-manager__banner');
    const form = panel.querySelector('.pe-user-create__form');
    const usernameInput = panel.querySelector('#pe-user-username');
    const displayNameInput = panel.querySelector('#pe-user-display-name');
    const roleSelect = panel.querySelector('#pe-user-role');
    const passwordInput = panel.querySelector('#pe-user-password');
    const confirmInput = panel.querySelector('#pe-user-password-confirm');
    const usernameError = usernameInput.closest('.pe-field').querySelector('.pe-field-error');
    const displayNameError = displayNameInput.closest('.pe-field').querySelector('.pe-field-error');
    const roleError = roleSelect.closest('.pe-field').querySelector('.pe-field-error');
    const passwordError = passwordInput.closest('.pe-field').querySelector('.pe-field-error');
    const confirmError = confirmInput.closest('.pe-field').querySelector('.pe-field-error');
    const formError = panel.querySelector('.pe-form-error');
    const submitBtn = form.querySelector('.pe-btn');
    const statusEl = panel.querySelector('.pe-users__status');
    const listEl = panel.querySelector('.pe-user-list');
    const backBtn = panel.querySelector('.pe-user-manager__back');
    function showBanner(message) {
        banner.textContent = message;
        banner.hidden = !message;
    }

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
        setFieldError(usernameInput, usernameError, '');
        setFieldError(displayNameInput, displayNameError, '');
        setFieldError(roleSelect, roleError, '');
        setFieldError(passwordInput, passwordError, '');
        setFieldError(confirmInput, confirmError, '');
        formError.textContent = '';
        formError.hidden = true;
    }

    function setFormError(message) {
        formError.textContent = message;
        formError.hidden = !message;
    }

    /**
     * Load GET /api/users and (re)render the account list.
     * @returns {Promise<void>}
     */
    async function loadUsers() {
        statusEl.textContent = 'Loading users…';
        statusEl.hidden = false;
        try {
            const result = await apiGet('/api/users');
            const users = Array.isArray(result) ? result : [];

            listEl.innerHTML = '';
            if (users.length === 0) {
                statusEl.textContent = 'No accounts yet.';
                statusEl.hidden = false;
            } else {
                statusEl.hidden = true;
                for (const user of users) {
                    renderUserCard(listEl, user, {
                        isSelf: currentUserId != null && Number(user.user_id) === Number(currentUserId),
                        reload: loadUsers,
                        showBanner,
                    });
                }
            }
        } catch (err) {
            listEl.innerHTML = '';
            statusEl.textContent = errorText(err);
            statusEl.hidden = false;
            showBanner(errorText(err));
        }
    }

    backBtn.addEventListener('click', () => {
        if (typeof onBack === 'function') {
            onBack();
        }
    });
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFormErrors();
        showBanner('');

        const username = usernameInput.value.trim();
        const displayName = displayNameInput.value.trim();
        const role = roleSelect.value;
        const password = passwordInput.value;
        const confirm = confirmInput.value;

        if (username === '') {
            setFieldError(usernameInput, usernameError, 'Username is required.');
            usernameInput.focus();
            return;
        }
        if (displayName === '') {
            setFieldError(displayNameInput, displayNameError, 'Display name is required.');
            displayNameInput.focus();
            return;
        }
        if (role !== 'child' && role !== 'parent') {
            setFieldError(roleSelect, roleError, 'Please choose a role.');
            roleSelect.focus();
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

        submitBtn.disabled = true;
        submitBtn.textContent = 'Adding…';
        try {
            await apiPost('/api/users', {
                username,
                display_name: displayName,
                role,
                password,
            });
            form.reset();
            await loadUsers();
        } catch (err) {
            if (err instanceof ApiClientError && err.status === 400 && err.field && err.field !== 'body') {
                if (err.field === 'username') {
                    setFieldError(usernameInput, usernameError, 'That username is not available. Please choose another.');
                    usernameInput.focus();
                } else if (err.field === 'display_name') {
                    setFieldError(displayNameInput, displayNameError, 'Please provide a display name.');
                    displayNameInput.focus();
                } else if (err.field === 'role') {
                    setFieldError(roleSelect, roleError, 'Please choose a valid role.');
                    roleSelect.focus();
                } else if (err.field === 'password') {
                    setFieldError(passwordInput, passwordError, 'Password is required.');
                    passwordInput.focus();
                } else {
                    setFormError(errorText(err));
                }
            } else {
                setFormError(errorText(err));
            }
            showBanner(errorText(err));
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Add User';
        }
    });

    container.appendChild(panel);
    await loadUsers();
    usernameInput.focus();
}

export default renderUserManager;


