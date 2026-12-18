#!/usr/bin/env bash
# Regression harness for issue #45 — pure config parsing, never a live stack.
# The backend PORT must reach the Nginx proxy target in both Compose stacks,
# while the resolver + variable proxy_pass + `set` before `rewrite` stay intact.
#
# #214 split the config: locations live in nginx/snippets/proxy-locations.conf,
# and the server templates (nginx.conf, nginx-tls.conf) set $upstream_backend
# once per server block. The snippet is mounted raw, so ${BACKEND_PORT} must
# stay in a template file that the nginx image renders with envsubst.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
CONF="$ROOT/nginx/nginx.conf"
TLS_CONF="$ROOT/nginx/nginx-tls.conf"
SNIPPET="$ROOT/nginx/snippets/proxy-locations.conf"
PROD="$ROOT/docker-compose.yml"
DEV="$ROOT/docker-compose.dev.yml"
fail=0

ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

echo '== Issue #45: backend PORT must drive the Nginx proxy target =='

# 1. The backend target is templated once per server block — no hardcoded 5000.
hits="$(grep -Fc 'set $upstream_backend http://backend:${BACKEND_PORT};' "$CONF")"
[ "$hits" -eq 1 ] && ok 'backend target templated once at server level in nginx.conf' \
  || bad "expected 1 templated backend target in nginx.conf, found $hits"
grep -Fq 'http://backend:5000' "$CONF" "$SNIPPET" \
  && bad 'hardcoded backend:5000 still in nginx config' \
  || ok 'no hardcoded backend:5000 in nginx config'
# The snippet is mounted raw (no envsubst), so it must not need substitution.
placeholders="$(grep -v '^[[:space:]]*#' "$SNIPPET" | grep -Fc '${' || true)"
[ "$placeholders" -eq 0 ] \
  && ok 'snippet has no envsubst placeholder (safe to mount raw)' \
  || bad "snippet needs envsubst: $placeholders placeholder line(s)"

# 2. Per-request DNS and the `set`-before-`rewrite` ordering survive.
grep -Fxq 'resolver 127.0.0.11 valid=10s ipv6=off;' "$CONF" \
  && ok 'per-request resolver preserved' || bad 'per-request resolver lost'
[ "$(grep -Fc 'proxy_pass $upstream_backend;' "$SNIPPET")" -eq 3 ] \
  && ok 'variable proxy_pass preserved on all backend locations' \
  || bad 'variable proxy_pass missing on a backend location'
# A server-level `set` runs before every location's rewrite phase; it must be
# declared before the include that defines the locations, and must not move
# into the snippet (where envsubst could never render ${BACKEND_PORT}).
set_line="$(grep -nF 'set $upstream_backend http://backend:${BACKEND_PORT};' "$CONF" | cut -d: -f1)"
include_line="$(grep -nF 'include /etc/nginx/snippets/proxy-locations.conf;' "$CONF" | cut -d: -f1)"
if [ -n "$set_line" ] && [ -n "$include_line" ] && [ "$set_line" -lt "$include_line" ]; then
  ok 'server-level set precedes the include (and every location rewrite)'
else
  bad "set/include ordering changed: set=${set_line:-missing} include=${include_line:-missing}"
fi
[ "$(grep -Fc 'set $upstream_backend' "$SNIPPET")" -eq 0 ] \
  && ok 'no location-level backend set in the raw snippet' \
  || bad 'backend set leaked into the raw-mounted snippet'
# The TLS template has two server blocks (HTTP + HTTPS), each with its own set.
tls_sets="$(grep -Fc 'set $upstream_backend http://backend:${BACKEND_PORT};' "$TLS_CONF")"
tls_includes="$(grep -Fc 'include /etc/nginx/snippets/proxy-locations.conf;' "$TLS_CONF")"
[ "$tls_sets" -eq 2 ] && [ "$tls_includes" -eq 2 ] \
  && ok 'TLS template sets the backend target in both server blocks' \
  || bad "TLS template: expected 2 sets + 2 includes, got $tls_sets + $tls_includes"

# 3. Other routes are untouched.
for line in 'set $upstream_admin http://admin:3100;' \
            'set $upstream_frontend http://frontend:3000;' \
            'return 301 /api/;' 'return 301 /admin/;'; do
  grep -Fq -- "$line" "$SNIPPET" && ok "unchanged route: $line" \
    || bad "route changed/missing: $line"
done

# 4. Both Compose stacks feed BACKEND_PORT and render the template at boot.
service_block() {
  awk -v want="$2" '
    /^  [a-z][a-z0-9-]*:/ {
      name = $1; sub(/:$/, "", name); capture = (name == want); next
    }
    capture && /^  [^ ]/ { exit }
    capture { print }
  ' "$1"
}
prod_nginx="$(service_block "$PROD" nginx)"
prod_backend="$(service_block "$PROD" backend)"
dev_nginx="$(service_block "$DEV" nginx)"
dev_backend="$(service_block "$DEV" backend)"
grep -Fq 'BACKEND_PORT: ${PORT:-5000}' <<<"$prod_nginx" \
  && ok 'prod nginx BACKEND_PORT follows PORT' \
  || bad 'prod nginx does not follow PORT'
grep -Fq 'PORT: ${PORT:-5000}' <<<"$prod_backend" \
  && ok 'prod backend PORT follows PORT' \
  || bad 'prod backend PORT changed'
grep -Fq './nginx/${NGINX_CONF_FILE:-nginx.conf}:/etc/nginx/templates/default.conf.template:ro' <<<"$prod_nginx" \
  && ok 'prod selects the nginx template via NGINX_CONF_FILE (default nginx.conf)' \
  || bad 'prod does not mount the selectable nginx template'
grep -Fq './nginx/nginx.conf:/etc/nginx/templates/default.conf.template:ro' <<<"$dev_nginx" \
  && ok 'dev renders nginx template via image entrypoint' \
  || bad 'dev does not mount the nginx template'
grep -Fq './nginx/snippets:/etc/nginx/snippets:ro' <<<"$prod_nginx" \
  && ok 'prod mounts the shared snippet' \
  || bad 'prod does not mount the shared snippet'
grep -Fq './nginx/snippets:/etc/nginx/snippets:ro' <<<"$dev_nginx" \
  && ok 'dev mounts the shared snippet' \
  || bad 'dev does not mount the shared snippet'
grep -Fq './nginx/tls:/etc/nginx/tls:ro' <<<"$prod_nginx" \
  && ok 'prod mounts the TLS directory for the opt-in 443 server' \
  || bad 'prod does not mount the TLS directory'
grep -Eq '^[[:space:]]*- .*NGINX_TLS_PORT' <<<"$prod_nginx" \
  && bad 'default stack publishes the TLS port (defeats the opt-in)' \
  || ok 'default stack does not publish the TLS port'
grep -Fq '${NGINX_TLS_PORT:-8443}:443' "$ROOT/docker-compose.tls.yml" \
  && ok 'TLS overlay publishes ${NGINX_TLS_PORT:-8443}:443' \
  || bad 'TLS overlay is missing the 443 mapping'
dev_port="$(awk '/^[[:space:]]+PORT:/ {print $2}' <<<"$dev_backend")"
dev_bp="$(awk '/^[[:space:]]+BACKEND_PORT:/ {print $2}' <<<"$dev_nginx")"
[ -n "$dev_port" ] && [ "$dev_port" = "$dev_bp" ] \
  && ok "dev nginx BACKEND_PORT matches dev backend PORT ($dev_port)" \
  || bad "dev port mismatch: backend=$dev_port nginx=$dev_bp"

# 5. Render the same way the pinned image does: only BACKEND_PORT is expanded
#    in the template, and the raw-mounted snippet keeps Nginx's variables.
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-nginx-port.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
if ! command -v envsubst >/dev/null; then
  bad 'envsubst unavailable — cannot verify rendered config'
else
  BACKEND_PORT=5000 envsubst '${BACKEND_PORT}' <"$CONF" >"$TMP/default-5000.conf"
  BACKEND_PORT=6000 envsubst '${BACKEND_PORT}' <"$CONF" >"$TMP/default-6000.conf"
  [ "$(grep -Fc 'set $upstream_backend http://backend:5000;' "$TMP/default-5000.conf")" -eq 1 ] \
    && ok 'default PORT=5000 renders backend:5000' \
    || bad 'default render is wrong'
  [ "$(grep -Fc 'set $upstream_backend http://backend:6000;' "$TMP/default-6000.conf")" -eq 1 ] \
    && ok 'custom PORT=6000 renders backend:6000' \
    || bad 'custom-port render is wrong'
  ! grep -Fq '${BACKEND_PORT}' "$TMP/default-6000.conf" \
    && ok 'no unresolved placeholder after render' || bad 'placeholder survived render'

  # Effective config = rendered template with the include expanded, exactly
  # what nginx parses. The snippet is never envsubst'd, so its $variables must
  # still be there after the render + include.
  awk -v snippet="$SNIPPET" '
    /^[[:space:]]*include \/etc\/nginx\/snippets\/proxy-locations.conf;/ {
      while ((getline line < snippet) > 0) print line
      close(snippet)
      next
    }
    { print }
  ' "$TMP/default-6000.conf" >"$TMP/effective-6000.conf"
  [ "$(grep -Fc 'proxy_pass $upstream_backend;' "$TMP/effective-6000.conf")" -eq 3 ] \
    && ok 'Nginx variables survive envsubst (3 backend proxy_pass in effective config)' \
    || bad 'envsubst ate Nginx variables'
  [ "$(grep -Fc 'set $upstream_backend http://backend:6000;' "$TMP/effective-6000.conf")" -eq 1 ] \
    && ok 'effective config has exactly one backend target' \
    || bad 'effective config backend target count changed'
  unresolved="$(grep -v '^[[:space:]]*#' "$TMP/effective-6000.conf" | grep -Fc '${' || true)"
  [ "$unresolved" -eq 0 ] \
    && ok 'no unresolved placeholder in the effective config' \
    || bad "unresolved placeholder in the effective config: $unresolved line(s)"

  # TLS template: the same render/effective-config pass, because a TLS deploy
  # serves this file. It has two server blocks, each with its own set + include.
  BACKEND_PORT=6000 envsubst '${BACKEND_PORT}' <"$TLS_CONF" >"$TMP/tls-6000.conf"
  awk -v snippet="$SNIPPET" '
    /^[[:space:]]*include \/etc\/nginx\/snippets\/proxy-locations.conf;/ {
      while ((getline line < snippet) > 0) print line
      close(snippet)
      next
    }
    { print }
  ' "$TMP/tls-6000.conf" >"$TMP/tls-effective-6000.conf"
  grep -Fq 'http://backend:5000' "$TMP/tls-effective-6000.conf" \
    && bad 'hardcoded backend:5000 in TLS effective config' \
    || ok 'no hardcoded backend:5000 in TLS effective config'
  [ "$(grep -Fc 'proxy_pass $upstream_backend;' "$TMP/tls-effective-6000.conf")" -eq 6 ] \
    && ok 'TLS effective config proxies every backend location on both servers' \
    || bad 'TLS effective config lost a backend proxy_pass'
  [ "$(grep -Fc 'set $upstream_backend http://backend:6000;' "$TMP/tls-effective-6000.conf")" -eq 2 ] \
    && ok 'TLS effective config has one backend target per server' \
    || bad 'TLS effective config backend target count changed'
  awk '
    /^[[:space:]]*set \$upstream_backend / { set_at = NR }
    /^[[:space:]]*include \/etc\/nginx\/snippets\/proxy-locations.conf;/ {
      if (set_at == 0 || set_at > NR) bad_order = 1
      set_at = 0
      found++
    }
    END { exit (bad_order || found != 2) }
  ' "$TMP/tls-6000.conf" \
    && ok 'TLS template: set precedes include in both server blocks' \
    || bad 'TLS template set/include ordering changed'
  unresolved="$(grep -v '^[[:space:]]*#' "$TMP/tls-effective-6000.conf" | grep -Fc '${' || true)"
  [ "$unresolved" -eq 0 ] \
    && ok 'no unresolved placeholder in the TLS effective config' \
    || bad "unresolved placeholder in the TLS effective config: $unresolved line(s)"
fi

if [ "$fail" -ne 0 ]; then
  echo 'RESULT: FAIL'
  exit 1
fi
echo 'RESULT: PASS'
