// tests/client/app_version.test.js — the client APP_VERSION (used to detect a
// stale cached shell against GET /api/config appVersion) must match the
// package version that the server reports.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { APP_VERSION } from '../../src/model/Constants.js';

test('APP_VERSION matches package.json version', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.equal(APP_VERSION, pkg.version);
});
