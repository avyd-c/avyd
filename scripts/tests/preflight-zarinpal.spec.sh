#!/usr/bin/env bash
# Regression harness for issue #4 — a production preflight must reject a
# Zarinpal configuration that can accept a sandbox payment as paid and activate
# a paid plan for free, while a non-production profile only warns.
#
# Config-only: every env file is synthetic in a temp dir, and the real root
# .env is never read, printed or modified. No gateway is contacted.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-preflight-zarinpal.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

MERCHANT='merchant-sentinel-4'

fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

make_env() { # <path> <extra lines...>
  local file="$1"; shift
  {
    printf 'JWT_ACCESS_SECRET=jwt-sentinel-4\n'
    printf 'JWT_REFRESH_SECRET=refresh-sentinel-4\n'
    printf 'COOKIE_SECRET=cookie-sentinel-4\n'
    printf 'POSTGRES_USER=u\nPOSTGRES_PASSWORD=p\nPOSTGRES_DB=d\n'
    printf 'CORS_ORIGIN=https://prod.example\n'
    # The SMS gate runs for every production-shaped profile; keep it satisfied
    # so each case isolates the Zarinpal rule.
    printf 'MELIPAYAMAK_USERNAME=sms-user-sentinel-4\n'
    printf 'MELIPAYAMAK_PASSWORD=sms-pass-sentinel-4\n'
    printf 'MELIPAYAMAK_SENDER=sms-sender-sentinel-4\n'
    for line in "$@"; do printf '%s\n' "$line"; done
  } > "$file"
}

run_case() { # <label> <profile|-> <want_rc> <extra env lines...>
  local label="$1" profile="$2" want="$3"; shift 3
  local env_file="$TMP/$label.env" out="$TMP/$label.out" rc=0
  make_env "$env_file" "$@"
  if [ "$profile" = - ]; then
    env -u DEPLOY_PROFILE "$ROOT/scripts/preflight.sh" "$env_file" >"$out" 2>&1 || rc=$?
  else
    env DEPLOY_PROFILE="$profile" "$ROOT/scripts/preflight.sh" "$env_file" >"$out" 2>&1 || rc=$?
  fi
  if [ "$rc" -eq "$want" ]; then
    ok "$label: exit $rc"
  else
    bad "$label: exit $rc (want $want)"
    sed 's/^/       | /' "$out"
  fi
  # Values are never echoed, for either a passing or a failing run.
  if grep -qE "$MERCHANT|sms-(user|pass|sender)-sentinel-4|jwt-sentinel-4|refresh-sentinel-4|cookie-sentinel-4" "$out"; then
    bad "$label: leaked a synthetic value"
    sed 's/^/       | /' "$out"
  else
    ok "$label: no synthetic value printed"
  fi
}

expect() { # <label> <substring>
  if grep -qF "$2" "$TMP/$1.out"; then
    ok "$1: reports '$2'"
  else
    bad "$1: missing '$2'"
    sed 's/^/       | /' "$TMP/$1.out"
  fi
}

reject() { # <label> <substring>
  if grep -qF "$2" "$TMP/$1.out"; then
    bad "$1: unexpectedly reports '$2'"
    sed 's/^/       | /' "$TMP/$1.out"
  else
    ok "$1: does not report '$2'"
  fi
}

echo '== Issue #4: Zarinpal sandbox must not pass a production preflight =='

# 1. Explicit production with the sandbox on: fail even though a merchant id is
#    set, because the sandbox accepts its own verify as paid.
run_case prod-sandbox server-production 1 \
  'ZARINPAL_SANDBOX=true' "ZARINPAL_MERCHANT_ID=$MERCHANT"
expect prod-sandbox 'FAIL: Zarinpal is not production-safe.'
expect prod-sandbox 'ZARINPAL_SANDBOX'
reject prod-sandbox 'ZARINPAL_MERCHANT_ID (empty'

# 2. An absent ZARINPAL_SANDBOX means sandbox too: ZarinpalService defaults to
#    true when the variable is empty/absent.
run_case prod-sandbox-unset server-production 1 \
  "ZARINPAL_MERCHANT_ID=$MERCHANT"
expect prod-sandbox-unset 'FAIL: Zarinpal is not production-safe.'

# 3. Explicit production with sandbox off but no merchant id: fail. The service
#    would fall back to the sandbox test merchant.
run_case prod-merchant-empty server-production 1 \
  'ZARINPAL_SANDBOX=false'
expect prod-merchant-empty 'FAIL: Zarinpal is not production-safe.'
expect prod-merchant-empty 'ZARINPAL_MERCHANT_ID'
reject prod-merchant-empty 'MISSING ZARINPAL_SANDBOX'

# 4. A leftover .env.sample placeholder counts as missing.
run_case prod-merchant-placeholder server-production 1 \
  'ZARINPAL_SANDBOX=false' 'ZARINPAL_MERCHANT_ID=replace-me-merchant'
expect prod-merchant-placeholder 'FAIL: Zarinpal is not production-safe.'

# 5. Explicit production, sandbox off, real merchant: pass.
run_case prod-configured server-production 0 \
  'ZARINPAL_SANDBOX=false' "ZARINPAL_MERCHANT_ID=$MERCHANT"
expect prod-configured 'PASS: all'
reject prod-configured 'WARN  Zarinpal'

# 6. Staging is NOT an explicit production profile: sandbox on only warns, so a
#    live staging stack keeps deploying.
run_case staging-sandbox server-staging 0 \
  'ZARINPAL_SANDBOX=true' 'ZARINPAL_MERCHANT_ID='
expect staging-sandbox 'WARN  Zarinpal is not production-safe'
expect staging-sandbox 'PASS: all'

# 7. Unset DEPLOY_PROFILE is not server-production either: production is never
#    inferred (AGENTS §9), even though the SMS gate treats unset as production.
run_case unset-profile-sandbox - 0 \
  'ZARINPAL_SANDBOX=true'
expect unset-profile-sandbox 'WARN  Zarinpal is not production-safe'
expect unset-profile-sandbox 'PASS: all'

# 8. local-dev behaves like any other non-production profile.
run_case dev-local-sandbox local-dev 0 \
  'ZARINPAL_SANDBOX=true'
expect dev-local-sandbox 'WARN  Zarinpal is not production-safe'

printf '\nharness: fail=%d\n' "$fail"
exit "$fail"
