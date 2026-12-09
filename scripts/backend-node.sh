#!/usr/bin/env bash
#
# Run a backend command inside the pinned Node image.
#
# The host has no Node/npm (the stack runs in Docker), so every local gate on
# this machine needs the same Node 22 the Dockerfile uses. The source tree is
# bind-mounted at /app and node_modules is the host's installed tree, so no
# `npm ci` runs per invocation.
#
#   ./scripts/backend-node.sh npm test
#   ./scripts/backend-node.sh npx jest src/menu --runInBand
#   ./scripts/backend-node.sh npx tsc --noEmit
#
# DATABASE_URL is only needed by prisma migrate/studio; generate and the unit
# tests work with the placeholder below.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)"

if [ "$#" -eq 0 ]; then
  echo "usage: $0 <command> [args...]" >&2
  exit 2
fi

exec docker run --rm \
  --user "$(id -u):$(id -g)" \
  --add-host=host.docker.internal:host-gateway \
  -v "$ROOT/backend:/app" \
  -w /app \
  -e HOME=/tmp \
  -e CI=true \
  -e DATABASE_URL="${DATABASE_URL:-postgresql://localhost:5432/avyd}" \
  node:22-bookworm-slim@sha256:c3de60bf2f9dd0ac6370e6117950ff62d6e339527e7472301c9c78a017978392 "$@"
