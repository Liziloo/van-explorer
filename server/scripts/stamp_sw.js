/**
 * stamp_sw.js — stamp a production CACHE_NAME into service-worker.js.
 *
 * Replaces the CACHE_NAME declaration with
 *   van-explorer-v<package.json version>-<timestamp>-<hash>
 * where <hash> is the first 8 hex chars of the SHA-256 of the service
 * worker source with the CACHE_NAME value normalised to a placeholder
 * (so re-running the build on unchanged sources changes only the
 * timestamp, and any source change changes the hash). The timestamp
 * guarantees a fresh cache name per build, which is what makes the
 * activate handler delete the previous cache and pick up new assets.
 *
 * Usage: npm run build   (node server/scripts/stamp_sw.js)
 * Paths are resolved relative to this script, not the cwd, so the
 * build works from any directory. Exits 1 if the CACHE_NAME
 * declaration is missing (fail loudly rather than ship unstamped).
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..', '..');
const pkgPath = path.join(projectRoot, 'package.json');
const swPath = path.join(projectRoot, 'service-worker.js');

const CACHE_NAME_RE = /^const CACHE_NAME = '[^']*';$/m;

function main() {
  const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'));
  if (!version) {
    console.error('[stamp-sw] package.json has no "version"');
    process.exit(1);
  }

  const source = readFileSync(swPath, 'utf8');
  if (!CACHE_NAME_RE.test(source)) {
    console.error(
      "[stamp-sw] no `const CACHE_NAME = '...';` declaration found in service-worker.js — refusing to write",
    );
    process.exit(1);
  }

  // Hash the source with the current CACHE_NAME value neutralised, so the
  // hash itself does not change merely because we stamped a previous build.
  const normalised = source.replace(CACHE_NAME_RE, "const CACHE_NAME = '__STAMPED__';");
  const hash = createHash('sha256').update(normalised).digest('hex').slice(0, 8);
  const timestamp = Date.now();

  const cacheName = `van-explorer-v${version}-${timestamp}-${hash}`;
  const stamped = source.replace(CACHE_NAME_RE, `const CACHE_NAME = '${cacheName}';`);
  writeFileSync(swPath, stamped);

  console.log(`[stamp-sw] CACHE_NAME = '${cacheName}' (version=${version}, hash=${hash})`);
}

main();
