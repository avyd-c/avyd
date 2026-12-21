#!/usr/bin/env bash
# Regression harness for issues #6 and #505 — pure config parsing, never a
# live stack. Asserts the public order-track route cannot write its `token=`
# query into Nginx ACCESS logs (#6) or ERROR logs (#505), while every other
# location keeps its existing logging and proxy behaviour.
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

# Extract a `location [modifier] <prefix> { ... }` block. No nested braces in
# this config. A modifier (`=`, `^~`, `~`, `~*`) is not part of the prefix.
location_block() {
  awk -v want="$1" '
    /^[[:space:]]*location[[:space:]]/ {
      name = $2
      if (name == "=" || name == "~" || name == "~*" || name == "^~") name = $3
      sub(/\{$/, "", name)
      capture = (name == want)
      next
    }
    capture {
      print
      if ($0 ~ /^[[:space:]]*\}/) exit
    }
  ' "$CONF"
}

# Every location prefix in declaration order (modifier stripped).
location_names() {
  awk '/^[[:space:]]*location[[:space:]]/ {
    name = $2
    if (name == "=" || name == "~" || name == "~*" || name == "^~") name = $3
    sub(/\{$/, "", name)
    print name
  }' "$CONF"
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

# Severity rank of an error_log level, in Nginx's own order. An upstream
# failure (connect refused, timeout) is an `error`-level message, so any
# level ranked above `error` suppresses it.
level_rank() {
  case "$1" in
    debug)  echo 0 ;;
    info)   echo 1 ;;
    notice) echo 2 ;;
    warn)   echo 3 ;;
    error)  echo 4 ;;
    crit)   echo 5 ;;
    alert)  echo 6 ;;
    emerg)  echo 7 ;;
    *)      echo -1 ;;
  esac
}

# Effective ERROR-log exposure for a URI: SAFE when every error_log that the
# longest matching location configures sits above `error` (so an upstream
# failure line, which embeds $request, is never written); DEFAULT when the
# location sets none and inherits the image's `error_log ... notice;` (error
# lines ARE written); UNSAFE when any configured error_log accepts `error`.
effective_error_for() {
  local path="$1" best="" name block line dest level rank found=0 safe=1
  while IFS= read -r name; do
    case "$path" in
      "$name"*) if [ "${#name}" -gt "${#best}" ]; then best="$name"; fi ;;
    esac
  done < <(location_names)

  block="$(location_block "$best")"
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    found=1
    dest="$(awk '{print $2}' <<<"$line" | tr -d ';')"
    level="$(awk '{print $3}' <<<"$line" | tr -d ';')"
    [ -n "$level" ] || level=error   # Nginx defaults the level to `error`
    rank="$(level_rank "$level")"
    # `off` is not a real error_log value (it opens a file literally named
    # off), so only a level above `error` makes the destination safe.
    if [ "$rank" -le "$(level_rank error)" ] || [ "$dest" = off ]; then safe=0; fi
  done < <(grep -E '^[[:space:]]*error_log[[:space:]]' <<<"$block")

  if [ "$found" -eq 0 ]; then echo DEFAULT
  elif [ "$safe" -eq 1 ]; then echo SAFE
  else echo UNSAFE
  fi
}

echo '== Issues #6/#505: Nginx public track token must not reach logs =='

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

# 2b. Issue #505: the token also rides in $request on ERROR-level upstream
#     failures, so the effective error level for the track prefix must be
#     above `error` (the official image otherwise logs at notice to stderr).
got="$(effective_error_for "$TRACK_PREFIX""00000000-0000-0000-0000-000000000000?token=SECRET")"
[ "$got" = SAFE ] && ok 'track route error log suppresses token-bearing upstream failures' \
  || bad "track route still records error-level upstream failures (effective: $got)"

# 2c. The override is explicit and its level really outranks `error`; this is
#     the documented tradeoff (error diagnostics muted for this route).
errline="$(grep -E '^[[:space:]]*error_log[[:space:]]' <<<"$track" | head -n1)"
errlevel="$(awk '{print $3}' <<<"$errline" | tr -d ';')"
[ -n "$errline" ] && [ "$(level_rank "${errlevel:-error}")" -gt "$(level_rank error)" ] \
  && ok "track route error_log level is above error (${errlevel:-unset})" \
  || bad "track route has no error_log above error (got: ${errline:-none})"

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

# 4b. Issue #505: every other route keeps the image default error logging -
#     no location may carry an error_log override, and neither server
#     template may add a global one (that would be a separate change).
extra=""
while IFS= read -r name; do
  [ "$name" = "$TRACK_PREFIX" ] && continue
  if grep -qE '^[[:space:]]*error_log[[:space:]]' <<<"$(location_block "$name")"; then
    extra="$extra $name"
  fi
done < <(location_names)
[ -z "$extra" ] && ok 'no error_log override outside the track route' \
  || bad "error_log override outside the track route:$extra"

for tmpl in "$ROOT/nginx/nginx.conf" "$ROOT/nginx/nginx-tls.conf"; do
  if grep -qE '^[[:space:]]*error_log[[:space:]]' "$tmpl"; then
    bad "global error_log override added to $(basename "$tmpl")"
  else
    ok "no global error_log override in $(basename "$tmpl")"
  fi
done

# 4c. The snippet is included INSIDE `server {}`, so a server-context
#     error_log written directly in it is invisible to the per-location loop
#     above. The track route's override must be the only one in the file.
err_total="$(grep -cE '^[[:space:]]*error_log[[:space:]]' "$CONF")"
[ "$err_total" -eq 1 ] && ok 'exactly one error_log line in the snippet (the track route)' \
  || bad "expected exactly 1 error_log in the snippet, found $err_total"

# 5. No wire change: the token still arrives as a query parameter.
grep -Fq "@Query('token')" "$CTRL" && ok 'token remains a query parameter (no wire change)' \
  || bad 'token query contract changed'

if [ "$fail" -ne 0 ]; then
  echo 'RESULT: FAIL'
  exit 1
fi
echo 'RESULT: PASS'
