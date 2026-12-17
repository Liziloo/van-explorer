/**
 * api_client.js — small fetch wrapper for the Van Explorer API (docs/spec-api.md).
 *
 * - JSON in/out, `credentials: 'same-origin'` (session cookie + optional Bearer).
 * - Non-2xx responses reject with an ApiClientError exposing:
 *     err.status  — HTTP status code
 *     err.error   — JSON `error` key (e.g. 'unauthorized', 'invalid')
 *     err.field   — JSON `field` key (400 validation errors)
 *     err.reason  — JSON `reason` key (403 errors: 'role' | 'owner')
 * - apiUpload(path, formData) sends multipart/form-data (no JSON content type).
 *
 * Vanilla ES6+ only — no dependencies, no Google URLs or keys here.
 */

/**
 * Error thrown for non-2xx API responses. Carries the parsed JSON error body
 * as first-class fields so callers can branch on err.status / err.field etc.
 */
export class ApiClientError extends Error {
    /**
     * @param {number} status  HTTP status code.
     * @param {{ error?: string, field?: string, reason?: string, [k: string]: unknown }} [body]
     */
    constructor(status, body = {}) {
        const error = typeof body.error === 'string' ? body.error : 'request_failed';
        super(error);
        this.name = 'ApiClientError';
        this.status = status;
        this.error = error;
        this.field = typeof body.field === 'string' ? body.field : undefined;
        this.reason = typeof body.reason === 'string' ? body.reason : undefined;
    }
}

/**
 * @param {string} [token] Optional bearer token (session cookie is the default path).
 * @returns {{ token: string | null, setToken: (t: string | null) => void }}
 */
function createTokenStore(token = null) {
    return {
        token: token || null,
        setToken(next) {
            this.token = next || null;
        },
    };
}

function buildHeaders(store, { json, hasBody, multipart } = {}) {
    const headers = {};
    if (store.token) {
        headers.Authorization = `Bearer ${store.token}`;
    }
    if (json && hasBody && !multipart) {
        headers['Content-Type'] = 'application/json';
    }
    return headers;
}

function isJsonContentType(contentType) {
    return typeof contentType === 'string' && contentType.includes('application/json');
}

async function parseResponse(res) {
    if (res.status === 204) {
        return null;
    }
    const text = await res.text();
    if (text === '') {
        return null;
    }
    if (isJsonContentType(res.headers.get('Content-Type'))) {
        try {
            return JSON.parse(text);
        } catch {
            return text;
        }
    }
    return text;
}

async function request(store, method, path, body, { json = true, multipart = false, signal } = {}) {
    const options = {
        method,
        credentials: 'same-origin',
        headers: buildHeaders(store, { json, hasBody: body != null, multipart }),
    };
    if (body != null) {
        options.body = multipart ? body : JSON.stringify(body);
    }
    const timeoutController = (!signal && typeof AbortController !== 'undefined') ? new AbortController() : null;
    let timedOut = false;
    const timeoutId = timeoutController ? setTimeout(() => { timedOut = true; timeoutController.abort(); }, multipart ? 60000 : 15000) : null;
    timeoutId?.unref?.();
    const requestSignal = signal || (timeoutController ? timeoutController.signal : undefined);
    if (requestSignal) {
        options.signal = requestSignal;
    }

    let res;
    try {
        res = await fetch(path, options);
    } catch (err) {
        if (err && err.name === 'AbortError' && !timedOut) {
            throw err;
        }
        if (timedOut) {
            throw new ApiClientError(0, { error: 'network_error' });
        }
        // Network-level failure (offline, server down). Keep the original for
        // debugging but surface a stable message.
        const netError = new ApiClientError(0, { error: 'network_error' });
        netError.cause = err;
        throw netError;
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
    }

    const data = await parseResponse(res);
    if (!res.ok) {
        const bodyObj = (data !== null && typeof data === 'object') ? data : {};
        throw new ApiClientError(res.status, bodyObj);
    }
    return data;
}

/**
 * Shared factory so tests can swap in a token store; the module-level
 * convenience functions below all delegate to one default instance.
 */
function createApiClient(options = {}) {
    const store = createTokenStore(options.token);
    return {
        setToken: (token) => store.setToken(token),
        get token() {
            return store.token;
        },
        get: (path, options) => request(store, 'GET', path, undefined, options ?? {}),
        post: (path, body) => request(store, 'POST', path, body ?? undefined),
        patch: (path, body) => request(store, 'PATCH', path, body ?? undefined),
        del: (path, body) => request(store, 'DELETE', path, body ?? undefined),
        upload: (path, formData) => request(store, 'POST', path, formData, { multipart: true }),
    };
}

const client = createApiClient();

/** GET a JSON endpoint. Resolves with the parsed JSON body (or null for 204). */
export function apiGet(path, options) {
    return client.get(path, options);
}

/** POST a JSON body (or nothing) to an endpoint. */
export function apiPost(path, body) {
    return client.post(path, body);
}

/** PATCH a JSON body to an endpoint. */
export function apiPatch(path, body) {
    return client.patch(path, body);
}

/** DELETE an endpoint (optional JSON body, per spec). */
export function apiDelete(path, body) {
    return client.del(path, body);
}

/**
 * POST a multipart upload (e.g. POST /api/images). The browser sets the
 * multipart boundary automatically — do NOT set Content-Type manually.
 */
export function apiUpload(path, formData) {
    if (!(formData instanceof FormData)) {
        throw new TypeError('apiUpload(path, formData) requires a FormData instance');
    }
    return client.upload(path, formData);
}

/** Store a bearer token for subsequent calls (session cookie remains primary). */
export function setAuthToken(token) {
    client.setToken(token);
}

export default client;