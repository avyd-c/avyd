#!/usr/bin/env bash
# Regression harness for issue #4 — a production preflight must reject a
# Zibal configuration that can accept a test-merchant payment as paid and
# activate a paid plan for free, while a non-production profile only warns.
#
# Config-only: every env file is synthetic in a temp dir, and the real root
# .env is never read, printed or modified. No gateway is contacted.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-preflight-zibal.XXXXXX")"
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
    # so each case isolates the Zibal rule.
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

echo '== Issue #4: Zibal test merchant must not pass a production preflight =='

# 1. Explicit production with the Zibal TEST merchant: fail, because the test
#    gateway accepts its own verify as paid.
run_case prod-test-merchant server-production 1 \
  'ZIBAL_MERCHANT_ID=zibal'
expect prod-test-merchant 'FAIL: Zibal is not production-safe.'
expect prod-test-merchant 'ZIBAL_MERCHANT_ID'

# 2. Explicit production with no merchant id at all: fail. The service falls
#    back to the test merchant when the variable is empty/absent.
run_case prod-merchant-absent server-production 1
expect prod-merchant-absent 'FAIL: Zibal is not production-safe.'
expect prod-merchant-absent 'MISSING ZIBAL_MERCHANT_ID'

# 3. A leftover .env.sample placeholder counts as missing.
run_case prod-merchant-placeholder server-production 1 \
  'ZIBAL_MERCHANT_ID=replace-me-merchant'
expect prod-merchant-placeholder 'FAIL: Zibal is not production-safe.'

# 4. Explicit production with a real merchant: pass.
run_case prod-configured server-production 0 \
  "ZIBAL_MERCHANT_ID=$MERCHANT"
expect prod-configured 'PASS: all'
reject prod-configured 'WARN  Zibal'

# 5. Staging is NOT an explicit production profile: the test merchant only
#    warns, so a live staging stack keeps deploying.
run_case staging-test-merchant server-staging 0 \
  'ZIBAL_MERCHANT_ID='
expect staging-test-merchant 'WARN  Zibal is not production-safe'
expect staging-test-merchant 'PASS: all'

# 6. Unset DEPLOY_PROFILE is not server-production either: production is never
#    inferred (AGENTS §9), even though the SMS gate treats unset as production.
run_case unset-profile-test - 0 \
  'ZIBAL_MERCHANT_ID=zibal'
expect unset-profile-test 'WARN  Zibal is not production-safe'
expect unset-profile-test 'PASS: all'

# 7. local-dev behaves like any other non-production profile.
run_case dev-local-test local-dev 0 \
  'ZIBAL_MERCHANT_ID='
expect dev-local-test 'WARN  Zibal is not production-safe'

printf '\nharness: fail=%d\n' "$fail"
exit "$fail"
