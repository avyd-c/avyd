#!/usr/bin/env bash
# Regression harness for issue #338 — pure config parsing, never a live stack.
# Asserts the baseline security headers survive the nginx `add_header`
# inheritance rule: every server block that can serve a response declares the
# trio, HSTS exists exactly once and only on the TLS 443 server, and the
# uploads location repeats the trio while no longer caching errors for a year.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
HTTP_CONF="$ROOT/nginx/nginx.conf"
TLS_CONF="$ROOT/nginx/nginx-tls.conf"
SNIPPET="$ROOT/nginx/snippets/proxy-locations.conf"
fail=0

ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

# Nth `server { ... }` block of a file (top-level blocks, no nesting in this config).
server_block() {
  awk -v want="$2" '
    /^server[[:space:]]*\{/ { n++ }
    n == want
  ' "$1"
}

# `location <name> { ... }` block of the snippet.
location_block() {
  awk -v want="$1" '
    /^[[:space:]]*location[[:space:]]/ {
      name = $2; sub(/\{$/, "", name)
      capture = (name == want)
      next
    }
    capture {
      print
      if ($0 ~ /^[[:space:]]*\}/) exit
    }
  ' "$SNIPPET"
}

has_header()  { grep -qE "add_header[[:space:]]+$2[[:space:]]" <<<"$1"; }

TRIO=(X-Content-Type-Options Referrer-Policy X-Frame-Options)

check_server() { # file, block index, label, hsts? (yes/no)
  local block label
  block="$(server_block "$1" "$2")"
  label="$3"
  if grep -qE 'server_tokens[[:space:]]+off;' <<<"$block"; then
    ok "$label hides the nginx version"
  else
    bad "$label hides the nginx version"
  fi
  local h
  for h in "${TRIO[@]}"; do
    if has_header "$block" "$h"; then
      ok "$label declares $h"
    else
      bad "$label declares $h"
    fi
  done
  if [[ "$4" == yes ]]; then
    if has_header "$block" Strict-Transport-Security; then
      ok "$label keeps HSTS in the same add_header block"
    else
      bad "$label keeps HSTS in the same add_header block"
    fi
  else
    if has_header "$block" Strict-Transport-Security; then
      bad "$label must not send HSTS over plain HTTP"
    else
      ok "$label does not send HSTS over plain HTTP"
    fi
  fi
}

check_server "$HTTP_CONF" 1 "HTTP server" no
check_server "$TLS_CONF"  1 "TLS template port 80" no
check_server "$TLS_CONF"  2 "TLS template port 443" yes

# HSTS is declared exactly once in the whole edge config.
hsts_count="$(grep -rc 'add_header Strict-Transport-Security' "$ROOT/nginx" --include='*.conf' | awk -F: '{ s += $2 } END { print s + 0 }')"
if [[ "$hsts_count" == 1 ]]; then
  ok "HSTS is declared exactly once (TLS 443 only)"
else
  bad "HSTS is declared exactly once (found $hsts_count)"
fi

UPLOADS="$(location_block /api/uploads/)"
for h in "${TRIO[@]}"; do
  if has_header "$UPLOADS" "$h"; then
    ok "uploads location repeats $h (own add_header cancels inheritance)"
  else
    bad "uploads location repeats $h (own add_header cancels inheritance)"
  fi
done
CACHE_LINE="$(grep -E 'add_header[[:space:]]+Cache-Control' <<<"$UPLOADS")"
if [[ -n "$CACHE_LINE" && "$CACHE_LINE" != *always* ]]; then
  ok "uploads Cache-Control has no 'always' (errors are not cached)"
else
  bad "uploads Cache-Control must not use 'always'"
fi

if [[ "$fail" == 0 ]]; then
  printf 'RESULT: PASS\n'
else
  printf 'RESULT: FAIL\n'
fi
exit "$fail"
