#!/usr/bin/env bash
# Regression harness for issue #44 — config-only, no stack, no real .env.
# Both compose files are rendered with docker compose config from a throwaway
# directory with synthetic envs, then the EFFECTIVE MinIO health probes are
# checked. This catches a tool-existence check that reports healthy forever and
# a probe that uses a tool absent from the MinIO image.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-minio-hc.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
cp "$ROOT/docker-compose.yml" "$ROOT/docker-compose.dev.yml" "$TMP/"

# Synthetic production-shaped env — the real root .env is never read.
# ZARINPAL_SANDBOX is required by docker-compose.yml (#4), like the CI images
# job supplies it, so the render is not blocked by a missing interpolation.
cat > "$TMP/prod.env" <<'ENV'
JWT_ACCESS_SECRET=synth-jwt
JWT_REFRESH_SECRET=synth-refresh
COOKIE_SECRET=synth-cookie
POSTGRES_USER=synth
POSTGRES_PASSWORD=synth
POSTGRES_DB=synth
ZARINPAL_SANDBOX=false
ENV
: > "$TMP/dev.env"

fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

# Extract a single service block from a rendered compose config.
service_block() { # <rendered> <service>
  awk -v svc="$2" '
    $0 == "  " svc ":" { inside = 1; print; next }
    inside && /^  [A-Za-z]/ { exit }
    inside { print }
  ' "$1"
}

echo '== Issue #44: MinIO health probes must test the server, not the tool =='

for profile in prod dev; do
  if [ "$profile" = prod ]; then
    file=docker-compose.yml; cf="$TMP/prod.env"
  else
    file=docker-compose.dev.yml; cf="$TMP/dev.env"
  fi
  rendered="$TMP/$profile.rendered"
  if (cd "$TMP" && docker compose --env-file "$cf" -f "$file" --profile storage config) > "$rendered" 2>&1; then
    ok "$profile compose config renders with --profile storage"
  else
    bad "$profile compose config failed"
    cat "$rendered"
    continue
  fi

  block="$TMP/$profile.minio"
  service_block "$rendered" minio > "$block"
  # YAML folding can wrap a long test across lines; flatten for substring checks.
  tr '\n' ' ' < "$block" > "$block.flat"
  if [ -s "$block" ]; then
    ok "$profile has a minio service block"
  else
    bad "$profile minio service block missing"
    continue
  fi

  grep -Fq 'curl -f http://127.0.0.1:9000/minio/health/live' "$block.flat" \
    && ok "$profile probes the real live endpoint on port 9000" \
    || bad "$profile is missing the curl live-endpoint probe"

  grep -Fq '|| exit 1' "$block.flat" \
    && ok "probe fails closed when curl fails ($profile)" \
    || bad "$profile probe has no failure branch"

  grep -Fq 'mc --version' "$block.flat" \
    && bad "$profile still uses the always-true mc --version branch" \
    || ok "$profile has no always-true tool check"

  grep -Fq 'wget' "$block.flat" \
    && bad "$profile still uses wget (absent from the MinIO image)" \
    || ok "$profile does not depend on wget"

  sp="$(awk '/start_period:/ { gsub(/[^0-9]/, "", $2); print $2; exit }' "$block")"
  if [ -n "$sp" ] && [ "$sp" -ge 20 ]; then
    ok "$profile start_period is ${sp}s (>= 20s)"
  else
    bad "$profile start_period missing or too short: '${sp:-none}'"
  fi

  init_block="$TMP/$profile.minio-init"
  service_block "$rendered" minio-init > "$init_block"
  if [ -s "$init_block" ]; then
    ok "$profile still declares minio-init"
    grep -Fq 'condition: service_healthy' "$init_block" \
      && ok "$profile minio-init still waits for minio healthy" \
      || bad "$profile minio-init is no longer gated on health"
  else
    bad "$profile minio-init missing"
  fi
done

# Issue #42 regression: the deploy/rollback health poll must keep excluding
# one-shot services such as minio-init from the healthy-state requirement.
for script in deploy.sh rollback.sh; do
  grep -Fq 'no-healthcheck' "$ROOT/scripts/$script" \
    && ok "$script still distinguishes one-shot services in health polling" \
    || bad "$script lost its one-shot health-poll handling"
done

if [ "$fail" -ne 0 ]; then
  echo 'RESULT: FAIL'
  exit 1
fi
echo 'RESULT: PASS'
