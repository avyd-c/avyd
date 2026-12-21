#!/usr/bin/env bash
#
# avyd production preflight — run BEFORE any `docker compose` command.
#
# Compose hard-fails on the three ${VAR:?} secrets with a terse shell error, and
# silently misbehaves on the variables that have no default. This script reports
# every problem in one pass so a deploy never fails halfway through with a
# cryptic message.
#
# It never prints a value — presence only. It never runs `docker compose` itself.
#
#   ./scripts/preflight.sh                 # reads .env at the repo root
#   ./scripts/preflight.sh path/to/.env   # reads another file; a relative path
#                                         # resolves against the repo root, not
#                                         # the caller's working directory
#
# In production every SMS credential below is required as well: without a real
# vendor the backend selects ConsoleSmsAdapter, which answers success while
# delivering no OTP (#49). Pass DEPLOY_PROFILE=local-dev to opt out when running
# this script against a local/dev file; deploy.sh/rollback.sh call it only for
# the prod target, so dev stacks never see this check.
#
# Exit codes: 0 = every required variable present, non-empty and not a placeholder
#             1 = .env missing, or at least one required variable unusable
#             2 = bad usage

set -euo pipefail

# The `:?` set in docker-compose.yml, plus CORS_ORIGIN — which has no compose
# default and leaves the API unreachable from the browser when it is blank.
REQUIRED=(
  JWT_ACCESS_SECRET
  JWT_REFRESH_SECRET
  COOKIE_SECRET
  POSTGRES_USER
  POSTGRES_PASSWORD
  POSTGRES_DB
  CORS_ORIGIN
)

# .env.sample ships `replace-me-…` so the file is obviously a template. Those
# placeholders MUST NOT be deployed: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET sign
# the access and refresh tokens, so the public placeholder is an auth bypass on a
# stack that otherwise looks perfectly healthy. Treat one as missing.
PLACEHOLDER='replace-me'

# The only SMS provider in the code is Melipayamak. messaging.module.ts selects
# its real adapter on exactly these three settings; BASE_URL, PATTERN_ID and
# TIMEOUT_MS all have defaults and are deliberately NOT required here.
SMS_REQUIRED=(
  MELIPAYAMAK_USERNAME
  MELIPAYAMAK_PASSWORD
  MELIPAYAMAK_SENDER
)

is_production() { [ "${DEPLOY_PROFILE:-server-production}" != local-dev ]; }

if [ "$#" -gt 1 ]; then
  echo "usage: $0 [env-file]" >&2
  exit 2
fi

ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)"
if [ "$#" -eq 1 ]; then
  case "$1" in
    /*) ENV_FILE="$1" ;;
    *)  ENV_FILE="$ROOT/$1" ;;
  esac
else
  ENV_FILE="$ROOT/.env"
fi

unquote() {
  # Strip surrounding whitespace and one pair of surrounding single or double
  # quotes from a raw .env value. Shared by has_value and env_value so presence
  # and value agree: VAR="x" and VAR='x' are present, VAR="" and VAR='' are not.
  sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' \
      -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'\$//" \
      -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

has_value() {
  # Present when the EFFECTIVE assignment of $1 has a non-empty value once
  # unquoted, and is not a leftover placeholder from .env.sample. Docker
  # Compose resolves a repeated key to its LAST assignment, so judge exactly
  # that value (env_value): an earlier valid line must never mask a later
  # placeholder or empty one.
  local value
  value="$(env_value "$1")"
  case "$value" in
    ''|"$PLACEHOLDER"*) return 1 ;;
  esac
  return 0
}

env_value() {
  # Last value of $1 in ENV_FILE, unquoted. Empty when unset. `|| true` keeps
  # `set -euo pipefail` happy on a miss.
  { grep -E "^$1=" "$ENV_FILE" || true; } | tail -n1 | cut -d= -f2- | unquote
}

echo "preflight: $ENV_FILE"

if [ ! -f "$ENV_FILE" ]; then
  echo
  echo "MISSING: env file not found."
  echo "  cp .env.sample $ENV_FILE   # then fill in the placeholders"
  for var in "${REQUIRED[@]}"; do
    echo "  MISSING $var"
  done
  unavailable=${#REQUIRED[@]}
  if is_production; then
    for var in "${SMS_REQUIRED[@]}"; do
      echo "  MISSING $var"
    done
    unavailable=$((unavailable + ${#SMS_REQUIRED[@]}))
  fi
  echo
  echo "FAIL: $unavailable required variables unavailable."
  exit 1
fi

missing=0
for var in "${REQUIRED[@]}"; do
  if has_value "$var"; then
    printf 'ok      %s\n' "$var"
  else
    printf 'MISSING %s\n' "$var"
    missing=$((missing + 1))
  fi
done

if [ "$missing" -ne 0 ]; then
  echo
  echo "FAIL: $missing required variable(s) missing, empty or still a placeholder."
  echo "  Copy .env.sample and replace every '$PLACEHOLDER' value and every"
  echo "  MISSING name above. Never deploy the sample's own placeholders:"
  echo "  JWT_ACCESS_SECRET and JWT_REFRESH_SECRET sign the auth tokens."
  exit 1
fi

# Production SMS gate (#49). A missing vendor leaves ConsoleSmsAdapter active:
# it reports send success without delivering anything, so send-otp falsely says
# "sent" and no new user can receive a code. Report all three in one pass.
if is_production; then
  sms_missing=0
  for var in "${SMS_REQUIRED[@]}"; do
    if has_value "$var"; then
      printf 'ok      %s\n' "$var"
    else
      printf 'MISSING %s\n' "$var"
      sms_missing=$((sms_missing + 1))
    fi
  done
  if [ "$sms_missing" -ne 0 ]; then
    echo
    echo "FAIL: $sms_missing required SMS setting(s) missing, empty or still a placeholder."
    echo "      All three MELIPAYAMAK_USERNAME, MELIPAYAMAK_PASSWORD and"
    echo "      MELIPAYAMAK_SENDER are needed: otherwise the backend uses"
    echo "      ConsoleSmsAdapter, which answers success while delivering no OTP."
    echo "      MELIPAYAMAK_BASE_URL, MELIPAYAMAK_PATTERN_ID and"
    echo "      MELIPAYAMAK_TIMEOUT_MS have defaults and are not required."
    exit 1
  fi
else
  echo "note  DEPLOY_PROFILE=local-dev -> SMS vendor check skipped; the console adapter is fine locally."
fi

# Zarinpal (#4). The sandbox gateway accepts its own verify() as paid, so a
# production stack left in sandbox activates paid plans for free. Only an
# EXPLICIT server-production profile fails here: production is never inferred
# (AGENTS §9) and the staging stack currently runs the sandbox on purpose, so
# every other profile (including unset) just warns. Values are never printed.
zarinpal_sandbox="$(env_value ZARINPAL_SANDBOX)"
zarinpal_bad_sandbox=0
case "$zarinpal_sandbox" in
  ''|true) zarinpal_bad_sandbox=1 ;;
esac
zarinpal_bad_merchant=0
has_value ZARINPAL_MERCHANT_ID || zarinpal_bad_merchant=1

if [ "${DEPLOY_PROFILE:-}" = server-production ]; then
  if [ "$zarinpal_bad_sandbox" -eq 0 ] && [ "$zarinpal_bad_merchant" -eq 0 ]; then
    echo "ok      ZARINPAL_SANDBOX=false"
    echo "ok      ZARINPAL_MERCHANT_ID"
  else
    [ "$zarinpal_bad_sandbox" -eq 0 ] ||
      echo "MISSING ZARINPAL_SANDBOX=false (it is true or empty)"
    [ "$zarinpal_bad_merchant" -eq 0 ] ||
      echo "MISSING ZARINPAL_MERCHANT_ID (empty or still a placeholder)"
    echo
    echo "FAIL: Zarinpal is not production-safe."
    echo "      A sandbox gateway accepts its own verify() as paid and activates"
    echo "      a paid plan for free. Set ZARINPAL_SANDBOX=false and a real"
    echo "      ZARINPAL_MERCHANT_ID in the root .env before deploying."
    exit 1
  fi
elif [ "$zarinpal_bad_sandbox" -ne 0 ] || [ "$zarinpal_bad_merchant" -ne 0 ]; then
  echo
  echo "WARN  Zarinpal is not production-safe (DEPLOY_PROFILE is not server-production, so this is not fatal)."
  [ "$zarinpal_bad_sandbox" -eq 0 ] ||
    echo "      ZARINPAL_SANDBOX is true or empty."
  [ "$zarinpal_bad_merchant" -eq 0 ] ||
    echo "      ZARINPAL_MERCHANT_ID is empty or still a placeholder."
  echo "      The sandbox gateway accepts its own verify() as paid and activates"
  echo "      paid plans for free. Set ZARINPAL_SANDBOX=false and a real"
  echo "      ZARINPAL_MERCHANT_ID before a production deploy."
else
  echo "ok      Zarinpal production settings present."
fi

# Fatal: both API URLs are BAKED INTO THE BUNDLE AT IMAGE BUILD TIME. Behind
# Nginx the only value a browser can resolve is the relative '/api'; a service
# name or an absolute internal host ships a UI whose every API call fails, and
# the HTTP-only smoke cannot see that (#48). Report both in one pass.
bad_build_arg=0
for var in NEXT_PUBLIC_API_URL VITE_API_URL; do
  if grep -qE "^${var}=.." "$ENV_FILE"; then
    # Compose strips one pair of surrounding quotes, so VAR="/api" is the same
    # build arg as the bare value; env_value applies that same unquoting here.
    if [ "$(env_value "$var")" != /api ]; then
      echo
      echo "FAIL: $var is set but is not '/api'."
      echo "      It is BAKED INTO THE BUNDLE AT IMAGE BUILD TIME, so behind Nginx"
      echo "      the only browser-resolvable value is the relative '/api'."
      echo "      Fix it and rebuild; a service name or an internal host ships a"
      echo "      blank page or a UI whose every API call fails."
      bad_build_arg=1
    fi
  else
    echo
    echo "note  $var unset -> compose default /api (correct behind Nginx)."
  fi
done

if ! grep -qE '^DATABASE_URL=..' "$ENV_FILE"; then
  echo "note  DATABASE_URL unset -> correct. Compose synthesises it from"
  echo "      POSTGRES_USER, POSTGRES_PASSWORD and POSTGRES_DB; a hand-set value"
  echo "      is ignored in the Docker stack and only used by local npm run start:dev."
fi

# The URL is assembled with plain interpolation, so a separator character in
# the password silently truncates it. Reject it here, not at the first 500.
if grep -qE '^POSTGRES_PASSWORD=.*[@:/]' "$ENV_FILE"; then
  echo
  echo "FAIL: POSTGRES_PASSWORD contains '@', ':' or '/'. The compose stack"
  echo "      interpolates it into DATABASE_URL, so the connection string would"
  echo "      parse incorrectly. Use an alphanumeric password."
  exit 1
fi

# Advisory, not fatal: MinIO/S3 media storage. A missing secret with
# STORAGE_DRIVER=s3 means every upload fails at the first write.
if [ "$(env_value STORAGE_DRIVER)" = s3 ]; then
  for var in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY MINIO_ROOT_PASSWORD; do
    if ! grep -qE "^${var}=.." "$ENV_FILE"; then
      echo
      echo "WARN  STORAGE_DRIVER=s3 but $var is empty."
      echo "      The backend cannot talk to object storage without it;"
      echo "      uploads will fail. Set it or keep STORAGE_DRIVER=local."
    fi
  done
  if grep -qE '^MINIO_ROOT_PASSWORD=replace-me' "$ENV_FILE"; then
    echo
    echo "WARN  MINIO_ROOT_PASSWORD is still the placeholder."
    echo "      The minio service will boot with a public credential."
  fi
else
  echo "note  STORAGE_DRIVER unset/local -> files under /app/uploads (no S3 needed)."
fi

# TLS is opt-in (#214). NGINX_CONF_FILE selects the Nginx template and only the
# two shipped files are valid. The TLS template cannot start without both
# certificate files, and COOKIE_SECURE=true without TLS makes the browser drop
# the auth cookies over plain http (every request comes back unauthenticated).
# The shell value wins over .env, exactly like deploy.sh and rollback.sh (#508).
nginx_conf="${NGINX_CONF_FILE:-}"
if [ -z "$nginx_conf" ]; then
  nginx_conf="$(env_value NGINX_CONF_FILE)"
fi
nginx_conf="${nginx_conf:-nginx.conf}"
tls_enabled=0
case "$nginx_conf" in
  nginx.conf)
    echo "note  NGINX_CONF_FILE=nginx.conf -> HTTP only (no TLS)."
    ;;
  nginx-tls.conf)
    tls_enabled=1
    tls_missing=0
    for cert in nginx/tls/fullchain.pem nginx/tls/privkey.pem; do
      if [ -s "$ROOT/$cert" ]; then
        printf 'ok      %s\n' "$cert"
      else
        printf 'MISSING %s\n' "$cert"
        tls_missing=$((tls_missing + 1))
      fi
    done
    if [ "$tls_missing" -ne 0 ]; then
      echo
      echo "FAIL: NGINX_CONF_FILE=nginx-tls.conf but certificate material is missing."
      echo "      Put fullchain.pem and privkey.pem in nginx/tls/ (never committed),"
      echo "      or set NGINX_CONF_FILE=nginx.conf to stay HTTP-only."
      exit 1
    fi
    ;;
  *)
    echo
    echo "FAIL: NGINX_CONF_FILE='$nginx_conf' is not nginx.conf or nginx-tls.conf."
    echo "      Use nginx.conf (HTTP) or nginx-tls.conf (opt-in TLS, #214)."
    exit 1
    ;;
esac
if [ "$tls_enabled" -eq 0 ] && grep -qE '^COOKIE_SECURE="?true"?[[:space:]]*$' "$ENV_FILE"; then
  echo
  echo "WARN  COOKIE_SECURE=true without TLS (NGINX_CONF_FILE is not nginx-tls.conf)."
  echo "      Browsers drop Secure cookies over http, so every request would come"
  echo "      back unauthenticated. Enable TLS or set COOKIE_SECURE=false."
fi

if [ "$bad_build_arg" -ne 0 ]; then
  echo
  echo "FAIL: invalid build-time API URL. Refusing to deploy a bundle that cannot reach the API (#48)."
  exit 1
fi

echo
echo "PASS: all ${#REQUIRED[@]} required variables present."