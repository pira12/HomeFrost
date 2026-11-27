#!/bin/sh
# Starts as root only long enough to give the unprivileged "node" user access to
# the Docker socket (whatever its group id is on this host), then drops privileges.
set -e

if [ "$(id -u)" = "0" ]; then
  SOCK="${DOCKER_SOCKET:-/var/run/docker.sock}"
  if [ -S "$SOCK" ]; then
    GID="$(stat -c %g "$SOCK")"
    if [ "$GID" = "0" ]; then
      echo "[glassboard] Docker socket is owned by root:root; running with root group to read it."
      addgroup node root 2>/dev/null || true
    else
      GROUP="$(getent group "$GID" | cut -d: -f1)"
      if [ -z "$GROUP" ]; then GROUP=dockersock; addgroup -g "$GID" "$GROUP"; fi
      addgroup node "$GROUP" 2>/dev/null || true
    fi
  fi
  chown -R node:node "${DATA_DIR:-/data}"
  exec su-exec node "$@"
fi

exec "$@"
