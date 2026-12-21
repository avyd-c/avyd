#!/usr/bin/env bash
# Regression harness for issue #345 — a fully quoted .env value is present.
#
# Docker Compose accepts JWT_ACCESS_SECRET="secret", and preflight's env_value
# already strips the quotes, but has_value used to reject every value whose
# first character was a quote, so a valid production .env was reported MISSING.
# One shared unquote helper now backs both functions: quoted values count,
# while empty and quote-only values stay missing.
#
# Config-only: every env file is synthetic in a temp dir, and the real root
# .env is never read, printed or modified.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-preflight-quoted.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

# Run preflight through a symlink in a throwaway root. It derives ROOT from its
# own path, so the TLS certificate check reads $TMP/root/nginx/tls (always
# empty) instead of the real checkout, which may hold gitignored certs on a
# server. Every case then stays deterministic.
FAKE_ROOT="$TMP/root"
mkdir -p "$FAKE_ROOT/scripts"
ln -s "$ROOT/scripts/preflight.sh" "$FAKE_ROOT/scripts/preflight.sh"

SENTINEL='quoted-sentinel-345'

fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

make_env() { # <path> <JWT_ACCESS_SECRET line> [extra .env lines...]
  local file="$1" jwt="$2"
  shift 2
  {
    printf '%s\n' "$jwt"
    printf 'JWT_REFRESH_SECRET=refresh-sentinel-345\n'
    printf 'COOKIE_SECRET=cookie-sentinel-345\n'
    printf 'POSTGRES_USER=u\nPOSTGRES_PASSWORD=p\nPOSTGRES_DB=d\n'
    printf 'CORS_ORIGIN=https://prod.example\n'
    if [ "$#" -gt 0 ]; then printf '%s\n' "$@"; fi
  } > "$file"
}

run_case() { # <label> <JWT line> <want_rc> <want substring|-> <reject substring|-> [extra .env lines...]
  local label="$1" jwt="$2" want="$3" want_msg="$4" reject_msg="$5"
  shift 5
  local env_file="$TMP/$label.env" out="$TMP/$label.out" rc=0
  make_env "$env_file" "$jwt" "$@"
  # local-dev keeps each case focused: no SMS gate, and Zarinpal only warns.
  # NGINX_CONF_FILE is always set explicitly so an exported value in the
  # caller's shell cannot leak into a case.
  env DEPLOY_PROFILE=local-dev NGINX_CONF_FILE="${RUN_SHELL_NGINX_CONF_FILE:-}" \
    "$FAKE_ROOT/scripts/preflight.sh" "$env_file" >"$out" 2>&1 || rc=$?
  local why=''
  [ "$rc" -eq "$want" ] || why="$why rc=$rc(want $want);"
  if [ "$want_msg" != - ] && ! grep -qF "$want_msg" "$out"; then
    why="$why no[$want_msg];"
  fi
  if [ "$reject_msg" != - ] && grep -qF "$reject_msg" "$out"; then
    why="$why has[$reject_msg];"
  fi
  # Values are never echoed, for either a passing or a failing run.
  grep -qF "$SENTINEL" "$out" && why="$why leaked-value;"
  if [ -z "$why" ]; then
    ok "$label"
  else
    bad "$label:$why"
    sed 's/^/       | /' "$out"
  fi
}

echo '== Issue #345: quoted .env values are present =='

run_case unquoted "JWT_ACCESS_SECRET=$SENTINEL" 0 'ok      JWT_ACCESS_SECRET' -
run_case dquoted "JWT_ACCESS_SECRET=\"$SENTINEL\"" 0 'ok      JWT_ACCESS_SECRET' -
run_case squoted "JWT_ACCESS_SECRET='$SENTINEL'" 0 'ok      JWT_ACCESS_SECRET' -
run_case hash 'JWT_ACCESS_SECRET="abc#def"' 0 'ok      JWT_ACCESS_SECRET' -
run_case spaces 'JWT_ACCESS_SECRET="abc def"' 0 'ok      JWT_ACCESS_SECRET' -
run_case empty 'JWT_ACCESS_SECRET=' 1 'MISSING JWT_ACCESS_SECRET' 'ok      JWT_ACCESS_SECRET'
run_case dquote-only 'JWT_ACCESS_SECRET=""' 1 'MISSING JWT_ACCESS_SECRET' 'ok      JWT_ACCESS_SECRET'
run_case squote-only "JWT_ACCESS_SECRET=''" 1 'MISSING JWT_ACCESS_SECRET' 'ok      JWT_ACCESS_SECRET'
run_case blank-quoted 'JWT_ACCESS_SECRET="   "' 1 'MISSING JWT_ACCESS_SECRET' 'ok      JWT_ACCESS_SECRET'
run_case quoted-placeholder 'JWT_ACCESS_SECRET="replace-me-345"' 1 \
  'MISSING JWT_ACCESS_SECRET' 'ok      JWT_ACCESS_SECRET'

# Issue #492: Docker Compose resolves a repeated key to its LAST assignment,
# so has_value must judge that same effective value. An earlier valid line
# must not mask a placeholder or empty last line, and an earlier placeholder
# must not poison a valid last line. make_env writes the JWT line first, so
# every extra line below is the LAST assignment.
run_case duplicate-first-valid-last-placeholder "JWT_ACCESS_SECRET=$SENTINEL" 1 \
  'MISSING JWT_ACCESS_SECRET' 'ok      JWT_ACCESS_SECRET' \
  'JWT_ACCESS_SECRET=replace-me-492'
run_case duplicate-first-placeholder-last-valid 'JWT_ACCESS_SECRET=replace-me-492' 0 \
  'ok      JWT_ACCESS_SECRET' 'MISSING JWT_ACCESS_SECRET' \
  "JWT_ACCESS_SECRET=$SENTINEL"
run_case duplicate-first-valid-last-empty "JWT_ACCESS_SECRET=$SENTINEL" 1 \
  'MISSING JWT_ACCESS_SECRET' 'ok      JWT_ACCESS_SECRET' \
  'JWT_ACCESS_SECRET='

# Issue #470: Compose strips one pair of surrounding quotes before the value is
# baked into the bundle, so a quoted /api is valid and must exit 0.
run_case dquoted-api-urls "JWT_ACCESS_SECRET=$SENTINEL" 0 'ok      JWT_ACCESS_SECRET' - \
  'NEXT_PUBLIC_API_URL="/api"' 'VITE_API_URL="/api"'
# ... and unquoting must not turn a quoted wrong value into a pass.
run_case dquoted-wrong-api-url "JWT_ACCESS_SECRET=$SENTINEL" 1 \
  'FAIL: NEXT_PUBLIC_API_URL' - 'NEXT_PUBLIC_API_URL="/v1"'

# Issue #508: an exported NGINX_CONF_FILE is the documented deploy interface,
# and deploy.sh/rollback.sh read it before .env. With no .env entry, preflight
# must validate the shell value as TLS (the TLS branch names the cert files)
# instead of falling back to HTTP-only nginx.conf.
RUN_SHELL_NGINX_CONF_FILE=nginx-tls.conf run_case shell-tls-selects-tls \
  "JWT_ACCESS_SECRET=$SENTINEL" 1 \
  'FAIL: NGINX_CONF_FILE=nginx-tls.conf but certificate material is missing.' \
  'NGINX_CONF_FILE=nginx.conf -> HTTP only'

printf '\nharness: fail=%d\n' "$fail"
exit "$fail"
