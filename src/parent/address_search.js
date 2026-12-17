/**
 * address_search.js — reusable type-ahead address suggestion helper for
 * parent-facing forms (map picker, live-run unplanned stop form).
 *
 * Plain ES module, no dependencies. Fetching goes through the shared API
 * client so no provider keys or routing URLs live in client code.
 */
import { apiGet } from '../services/api_client.js';

export const MIN_QUERY_LENGTH = 3;
export const DEFAULT_DEBOUNCE_MS = 350;

/**
 * Create a debounced, cached, cancelable suggestion controller.
 *
 * @param {object} [options]
 * @param {(query: string, signal?: AbortSignal) => Promise<unknown[]>} options.fetchSuggestions
 * @param {(results: unknown[]) => void} options.onResults
 * @param {number} [options.minLength]
 * @param {number} [options.debounceMs]
 * @param {Function} [options.setTimer]
 * @param {Function} [options.clearTimer]
 * @returns {{ onInput: (rawValue: string) => void, cancel: () => void }}
 */
export function createSuggestionController({
  fetchSuggestions,
  onResults,
  minLength = MIN_QUERY_LENGTH,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (typeof fetchSuggestions !== 'function') {
    throw new TypeError('createSuggestionController requires a fetchSuggestions function');
  }
  if (typeof onResults !== 'function') {
    throw new TypeError('createSuggestionController requires an onResults function');
  }

  const cache = new Map();
  let timer = null;
  let controller = null;
  let seq = 0;

  function cancel() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    if (controller) {
      controller.abort();
      controller = null;
    }
    seq += 1;
  }

  function onInput(rawValue) {
    const query = String(rawValue ?? '').trim();
    cancel();
    if (query.length < minLength) {
      onResults([]);
      return;
    }
    const key = query.toLowerCase();
    if (cache.has(key)) {
      onResults(cache.get(key));
      return;
    }
    const mySeq = seq;
    timer = setTimer(async () => {
      timer = null;
      const myController = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      controller = myController;
      try {
        const results = await fetchSuggestions(query, myController ? myController.signal : undefined);
        if (mySeq !== seq) return;
        const list = Array.isArray(results) ? results : [];
        cache.set(key, list);
        onResults(list);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (mySeq === seq) onResults([]);
      } finally {
        if (controller === myController) controller = null;
      }
    }, debounceMs);
  }

  return { onInput, cancel };
}

/**
 * Wire an input element and a results container to a suggestion controller.
 *
 * @param {object} [options]
 * @param {HTMLInputElement} options.input
 * @param {HTMLElement} options.resultsEl
 * @param {(result: any) => void} [options.onPick]
 * @param {(result: any) => string} [options.renderLabel]
 */
export function attachAddressSearch({
  input,
  resultsEl,
  onPick,
  renderLabel = (r) => r.display_name || `${r.lat}, ${r.lng}`,
  ...controllerOptions
} = {}) {
  const controller = createSuggestionController({
    ...controllerOptions,
    fetchSuggestions: (query, signal) => apiGet(
      '/api/geocode/suggest?q=' + encodeURIComponent(query),
      signal ? { signal } : undefined,
    ).then((data) => (data && Array.isArray(data.results) ? data.results : [])),
    onResults: (results) => {
      resultsEl.replaceChildren();
      for (const result of results) {
        if (typeof result?.lat !== 'number' || !Number.isFinite(result.lat)) continue;
        if (typeof result?.lng !== 'number' || !Number.isFinite(result.lng)) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = renderLabel(result);
        btn.addEventListener('click', () => {
          resultsEl.replaceChildren();
          if (typeof onPick === 'function') onPick(result);
        });
        resultsEl.appendChild(btn);
      }
    },
  });

  input.addEventListener('input', () => controller.onInput(input.value));

  return {
    clear: () => {
      resultsEl.replaceChildren();
      controller.cancel();
    },
  };
}
