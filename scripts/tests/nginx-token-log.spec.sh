#!/usr/bin/env bash
# Regression harness for issue #6 — pure config parsing, never a live stack.
# Asserts the public order-track route cannot write its `token=` query into
# Nginx access logs, while every other location keeps its existing logging
# and proxy behaviour.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
# #214: the locations moved to the shared snippet that both the HTTP and TLS
# server templates include; resolver/map stay in nginx.conf. This harness only
# inspects locations and log formats, so it reads the snippet.
CONF="$ROOT/nginx/snippets/proxy-locations.conf"
CTRL="$ROOT/backend/src/order/controllers/order.controller.ts"
TRACK_PREFIX='/api/order/public/track/'
fail=0

ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

# Extract a `location <prefix> { ... }` block. No nested braces in this config.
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
  ' "$CONF"
}

# Every location prefix in declaration order.
location_names() {
  awk '/^[[:space:]]*location[[:space:]]/ { name=$2; sub(/\{$/,"",name); print name }' "$CONF"
}

# Effective access-log safety for a URI: SAFE (not logged, or logged with a
# format that cannot carry a query) vs LOGGED (default combined logs $request).
effective_log_for() {
  local path="$1" best="" name block fmt def
  while IFS= read -r name; do
    case "$path" in
      "$name"*) if [ "${#name}" -gt "${#best}" ]; then best="$name"; fi ;;
    esac
  done < <(location_names)

  block="$(location_block "$best")"
  if grep -qE '^[[:space:]]*access_log[[:space:]]+off;' <<<"$block"; then
    echo SAFE; return
  fi
  fmt="$(awk '$1 == "access_log" && NF >= 3 { print $3 }' <<<"$block")"
  if [ -n "$fmt" ] && [ "$fmt" != off ]; then
    def="$(awk -v f="$fmt" '$1 == "log_format" && $2 == f { print }' "$CONF")"
    if [ -n "$def" ] && ! grep -qE '\$(request|args|query_string)' <<<"$def"; then
      echo SAFE; return
    fi
  fi
  echo LOGGED
}

echo '== Issue #6: Nginx public track token must not reach access logs =='

# 0. Parsing the snippet proves nothing unless the served templates include it.
#    #214 split the config, so assert the include in BOTH server templates.
for tmpl in "$ROOT/nginx/nginx.conf" "$ROOT/nginx/nginx-tls.conf"; do
  grep -Fq 'include /etc/nginx/snippets/proxy-locations.conf;' "$tmpl" \
    && ok "snippet included by $(basename "$tmpl")" \
    || bad "$(basename "$tmpl") does not include the snippet"
done

# 1. The rule: the track route must not log the query-bearing $request.
got="$(effective_log_for "$TRACK_PREFIX""00000000-0000-0000-0000-000000000000?token=SECRET")"
[ "$got" = SAFE ] && ok 'track route access log excludes token query' \
  || bad "track route still logged with query string (effective: $got)"

# 2. A dedicated location owns the route; no broad /api/ access_log override.
track="$(location_block "$TRACK_PREFIX")"
[ -n "$track" ] && ok "dedicated location $TRACK_PREFIX exists" \
  || bad "no dedicated location $TRACK_PREFIX"

# 3. Every proxy directive of /api/ is preserved on the track location.
api="$(location_block '/api/')"
while IFS= read -r line; do
  trimmed="${line#"${line%%[![:space:]]*}"}"
  case "$trimmed" in ''|\#*|'location '*|'}') continue ;; esac
  grep -Fxq -- "$line" <<<"$track" || bad "proxy directive lost on track route: $line"
done <<<"$api"
[ -n "$track" ] && ok 'track route keeps every /api/ proxy directive'

# 4. Every other route keeps its existing logging.
for spec in '/api/menu/public/cafe:LOGGED' '/admin/users:LOGGED' \
            '/dashboard:LOGGED' '/api/uploads/logo.png:SAFE'; do
  path="${spec%%:*}"; expected="${spec##*:}"
  got="$(effective_log_for "$path")"
  [ "$got" = "$expected" ] && ok "logging unchanged for $path ($got)" \
    || bad "logging changed for $path: expected $expected, got $got"
done

# 5. No wire change: the token still arrives as a query parameter.
grep -Fq "@Query('token')" "$CTRL" && ok 'token remains a query parameter (no wire change)' \
  || bad 'token query contract changed'

if [ "$fail" -ne 0 ]; then
  echo 'RESULT: FAIL'
  exit 1
fi
echo 'RESULT: PASS'
