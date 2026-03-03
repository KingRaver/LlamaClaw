#!/bin/sh
set -e
# Fix /data volume permissions so the node user can write to it.
# Railway and other PaaS platforms mount volumes as root by default.
mkdir -p /data
if ! chown node:node /data 2>/dev/null; then
  echo "docker-entrypoint: warning: unable to chown /data; continuing with existing ownership" >&2
fi
# Emit an early startup line so platform logs always show runtime boot.
echo "docker-entrypoint: starting gateway on PORT=${PORT:-18789}" >&2
# Drop to node user and execute the container command.
if command -v runuser >/dev/null 2>&1; then
  exec runuser -u node -- "$@"
fi
echo "docker-entrypoint: warning: runuser not found; running as current user" >&2
exec "$@"
