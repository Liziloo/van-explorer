import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './connection.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.resolve(__dirname, 'migrations');

/** Bookkeeping table: one row per applied migration filename. */
function ensureMigrationsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
}

/**
 * Apply every pending .sql migration in server/db/migrations, in sorted
 * filename order. Each migration runs inside a transaction, together with
 * the bookkeeping row that marks it applied — so a failed migration is
 * rolled back in full (including its row) and will be retried next run.
 *
 * Returns the list of filenames applied by this call (empty if up to date).
 */
export function migrate(db) {
  ensureMigrationsTable(db);

  const applied = new Set(
    db.prepare('SELECT filename FROM _migrations').all().map((r) => r.filename)
  );
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.toLowerCase().endsWith('.sql'))
    .sort();

  const record = db.prepare('INSERT INTO _migrations (filename) VALUES (?)');
  const pending = files.filter((f) => !applied.has(f));

  // Disable FK enforcement while applying migrations: this is the standard
  // SQLite procedure for table rebuilds (e.g. changing CHECK constraints via
  // create-new/copy/drop/rename), which would otherwise fail mid-migration
  // because PRAGMA foreign_keys cannot be toggled inside a transaction.
  // migrate() is not called concurrently, so the temporary OFF is safe.
  const fkWasOn = db.pragma('foreign_keys', { simple: true });
  db.pragma('foreign_keys = OFF');
  try {
    for (const file of pending) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      db.transaction(() => {
        db.exec(sql);
        record.run(file);
      })();
    }
  } finally {
    db.pragma('foreign_keys = ' + (fkWasOn ? 'ON' : 'OFF'));
  }
  return pending;
}

/** True when this file is the entry point (node server/db/migrate.js). */
function isCliMain() {
  const entry = process.argv[1];
  return Boolean(entry) && fileURLToPath(import.meta.url) === path.resolve(entry);
}

if (isCliMain()) {
  const db = openDb();
  try {
    const applied = migrate(db);
    console.log(
      applied.length
        ? `[migrate] applied ${applied.length} migration(s): ${applied.join(', ')}`
        : '[migrate] database already up to date'
    );
  } finally {
    db.close();
  }
}
