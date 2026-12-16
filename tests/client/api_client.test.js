import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiUpload, apiPost } from '../../src/services/api_client.js';

function fakeResponse() {
  return {
    ok: true,
    status: 201,
    headers: { get: () => 'application/json' },
    text: async () => '{"image_id":1}',
  };
}

test('apiUpload sends FormData without a Content-Type header', async () => {
  const originalFetch = globalThis.fetch;
  let capturedPath;
  let capturedOptions;
  globalThis.fetch = async (path, options) => {
    capturedPath = path;
    capturedOptions = options;
    return fakeResponse();
  };
  try {
    const formData = new FormData();
    await apiUpload('/api/images', formData);

    assert.equal(capturedPath, '/api/images');
    assert.ok(capturedOptions, 'fetch options captured');
    assert.ok(!('Content-Type' in capturedOptions.headers), 'no Content-Type header');
    assert.equal(capturedOptions.body, formData);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('apiPost sets Content-Type application/json', async () => {
  const originalFetch = globalThis.fetch;
  let capturedOptions;
  globalThis.fetch = async (path, options) => {
    capturedOptions = options;
    return fakeResponse();
  };
  try {
    await apiPost('/api/images', { ext_url: 'https://example.com/a.jpg' });

    assert.ok(capturedOptions, 'fetch options captured');
    assert.equal(capturedOptions.headers['Content-Type'], 'application/json');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
