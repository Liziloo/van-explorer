import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from '../config.js';

export const MEMORY_DB = ':memory:';

/**
 * Resolve a database path for this process.
 *
 * `config.dbPath` is always an absolute path, but if the DB_PATH env var was
 * explicitly set to `:memory:` we keep it verbatim (used by the Jest suite).
 */
function resolveDbPath(dbPath = config.dbPath) {
  if (dbPath === MEMORY_DB) return MEMORY_DB;
  if (process.env.DB_PATH === MEMORY_DB) return MEMORY_DB;
  return dbPath;
}

/**
 * Open a better-sqlite3 connection.
 *
 * Defaults to `config.dbPath` from server/config.js; pass a path (or
 * `:memory:` for tests) to override. File-backed paths get their parent
 * directory created if it does not exist.
 *
 * PRAGMAs applied on open:
 *   - foreign_keys = ON            (always)
 *   - journal_mode = WAL           (file-backed databases only;
 *                                   `:memory:` reports "memory" and stays memory)
 */
export function openDb(dbPath = config.dbPath) {
  const target = resolveDbPath(dbPath);
  if (target !== MEMORY_DB) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const db = new Database(target);
  db.pragma('foreign_keys = ON');
  if (target !== MEMORY_DB) {
    db.pragma('journal_mode = WAL');
  }
  return db;
}

export default openDb;
