#!/usr/bin/env bash
# Regression harness for issue #45 — pure config parsing, never a live stack.
# The backend PORT must reach the Nginx proxy target in both Compose stacks,
# while the resolver + variable proxy_pass + `set` before `rewrite` stay intact.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
CONF="$ROOT/nginx/nginx.conf"
PROD="$ROOT/docker-compose.yml"
DEV="$ROOT/docker-compose.dev.yml"
fail=0

ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

echo '== Issue #45: backend PORT must drive the Nginx proxy target =='

# 1. Every backend proxy target is templated — no hardcoded 5000 remains.
hits="$(grep -Fc 'set $upstream_backend http://backend:${BACKEND_PORT};' "$CONF")"
[ "$hits" -eq 3 ] && ok 'all 3 backend targets use ${BACKEND_PORT}' \
  || bad "expected 3 templated backend targets, found $hits"
grep -Fq 'http://backend:5000' "$CONF" \
  && bad 'hardcoded backend:5000 still in nginx config' \
  || ok 'no hardcoded backend:5000 in nginx config'

# 2. Per-request DNS and the `set`-before-`rewrite` ordering survive.
grep -Fxq 'resolver 127.0.0.11 valid=10s ipv6=off;' "$CONF" \
  && ok 'per-request resolver preserved' || bad 'per-request resolver lost'
[ "$(grep -Fc 'proxy_pass $upstream_backend;' "$CONF")" -eq 3 ] \
  && ok 'variable proxy_pass preserved on all backend locations' \
  || bad 'variable proxy_pass missing on a backend location'
awk '
  /^[[:space:]]*set \$upstream_backend / { set_line[NR] = 1 }
  /^[[:space:]]*rewrite \^\/api\/\(\.\*\)\$ \/\$1 break;/ {
    found++
    ok_order = 0
    for (n in set_line) if (n < NR && n > NR - 4) ok_order = 1
    if (!ok_order) { print "OUT_OF_ORDER line " NR; bad_order = 1 }
  }
  END {
    if (found != 3) { print "WRONG_REWRITE_COUNT " found; bad_order = 1 }
    exit bad_order
  }
' "$CONF" >/dev/null 2>&1 && ok 'set precedes rewrite ... break in every /api/ location' \
  || bad 'set/rewrite ordering changed'

# 3. Other routes are untouched.
for line in 'set $upstream_admin http://admin:3100;' \
            'set $upstream_frontend http://frontend:3000;' \
            'return 301 /api/;' 'return 301 /admin/;'; do
  grep -Fq -- "$line" "$CONF" && ok "unchanged route: $line" \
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
grep -Fq './nginx/nginx.conf:/etc/nginx/templates/default.conf.template:ro' <<<"$prod_nginx" \
  && ok 'prod renders nginx template via image entrypoint' \
  || bad 'prod does not mount the nginx template'
grep -Fq './nginx/nginx.conf:/etc/nginx/templates/default.conf.template:ro' <<<"$dev_nginx" \
  && ok 'dev renders nginx template via image entrypoint' \
  || bad 'dev does not mount the nginx template'
dev_port="$(awk '/^[[:space:]]+PORT:/ {print $2}' <<<"$dev_backend")"
dev_bp="$(awk '/^[[:space:]]+BACKEND_PORT:/ {print $2}' <<<"$dev_nginx")"
[ -n "$dev_port" ] && [ "$dev_port" = "$dev_bp" ] \
  && ok "dev nginx BACKEND_PORT matches dev backend PORT ($dev_port)" \
  || bad "dev port mismatch: backend=$dev_port nginx=$dev_bp"

# 5. Render the same way the pinned image does: only BACKEND_PORT is expanded,
#    so Nginx's own $variables must survive untouched.
TMP="$(mktemp -d /tmp/opencode/avyd-nginx-port.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
if ! command -v envsubst >/dev/null; then
  bad 'envsubst unavailable — cannot verify rendered config'
else
  BACKEND_PORT=5000 envsubst '${BACKEND_PORT}' <"$CONF" >"$TMP/default-5000.conf"
  BACKEND_PORT=6000 envsubst '${BACKEND_PORT}' <"$CONF" >"$TMP/default-6000.conf"
  [ "$(grep -Fc 'set $upstream_backend http://backend:5000;' "$TMP/default-5000.conf")" -eq 3 ] \
    && ok 'default PORT=5000 renders backend:5000' \
    || bad 'default render is wrong'
  [ "$(grep -Fc 'set $upstream_backend http://backend:6000;' "$TMP/default-6000.conf")" -eq 3 ] \
    && ok 'custom PORT=6000 renders backend:6000' \
    || bad 'custom-port render is wrong'
  ! grep -Fq '${BACKEND_PORT}' "$TMP/default-6000.conf" \
    && ok 'no unresolved placeholder after render' || bad 'placeholder survived render'
  [ "$(grep -Fc 'proxy_pass $upstream_backend;' "$TMP/default-6000.conf")" -eq 3 ] \
    && ok 'Nginx variables survive envsubst' || bad 'envsubst ate Nginx variables'
fi

if [ "$fail" -ne 0 ]; then
  echo 'RESULT: FAIL'
  exit 1
fi
echo 'RESULT: PASS'
