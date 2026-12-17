// Verifies the production service-worker cache stamp is deterministic:
// rebuilding unchanged sources leaves service-worker.js byte-identical,
// changing a precached shell file rotates the cache name, and a missing
// shell file fails the build instead of shipping an incomplete shell.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeCacheName,
  stampServiceWorker,
} from '../../server/scripts/stamp_sw.js';

function writeFixture(root) {
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '1.2.3' }),
  );
  fs.writeFileSync(
    path.join(root, 'service-worker.js'),
    [
      "const CACHE_NAME = 'van-explorer-dev';",
      '',
      'const APP_SHELL = [',
      "  './',",
      "  './index.html',",
      "  './src/a.js',",
      '];',
      '',
    ].join('\n'),
  );
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'index.html'), '<title>fixture</title>\n');
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'export const a = 1;\n');
}

describe('stamp_sw', () => {
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-sw-'));
    writeFixture(root);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('computes a versioned, hash-suffixed cache name', () => {
    const cacheName = computeCacheName(root);
    assert.match(cacheName, /^van-explorer-v1\.2\.3-[0-9a-f]{8}$/);
  });

  test('stamping is deterministic: a second build leaves the file unchanged', () => {
    const first = stampServiceWorker(root);
    const afterFirst = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');

    const second = stampServiceWorker(root);
    const afterSecond = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');

    assert.equal(second, first);
    assert.equal(afterSecond, afterFirst);
    assert.ok(afterFirst.includes(`const CACHE_NAME = '${first}';`));
  });

  test('stamping twice does not depend on the previously stamped value', () => {
    const swPath = path.join(root, 'service-worker.js');
    const placeholderName = computeCacheName(root);
    stampServiceWorker(root);
    assert.equal(computeCacheName(root), placeholderName);
  });

  test('changing a precached shell file rotates the cache name', () => {
    const before = computeCacheName(root);
    fs.writeFileSync(path.join(root, 'src', 'a.js'), 'export const a = 2;\n');
    const after = computeCacheName(root);
    assert.notEqual(after, before);
  });

  test('changing index.html rotates the cache name', () => {
    const before = computeCacheName(root);
    fs.writeFileSync(path.join(root, 'index.html'), '<title>changed</title>\n');
    const after = computeCacheName(root);
    assert.notEqual(after, before);
  });

  test('a missing APP_SHELL file fails loudly', () => {
    fs.rmSync(path.join(root, 'src', 'a.js'));
    assert.throws(() => computeCacheName(root), /APP_SHELL entry '\.\/src\/a\.js' not found/);
  });
});
