#!/usr/bin/env bash
# Regression harness for issue #49 — a production preflight must reject a
# missing/partial/placeholder SMS configuration instead of letting the console
# adapter answer "sent" while no OTP is delivered.
#
# Config-only: every env file is synthetic in a temp dir, and the real root
# .env is never read, printed or modified. No vendor is contacted.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-sms-gate.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

make_env() { # <path> <extra lines...>
  local file="$1"; shift
  {
    printf 'JWT_ACCESS_SECRET=jwt-sentinel-49\n'
    printf 'JWT_REFRESH_SECRET=refresh-sentinel-49\n'
    printf 'COOKIE_SECRET=cookie-sentinel-49\n'
    printf 'POSTGRES_USER=u\nPOSTGRES_PASSWORD=p\nPOSTGRES_DB=d\n'
    printf 'CORS_ORIGIN=https://prod.example\n'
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
  if grep -qE 'sms-(user|pass|sender)-sentinel-49|prod-sentinel-49|jwt-sentinel-49|refresh-sentinel-49|cookie-sentinel-49' "$out"; then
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

echo '== Issue #49: production preflight must gate the SMS trio =='

# 1. Production (no DEPLOY_PROFILE, as when preflight is run directly) with no
#    SMS vendor: must fail and name exactly the three required settings.
run_case prod-no-sms - 1
expect prod-no-sms 'FAIL:'
for var in MELIPAYAMAK_USERNAME MELIPAYAMAK_PASSWORD MELIPAYAMAK_SENDER; do
  expect prod-no-sms "MISSING $var"
done
expect prod-no-sms 'ConsoleSmsAdapter'

# 2. A partial configuration still selects the console adapter in the backend.
#    The gate must name only the two missing names, not the one that is set.
run_case prod-partial - 1 'MELIPAYAMAK_USERNAME=sms-user-sentinel-49'
expect prod-partial 'MISSING MELIPAYAMAK_PASSWORD'
expect prod-partial 'MISSING MELIPAYAMAK_SENDER'
reject prod-partial 'MISSING MELIPAYAMAK_USERNAME'

# 3. A leftover .env.sample placeholder counts as missing, as for every other
#    required variable.
run_case prod-placeholder - 1 \
  'MELIPAYAMAK_USERNAME=replace-me-user' \
  'MELIPAYAMAK_PASSWORD=sms-pass-sentinel-49' \
  'MELIPAYAMAK_SENDER=sms-sender-sentinel-49'
expect prod-placeholder 'MISSING MELIPAYAMAK_USERNAME'
expect prod-placeholder 'FAIL:'

# 4. All three present: pass. BASE_URL / PATTERN_ID / TIMEOUT_MS stay optional.
run_case prod-configured - 0 \
  'MELIPAYAMAK_USERNAME=sms-user-sentinel-49' \
  'MELIPAYAMAK_PASSWORD=sms-pass-sentinel-49' \
  'MELIPAYAMAK_SENDER=sms-sender-sentinel-49'
expect prod-configured 'PASS: all'
reject prod-configured 'MISSING MELIPAYAMAK'

# 5. Staging uses the same production compose stack, so it is gated too.
run_case staging-no-sms server-staging 1
expect staging-no-sms 'MISSING MELIPAYAMAK_USERNAME'

# 6. Dev/local keeps the console adapter on purpose: an explicit local-dev
#    profile opts out of the gate and the rest of preflight still runs.
run_case dev-local-no-sms local-dev 0
expect dev-local-no-sms 'PASS: all'
expect dev-local-no-sms 'local-dev'

printf '\nharness: fail=%d\n' "$fail"
exit "$fail"
