/**
 * map_config.js — runtime tile configuration (url + attribution) for Leaflet.
 *
 * Starts at the canonical OpenStreetMap tile endpoint; loadMapConfig() refreshes
 * it from GET /api/config at startup and swallows failures so offline boot
 * keeps the defaults.
 *
 * Vanilla ES6+ only — no dependencies, no Google URLs or keys here.
 */
import { apiGet } from './api_client.js';

export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const DEFAULT_TILE_ATTRIBUTION = '&copy; OpenStreetMap contributors';

let currentTileConfig = {
    url: DEFAULT_TILE_URL,
    attribution: DEFAULT_TILE_ATTRIBUTION,
};

/** @returns {{ url: string, attribution: string }} */
export function getTileConfig() {
    return { ...currentTileConfig };
}

function isValidTileUrl(url) {
    return typeof url === 'string' && url.includes('{z}');
}

/**
 * Update the tile config. Invalid/omitted values keep the current value.
 * @param {{ url?: string, attribution?: string }} [config]
 */
export function setTileConfig({ url, attribution } = {}) {
    if (isValidTileUrl(url)) {
        currentTileConfig = { ...currentTileConfig, url };
    }
    if (typeof attribution === 'string' && attribution.length > 0) {
        currentTileConfig = { ...currentTileConfig, attribution };
    }
    return getTileConfig();
}

/**
 * Fetch /api/config and apply its tileUrl (if valid). Never throws; errors are
 * swallowed and the defaults/previous values are kept.
 * @returns {Promise<{ url: string, attribution: string }>}
 */
export async function loadMapConfig() {
    try {
        const cfg = await apiGet('/api/config');
        if (cfg && isValidTileUrl(cfg.tileUrl)) {
            setTileConfig({ url: cfg.tileUrl });
        }
    } catch {
        // Offline or server error: keep current (default) tile config.
    }
    return getTileConfig();
}
