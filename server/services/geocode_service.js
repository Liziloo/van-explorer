// server/services/geocode_service.js
// Geocode service — searches addresses via the Nominatim API (server-side
// only, so the identifying User-Agent never comes from the client), caches
// results in memory, and enforces Nominatim's usage policy of at most one
// request per second by spacing upstream calls at least 1100 ms apart.

import { ApiError } from '../app.js';

const MIN_DELAY_MS = 1100;
const MAX_CACHE_ENTRIES = 200;
const MAX_QUERY_LENGTH = 200;
const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Map one raw Nominatim result to the shape the client consumes. */
function normalizeResult(r) {
  return {
    display_name: r.display_name || '',
    lat: Number(r.lat),
    lng: Number(r.lon),
    city: r.address?.city || r.address?.town || r.address?.village || '',
    county: r.address?.county || '',
    state: r.address?.state || '',
  };
}

/**
 * Factory for the geocode service.
 *
 * @param {{ fetchFn?: typeof fetch, userAgent?: string }} [options]
 * @returns {{ searchAddress: (query: string) => Promise<Array<object>> }}
 */
export function createGeocodeService(
  { fetchFn = fetch, userAgent = 'VanExplorer/2.0 (self-hosted road-trip app)' } = {},
) {
  const cache = new Map();
  // Promise queue serializing upstream calls; `lastCallAt` marks the start
  // of the most recent one so consecutive calls stay >= MIN_DELAY_MS apart.
  let queue = Promise.resolve();
  let lastCallAt = 0;

  function cacheGet(key) {
    if (!cache.has(key)) return undefined;
    const value = cache.get(key);
    cache.delete(key); // refresh recency for LRU-style eviction
    cache.set(key, value);
    return value;
  }

  function cacheSet(key, value) {
    cache.delete(key);
    cache.set(key, value);
    while (cache.size > MAX_CACHE_ENTRIES) {
      cache.delete(cache.keys().next().value);
    }
  }

  async function fetchUpstream(trimmed) {
    const wait = MIN_DELAY_MS - (Date.now() - lastCallAt);
    if (lastCallAt > 0 && wait > 0) await sleep(wait);
    lastCallAt = Date.now();

    const url = `${NOMINATIM_SEARCH_URL}?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(trimmed)}`;
    let data;
    try {
      const response = await fetchFn(url, {
        headers: { 'User-Agent': userAgent, 'Accept-Language': 'en' },
      });
      if (!response.ok) throw new Error(`Nominatim responded ${response.status}`);
      data = await response.json();
    } catch {
      throw new ApiError(503, 'geocoding_unavailable');
    }
    if (!Array.isArray(data)) throw new ApiError(503, 'geocoding_unavailable');
    return data.map(normalizeResult);
  }

  /**
   * Search for addresses matching `query` (see module header).
   *
   * @param {string} query
   * @returns {Promise<Array<{ display_name: string, lat: number, lng: number, city: string, county: string, state: string }>>}
   * @throws {ApiError} 400 blank/over-long query, 503 upstream Nominatim failure
   */
  async function searchAddress(query) {
    if (typeof query !== 'string' || query.trim().length === 0) {
      throw ApiError.badRequest('q', 'q must be a non-empty string');
    }
    const trimmed = query.trim();
    if (trimmed.length > MAX_QUERY_LENGTH) {
      throw ApiError.badRequest('q', `q must be at most ${MAX_QUERY_LENGTH} characters`);
    }

    const key = trimmed.toLowerCase();
    const cached = cacheGet(key);
    if (cached !== undefined) return cached;

    // Serialize the upstream call through the queue; re-check the cache
    // inside so a concurrent duplicate search does not fetch twice.
    const run = queue.then(async () => {
      const hit = cacheGet(key);
      if (hit !== undefined) return hit;
      const results = await fetchUpstream(trimmed);
      cacheSet(key, results);
      return results;
    });
    queue = run.catch(() => {}); // keep the queue alive after a failure
    return run;
  }

  return { searchAddress };
}

export default createGeocodeService;
