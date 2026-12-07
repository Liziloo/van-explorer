/**
 * create_user.js — CLI for creating a user in the Van Explorer database.
 *
 * Usage
 * -----
 *   node server/scripts/create_user.js --username parent --password 's3cret' \
 *       --role parent --display-name "Parent"
 *
 * Or via env vars (useful in CI / Docker entrypoints):
 *
 *   INIT_PARENT_USERNAME=parent \
 *   INIT_PARENT_PASSWORD='s3cret' \
 *   npm run create-user
 *
 * The script NEVER stores or logs the plaintext password.  If the username
 * already exists it exits with code 1 and a clear message.
 *
 * Exit codes:
 *   0 — user created
 *   1 — duplicate username
 *   2 — missing required argument / invalid role
 */

import { openDb } from '../db/connection.js';
import { migrate } from '../db/migrate.js';
import { createUser } from '../services/auth_service.js';
import { findUserByUsername } from '../repositories/user_repository.js';

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2).replace(/-/g, '_');
      args[key] = argv[++i];
    }
  }
  return args;
}

function fail(message, code) {
  console.error(`[create-user] ${message}`);
  process.exit(code);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const args = parseArgs(process.argv.slice(2));

  const username = args.username ?? process.env.INIT_PARENT_USERNAME;
  const password = args.password ?? process.env.INIT_PARENT_PASSWORD;
  const role = args.role ?? 'parent';
  const displayName =
    args.display_name ?? args.display ?? process.env.INIT_PARENT_DISPLAY_NAME ?? username;

  if (!username) {
    fail('missing required --username (or set INIT_PARENT_USERNAME)', 2);
  }
  if (!password) {
    fail('missing required --password (or set INIT_PARENT_PASSWORD)', 2);
  }
  if (!['parent', 'child'].includes(role)) {
    fail(`invalid --role "${role}"; must be "parent" or "child"`, 2);
  }

  const db = openDb();
  try {
    migrate(db);

    const existing = findUserByUsername(db, username);
    if (existing) {
      fail(`user "${username}" already exists (id=${existing.id})`, 1);
    }

    const user = createUser(db, {
      username,
      displayName,
      role,
      email: args.email ?? null,
      password,
      externalId: args.external_id ?? null,
    });

    console.log(
      `[create-user] created ${user.role} user "${user.username}" (id=${user.id})`
    );
  } finally {
    db.close();
  }
}

main();
