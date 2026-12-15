/**
 * geocode_service.test.js
 *
 * node:test + node:assert/strict tests for the geocode_service module
 * (createGeocodeService.searchAddress). A mock fetchFn is injected so no
 * real Nominatim calls are made.
 *
 * Run:  npm test  (or  node --test tests/server/geocode_service.test.js)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { ApiError } from '../../server/app.js';
import { createGeocodeService } from '../../server/services/geocode_service.js';

const NOMINATIM_FIXTURE = [
  {
    display_name: 'Springfield, Sangamon County, Illinois, United States',
    lat: '39.7817213',
    lon: '-89.6501481',
    address: {
      city: 'Springfield',
      county: 'Sangamon County',
      state: 'Illinois',
      country: 'United States',
    },
  },
  {
    // No city in addressdetails — town must be used as the fallback.
    display_name: 'Greenville, Bond County, Illinois, United States',
    lat: '38.8894808',
    lon: '-89.4028608',
    address: { town: 'Greenville', county: 'Bond County', state: 'Illinois' },
  },
];

function mockFetch(calls, body = NOMINATIM_FIXTURE) {
  return async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => body };
  };
}

describe('searchAddress', () => {
  it('calls Nominatim with the configured User-Agent and Accept-Language, and normalizes results', async () => {
    const calls = [];
    const { searchAddress } = createGeocodeService({
      fetchFn: mockFetch(calls),
      userAgent: 'VanExplorer/2.0 (self-hosted road-trip app)',
    });

    const results = await searchAddress('Springfield, IL');

    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].url,
      'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=Springfield%2C%20IL',
    );
    assert.equal(calls[0].options.headers['User-Agent'], 'VanExplorer/2.0 (self-hosted road-trip app)');
    assert.equal(calls[0].options.headers['Accept-Language'], 'en');

    assert.deepEqual(results, [
      {
        display_name: 'Springfield, Sangamon County, Illinois, United States',
        lat: 39.7817213,
        lng: -89.6501481,
        city: 'Springfield',
        county: 'Sangamon County',
        state: 'Illinois',
      },
      {
        display_name: 'Greenville, Bond County, Illinois, United States',
        lat: 38.8894808,
        lng: -89.4028608,
        city: 'Greenville',
        county: 'Bond County',
        state: 'Illinois',
      },
    ]);
  });

  it('serves a cache hit (case/whitespace-insensitive) without a second fetchFn call', async () => {
    const calls = [];
    const { searchAddress } = createGeocodeService({ fetchFn: mockFetch(calls) });

    const first = await searchAddress('Springfield');
    const second = await searchAddress('  springfield  ');

    assert.equal(calls.length, 1, 'second search must be served from the in-memory cache');
    assert.deepEqual(second, first);
  });

  it('throws ApiError 400 (field q) for empty, non-string, or over-long queries, without fetching', async () => {
    let called = false;
    const { searchAddress } = createGeocodeService({
      fetchFn: async () => {
        called = true;
        return { ok: true, json: async () => [] };
      },
    });

    for (const bad of ['', '   ', 42, null, undefined, 'x'.repeat(201)]) {
      await assert.rejects(searchAddress(bad), (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.error, 'invalid');
        assert.equal(err.field, 'q');
        return true;
      });
    }
    assert.equal(called, false);
  });

  it('maps upstream failures (network error, non-2xx, non-array body) to ApiError 503', async () => {
    const failingFetchFns = [
      async () => { throw new Error('ECONNREFUSED'); },
      async () => ({ ok: false, status: 429, json: async () => ({}) }),
      async () => ({ ok: true, json: async () => ({ error: 'nope' }) }),
    ];
    for (const fetchFn of failingFetchFns) {
      const { searchAddress } = createGeocodeService({ fetchFn });
      await assert.rejects(searchAddress('Springfield'), (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 503);
        return true;
      });
    }
  });

  it('spaces consecutive upstream calls at least 1100 ms apart', async () => {
    const starts = [];
    const fetchFn = async () => {
      starts.push(Date.now());
      return { ok: true, json: async () => [] };
    };
    const { searchAddress } = createGeocodeService({ fetchFn });

    await searchAddress('Springfield');
    await searchAddress('Greenville');

    assert.equal(starts.length, 2);
    assert.ok(starts[1] - starts[0] >= 1100, `gap was ${starts[1] - starts[0]}ms`);
  });
});
