#!/bin/sh
# Starts as root only to make the data folder writable, then drops to PUID:PGID.
set -e

is_uid() {
  case "$1" in
    ''|*[!0-9]*) return 1 ;;
    *) return 0 ;;
  esac
}

if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  if ! is_uid "$PUID" || ! is_uid "$PGID"; then
    echo "PUID and PGID must be positive integers (got PUID=$PUID PGID=$PGID)" >&2
    exit 1
  fi
  if [ "$PUID" = "0" ] || [ "$PGID" = "0" ]; then
    echo "PUID and PGID must not be 0 (root)" >&2
    exit 1
  fi
  chown -R "$PUID:$PGID" /app/data
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups sh "$0" "$@"
fi

# Optional first-run bootstrap: when INIT_PARENT_USERNAME and
# INIT_PARENT_PASSWORD are both set, create that parent account. An existing
# account is fine (the container restarts with the same .env); any other
# failure aborts startup instead of silently running without a login.
if [ -n "$INIT_PARENT_USERNAME" ] && [ -n "$INIT_PARENT_PASSWORD" ]; then
  if out=$(node /app/server/scripts/create_user.js 2>&1); then
    printf '%s\n' "$out"
  else
    case "$out" in
      *"already exists"*) : ;;
      *) printf '%s\n' "$out" >&2; exit 1 ;;
    esac
  fi
fi

exec "$@"
