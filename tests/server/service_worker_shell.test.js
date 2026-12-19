// Verifies the production service worker precache list (APP_SHELL) covers
// every statically imported module and points at files that exist.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const serviceWorkerPath = path.join(projectRoot, 'service-worker.js');

function extractAppShellPaths() {
  const content = fs.readFileSync(serviceWorkerPath, 'utf8');
  const startMarker = 'const APP_SHELL = [';
  const start = content.indexOf(startMarker);
  assert.notEqual(start, -1, 'service-worker.js should define const APP_SHELL = [');
  const bodyStart = start + startMarker.length;
  const end = content.indexOf('];', bodyStart);
  assert.notEqual(end, -1, 'APP_SHELL array should be closed with ];');
  const body = content.slice(bodyStart, end);
  return [...body.matchAll(/'(\.\/[^']*)'/g)].map((match) => match[1]);
}

describe('service worker APP_SHELL precache list', () => {
  const appShell = extractAppShellPaths();

  test('includes the statically imported modules', () => {
    for (const required of [
      './shared/geo_utils.js',
      './src/parent/theme_editor.js',
      './src/services/theme_client.js',
    ]) {
      assert.ok(
        appShell.includes(required),
        `APP_SHELL should include '${required}'`,
      );
    }
  });

  test('every entry exists under the project root', () => {
    assert.ok(appShell.length > 0, 'APP_SHELL should not be empty');
    for (const entry of appShell) {
      const relativePath = entry === './' ? 'index.html' : entry;
      const absolutePath = path.join(projectRoot, relativePath);
      assert.ok(
        fs.existsSync(absolutePath),
        `APP_SHELL entry '${entry}' should exist at ${absolutePath}`,
      );
    }
  });

  test('page navigations are network-first with a cached-shell fallback', () => {
    const content = fs.readFileSync(serviceWorkerPath, 'utf8');
    assert.match(content, /request\.mode === 'navigate'/);
    assert.match(content, /networkFirstShell\(request\)/);
    assert.match(content, /async function networkFirstShell/);
  });

  test('app shell assets (/src/, /shared/, /styles/) are network-first with a cache fallback', () => {
    const content = fs.readFileSync(serviceWorkerPath, 'utf8');
    assert.match(content, /async function networkFirstAsset/);
    assert.match(content, /function isNetworkFirstAssetRequest/);
    assert.match(content, /isNetworkFirstAssetRequest\(url\)/);
    assert.match(content, /event\.respondWith\(networkFirstAsset\(request\)\)/);

    // The app shell asset paths must not be classified as cache-first.
    const cacheFirstFn = content.slice(
      content.indexOf('function isCacheFirstRequest'),
      content.indexOf('async function cacheFirst'),
    );
    assert.doesNotMatch(cacheFirstFn, /\/src\//);
    assert.doesNotMatch(cacheFirstFn, /\/shared\//);
    assert.doesNotMatch(cacheFirstFn, /\/styles\//);
  });
});
