import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TILE_URL,
  getTileConfig,
  setTileConfig,
  loadMapConfig,
} from '../../src/services/map_config.js';

function fakeConfigResponse(body) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify(body),
  };
}

test('getTileConfig() defaults to the canonical OSM tile URL', () => {
  assert.equal(
    getTileConfig().url,
    'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  );
});

test('setTileConfig() updates the url when it contains {z}', () => {
  try {
    setTileConfig({ url: 'https://tiles.example/{z}/{x}/{y}.png' });
    assert.equal(
      getTileConfig().url,
      'https://tiles.example/{z}/{x}/{y}.png',
    );
  } finally {
    setTileConfig({ url: DEFAULT_TILE_URL });
  }
});

test('setTileConfig() keeps the previous url when the template is invalid', () => {
  try {
    setTileConfig({ url: 'https://tiles.example/{z}/{x}/{y}.png' });
    setTileConfig({ url: 'no-template' });
    assert.equal(
      getTileConfig().url,
      'https://tiles.example/{z}/{x}/{y}.png',
    );
  } finally {
    setTileConfig({ url: DEFAULT_TILE_URL });
  }
});

test('loadMapConfig() applies tileUrl from /api/config', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    fakeConfigResponse({
      env: 'test',
      appVersion: '1',
      tileUrl: 'https://custom.example/{z}/{x}/{y}.png',
    });
  try {
    await loadMapConfig();
    assert.equal(
      getTileConfig().url,
      'https://custom.example/{z}/{x}/{y}.png',
    );
  } finally {
    globalThis.fetch = originalFetch;
    setTileConfig({ url: DEFAULT_TILE_URL });
  }
});

test('loadMapConfig() keeps the previous url when fetch fails', async () => {
  const originalFetch = globalThis.fetch;
  try {
    setTileConfig({ url: 'https://custom.example/{z}/{x}/{y}.png' });
    globalThis.fetch = async () => {
      throw new Error('network down');
    };
    const result = await loadMapConfig();
    assert.equal(result.url, 'https://custom.example/{z}/{x}/{y}.png');
    assert.equal(
      getTileConfig().url,
      'https://custom.example/{z}/{x}/{y}.png',
    );
  } finally {
    globalThis.fetch = originalFetch;
    setTileConfig({ url: DEFAULT_TILE_URL });
  }
});
