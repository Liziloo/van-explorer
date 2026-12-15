#!/usr/bin/env bash
# Back up the Van Explorer SQLite database using sqlite3's online backup.
#
# Usage:
#   server/scripts/backup_db.sh
#   DB_PATH=/path/to/app.db OUT_FILE=/path/to/backup.db server/scripts/backup_db.sh
#
# Environment:
#   DB_PATH   SQLite database file (default: ./data/app.db, relative to the
#             project root, mirroring server/config.js)
#   OUT_FILE  Destination backup file (default:
#             ./data/backup-YYYYMMDD-HHMMSS.db, relative to the project root)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

resolve_path() {
  case "$1" in
    /*) printf '%s\n' "$1" ;;
    *) printf '%s\n' "$PROJECT_ROOT/$1" ;;
  esac
}

DB_PATH="$(resolve_path "${DB_PATH:-./data/app.db}")"
OUT_FILE="$(resolve_path "${OUT_FILE:-./data/backup-$(date +%Y%m%d-%H%M%S).db}")"

if ! command -v sqlite3 >/dev/null 2>&1; then
  echo "error: sqlite3 CLI not found in PATH" >&2
  exit 1
fi

if [[ ! -f "$DB_PATH" ]]; then
  echo "error: database not found: $DB_PATH" >&2
  exit 1
fi

mkdir -p "$(dirname "$OUT_FILE")"

sqlite3 "$DB_PATH" ".backup '$OUT_FILE'"

echo "Backup written to $OUT_FILE"
