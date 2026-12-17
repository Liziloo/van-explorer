#!/bin/sh
# Starts as root only to make the data folder writable, then drops to PUID:PGID.
set -e

if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  if [ "$PUID" = "0" ]; then
    echo "PUID must not be 0 (root)" >&2
    exit 1
  fi
  chown -R "$PUID:$PGID" /app/data
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups sh "$0" "$@"
fi

# First run: create the parent account. Does nothing harmful if it already exists.
if [ -n "$INIT_PARENT_USERNAME" ] && [ -n "$INIT_PARENT_PASSWORD" ]; then
  node server/scripts/create_user.js || true
fi

exec "$@"