#!/usr/bin/env bash
# Regression harness for issue #7 — config-only, no stack, no real .env.
# A throwaway checkout gets a SYNTHETIC production-shaped .env; the real root
# .env is never read, printed or modified.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-dev-env.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/backend" "$TMP/frontend" "$TMP/admin" "$TMP/nginx"
: > "$TMP/nginx/nginx.conf"
cp "$ROOT/docker-compose.dev.yml" "$TMP/docker-compose.dev.yml"
cp "$ROOT/docker-compose.yml" "$TMP/docker-compose.yml"
if [ -f "$ROOT/docker-compose.dev.env" ]; then
  cp "$ROOT/docker-compose.dev.env" "$TMP/docker-compose.dev.env"
fi

# Synthetic production-shaped env — NEVER the real root .env.
cat > "$TMP/.env" <<'ENV'
AI_API_KEY=sk-prod-sentinel-issue7
ZARINPAL_MERCHANT_ID=prod-merchant-sentinel-issue7
FRONTEND_URL=https://prod-sentinel.example
STORAGE_DRIVER=s3
MEDIA_MAX_BYTES_PER_OWNER=999999999
TZ=Pacific/Honolulu
NGINX_PORT=65501
REDIS_MAXMEMORY=1gb
REDIS_MAXMEMORY_POLICY=noeviction
AI_BASE_URL=https://prod-vendor.example/v1
AI_MODEL=prod-model
AI_TIMEOUT_MS=99
ZARINPAL_SANDBOX=false
NEXT_PUBLIC_ASSISTANT_DEMO=true
POSTGRES_USER=prod_user
POSTGRES_PASSWORD=prod-pass-sentinel
POSTGRES_DB=avyd_prod
JWT_ACCESS_SECRET=prod-jwt-sentinel
JWT_REFRESH_SECRET=prod-refresh-sentinel
COOKIE_SECRET=prod-cookie-sentinel
CORS_ORIGIN=https://prod.example
ENV

fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

echo '== Issue #7: dev config must not interpolate production env =='

# 1. Plain `config` auto-loads the synthetic root .env: no production value
#    may reach the dev stack, even without --env-file.
cd "$TMP"
if dev_config="$(docker compose -f docker-compose.dev.yml config 2>&1)"; then
  ok 'plain dev compose config is valid with a production-shaped root .env'
else
  bad 'plain dev compose config failed'
  printf '%s\n' "$dev_config"
fi
for token in sk-prod-sentinel-issue7 prod-merchant-sentinel-issue7 \
             https://prod-sentinel.example 'STORAGE_DRIVER: s3' 999999999 \
             Pacific/Honolulu 65501 1gb noeviction https://prod-vendor.example/v1 \
             prod-model 'AI_TIMEOUT_MS: 99' prod-jwt-sentinel \
             prod-refresh-sentinel prod-cookie-sentinel 'ZARINPAL_SANDBOX: false'; do
  grep -Fq -- "$token" <<<"$dev_config" \
    && bad "production value leaked into dev config: $token" \
    || ok "dev config free of: $token"
done

# 2. Safe dev defaults still apply when nothing is overridden.
for token in 'STORAGE_DRIVER: local' 'TZ: Asia/Tehran' 'published: "8080"' \
             'AI_API_KEY: ""' 'ZARINPAL_SANDBOX: "true"'; do
  grep -Fq -- "$token" <<<"$dev_config" \
    || bad "dev default missing from config: $token"
done
[ "$fail" -eq 0 ] && ok 'safe dev defaults present in config'

# 3. Dev-only overrides come from the dedicated dev env file, not the root env.
if [ -f "$TMP/docker-compose.dev.env" ]; then
  sed -i -e 's/^DEV_NGINX_PORT=.*/DEV_NGINX_PORT=8099/' \
         -e 's/^DEV_MEDIA_MAX_BYTES_PER_OWNER=.*/DEV_MEDIA_MAX_BYTES_PER_OWNER=12345678/' \
         "$TMP/docker-compose.dev.env"
  if dev_override="$(docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml config 2>&1)"; then
    grep -Fq 'published: "8099"' <<<"$dev_override" \
      && ok 'DEV_NGINX_PORT from docker-compose.dev.env overrides port' \
      || bad 'DEV_NGINX_PORT from docker-compose.dev.env was ignored'
    grep -Fq 'MEDIA_MAX_BYTES_PER_OWNER: "12345678"' <<<"$dev_override" \
      && ok 'DEV_MEDIA_MAX_BYTES_PER_OWNER from docker-compose.dev.env applies' \
      || bad 'DEV_MEDIA_MAX_BYTES_PER_OWNER from docker-compose.dev.env was ignored'
    grep -Fq 'sk-prod-sentinel-issue7' <<<"$dev_override" \
      && bad 'production sentinel leaked with --env-file dev' \
      || ok 'no production sentinel with --env-file dev'
  else
    bad 'dev compose config with --env-file failed'
    printf '%s\n' "$dev_override"
  fi
else
  bad 'docker-compose.dev.env is missing'
fi

# 4. No production-named interpolation remains in the dev compose file.
for name in AI_API_KEY ZARINPAL_MERCHANT_ID FRONTEND_URL STORAGE_DRIVER \
            MEDIA_MAX_BYTES_PER_OWNER TZ NGINX_PORT REDIS_MAXMEMORY \
            REDIS_MAXMEMORY_POLICY AI_BASE_URL AI_MODEL AI_TIMEOUT_MS \
            ZARINPAL_SANDBOX NEXT_PUBLIC_ASSISTANT_DEMO; do
  grep -Fq '${'"$name" "$ROOT/docker-compose.dev.yml" \
    && bad "dev compose still interpolates production name: \${$name}" \
    || ok "dev compose has no \${$name} interpolation"
done

# 5. The dedicated dev env file holds only safe DEV_* defaults/placeholders.
if [ -f "$ROOT/docker-compose.dev.env" ]; then
  while IFS= read -r line; do
    case "$line" in ''|\#*) continue ;; esac
    key="${line%%=*}"
    case "$key" in
      DEV_*) ;;
      *) bad "non-DEV_ key in docker-compose.dev.env: $key" ;;
    esac
  done < "$ROOT/docker-compose.dev.env"
  ok 'docker-compose.dev.env keys are all DEV_*'
  for key in DEV_NGINX_PORT DEV_TZ DEV_REDIS_MAXMEMORY DEV_REDIS_MAXMEMORY_POLICY \
             DEV_AI_BASE_URL DEV_AI_API_KEY DEV_AI_MODEL DEV_AI_TIMEOUT_MS \
             DEV_ZARINPAL_SANDBOX DEV_ZARINPAL_MERCHANT_ID DEV_FRONTEND_URL \
             DEV_STORAGE_DRIVER DEV_MEDIA_MAX_BYTES_PER_OWNER \
             DEV_NEXT_PUBLIC_ASSISTANT_DEMO; do
    grep -Eq "^$key=" "$ROOT/docker-compose.dev.env" \
      || bad "missing dev key: $key"
  done
  for token in sk-prod-sentinel-issue7 prod-pass-sentinel prod-jwt-sentinel; do
    grep -Fq -- "$token" "$ROOT/docker-compose.dev.env" \
      && bad "sensitive-looking value in dev env file: $token"
  done
else
  bad 'docker-compose.dev.env is missing (safe-key check)'
fi

# 6. Production interpolation is untouched: the same synthetic env still
#    drives docker-compose.yml, so the fix cannot alter the prod stack.
if prod_config="$(docker compose --env-file .env -f docker-compose.yml config 2>&1)"; then
  grep -Fq 'sk-prod-sentinel-issue7' <<<"$prod_config" \
    && ok 'prod compose still interpolates AI_API_KEY from its env' \
    || bad 'prod compose lost AI_API_KEY interpolation'
  grep -Fq 'STORAGE_DRIVER: s3' <<<"$prod_config" \
    && ok 'prod compose still interpolates STORAGE_DRIVER from its env' \
    || bad 'prod compose lost STORAGE_DRIVER interpolation'
  docker compose --env-file .env -f docker-compose.yml config --quiet \
    && ok 'prod compose config --quiet still valid' \
    || bad 'prod compose config --quiet failed'
else
  bad 'prod compose config failed with the synthetic env'
  printf '%s\n' "$prod_config"
fi

# 7. Docs, the dev file header and the deploy scripts agree on the mechanism.
head -20 "$ROOT/docker-compose.dev.yml" | grep -Fq 'docker-compose.dev.env' \
  && ok 'dev file header names the dedicated env file' \
  || bad 'dev file header does not name docker-compose.dev.env'
grep -Fq 'Self-contained: does NOT use production secrets from the root .env' \
  "$ROOT/docker-compose.dev.yml" \
  && bad 'old unconditional self-contained claim still in dev file header' \
  || ok 'old unconditional self-contained claim removed'
for doc in README.md AGENTS.md docs/06-infrastructure/docker.md docs/02-setup/quickstart.md; do
  grep -Fq -- '--env-file docker-compose.dev.env -f docker-compose.dev.yml' \
    "$ROOT/$doc" \
    && ok "$doc documents --env-file docker-compose.dev.env" \
    || bad "$doc does not document --env-file docker-compose.dev.env"
done
for script in deploy.sh rollback.sh; do
  grep -Fq 'never reads the root .env' "$ROOT/scripts/$script" \
    && bad "$script still claims the dev stack never reads the root .env" \
    || ok "$script no longer makes the inaccurate root-env claim"
done

if [ "$fail" -ne 0 ]; then
  echo 'RESULT: FAIL'
  exit 1
fi
echo 'RESULT: PASS'
