/**
 * stamp_sw.js — stamp a production CACHE_NAME into service-worker.js.
 *
 * Replaces the CACHE_NAME declaration with
 *   van-explorer-v<package.json version>-<hash>
 * where <hash> is the first 8 hex chars of the SHA-256 of the service
 * worker source (with the CACHE_NAME value normalised to a placeholder)
 * plus the contents of every file listed in APP_SHELL. The result is
 * deterministic: rebuilding unchanged sources leaves service-worker.js
 * byte-identical, while changing the worker or any shell file yields a
 * fresh cache name, which is what makes the activate handler delete the
 * previous cache and pick up new assets.
 *
 * The checked-in service-worker.js carries only the placeholder
 * 'van-explorer-dev'; production builds (`npm run build`, run by the
 * Dockerfile) write the real cache name into the image.
 *
 * Usage: npm run build   (node server/scripts/stamp_sw.js)
 * Paths are resolved relative to this script, not the cwd, so the
 * build works from any directory. Exits 1 if the CACHE_NAME or
 * APP_SHELL declaration is missing or an APP_SHELL file does not exist
 * (fail loudly rather than ship an unstamped or incomplete shell).
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..', '..');

const CACHE_NAME_RE = /^const CACHE_NAME = '[^']*';$/m;
const APP_SHELL_START = 'const APP_SHELL = [';
const APP_SHELL_ENTRY_RE = /'(\.\/[^']*)'/g;

/**
 * Extract the './...' entries from the APP_SHELL array literal, or null
 * if the declaration is missing.
 */
function extractAppShellPaths(source) {
  const start = source.indexOf(APP_SHELL_START);
  if (start === -1) return null;
  const bodyStart = start + APP_SHELL_START.length;
  const end = source.indexOf('];', bodyStart);
  if (end === -1) return null;
  const body = source.slice(bodyStart, end);
  return [...body.matchAll(APP_SHELL_ENTRY_RE)].map((match) => match[1]);
}

/**
 * Compute the deterministic cache name for the project rooted at `root`.
 * Throws on missing declarations, a missing package version, or a missing
 * APP_SHELL file.
 */
export function computeCacheName(root = projectRoot) {
  const pkgPath = path.join(root, 'package.json');
  const swPath = path.join(root, 'service-worker.js');

  const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'));
  if (!version) {
    throw new Error('package.json has no "version"');
  }

  const source = readFileSync(swPath, 'utf8');
  if (!CACHE_NAME_RE.test(source)) {
    throw new Error(
      "no `const CACHE_NAME = '...';` declaration found in service-worker.js",
    );
  }

  const appShell = extractAppShellPaths(source);
  if (!appShell) {
    throw new Error('no `const APP_SHELL = [...];` list found in service-worker.js');
  }

  // Start from the worker source with CACHE_NAME neutralised, so the hash
  // does not change merely because a previous build already stamped a value.
  const hash = createHash('sha256');
  hash.update(source.replace(CACHE_NAME_RE, "const CACHE_NAME = '__STAMPED__';"));

  // Include the contents (and paths) of every precached file so any shell
  // change rotates the cache even when the worker source itself is untouched.
  // './' and './index.html' are the same document; hash it once.
  const seen = new Set();
  for (const entry of appShell) {
    const relativePath = entry === './' ? 'index.html' : entry.replace(/^\.\//, '');
    if (seen.has(relativePath)) continue;
    seen.add(relativePath);

    const filePath = path.join(root, relativePath);
    let contents;
    try {
      contents = readFileSync(filePath);
    } catch {
      throw new Error(`APP_SHELL entry '${entry}' not found at ${filePath}`);
    }
    hash.update(`\0${relativePath}\0`);
    hash.update(contents);
  }

  return `van-explorer-v${version}-${hash.digest('hex').slice(0, 8)}`;
}

/**
 * Stamp the computed CACHE_NAME into `<root>/service-worker.js` and return it.
 */
export function stampServiceWorker(root = projectRoot) {
  const swPath = path.join(root, 'service-worker.js');
  const source = readFileSync(swPath, 'utf8');
  const cacheName = computeCacheName(root);
  const stamped = source.replace(CACHE_NAME_RE, `const CACHE_NAME = '${cacheName}';`);
  writeFileSync(swPath, stamped);
  return cacheName;
}

function main() {
  try {
    const cacheName = stampServiceWorker();
    console.log(`[stamp-sw] CACHE_NAME = '${cacheName}'`);
  } catch (err) {
    console.error(`[stamp-sw] ${err.message} — refusing to write`);
    process.exit(1);
  }
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
