#!/usr/bin/env bash
# Regression harness for issue #472 - the deploy staleness guard.
#
# Two CI runs for main can finish out of order: the older commit's run may
# complete last, deploy over a newer one and overwrite .git/avyd-last-good-sha.
# scripts/deploy-staleness.sh decides from two SHAs whether an automatic deploy
# is stale; the Deploy workflow skips it on exit 75. Manual dispatch bypasses
# the guard on purpose, so only the script is tested here.
#
# Pure: fixture SHAs only - no git, no network, no stack, no real .env.
#
# Run:  bash scripts/tests/deploy-staleness.spec.sh
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
SCRIPT="$ROOT/scripts/deploy-staleness.sh"

pass=0
fail=0
ok()  { pass=$((pass + 1)); printf 'PASS  %s\n' "$1"; }
bad() { fail=$((fail + 1)); printf 'FAIL  %s\n' "$1"; }

sha_a=1111111111111111111111111111111111111111
sha_b=2222222222222222222222222222222222222222

run_case() { # <label> <want-rc> <want substring|-> <reject substring|-> [args...]
  local label="$1" want="$2" want_msg="$3" reject_msg="$4"
  shift 4
  local out rc=0
  out="$("$SCRIPT" "$@" 2>&1)" || rc=$?
  local why=''
  [ "$rc" -eq "$want" ] || why="$why rc=$rc(want $want);"
  if [ "$want_msg" != - ] && ! grep -qF "$want_msg" <<< "$out"; then
    why="$why no[$want_msg];"
  fi
  if [ "$reject_msg" != - ] && grep -qF "$reject_msg" <<< "$out"; then
    why="$why has[$reject_msg];"
  fi
  if [ -z "$why" ]; then
    ok "$label"
  else
    bad "$label:$why"
    printf '%s\n' "$out" | sed 's/^/       | /'
  fi
}

echo '== Issue #472: the automatic deploy must not go backwards =='

# Same commit: the deploy is current and may run.
run_case same-sha 0 'current main tip' SKIP "$sha_a" "$sha_a"
# A newer push landed after this CI run: skip, naming both short SHAs.
run_case older-target 75 'SKIP' - "$sha_a" "$sha_b"
run_case older-target-names-target 75 'target 1111111' - "$sha_a" "$sha_b"
run_case older-target-names-tip 75 'main tip (2222222)' - "$sha_a" "$sha_b"
# Bad usage is 2, never 0 (deploy) or 75 (skip).
run_case no-args 2 'usage' -
run_case one-arg 2 'usage' - "$sha_a"
run_case too-many-args 2 'usage' - "$sha_a" "$sha_b" "$sha_a"
run_case short-sha 2 'usage' - 1111111 "$sha_a"
run_case uppercase-sha 2 'usage' - 111111111111111111111111111111111111111A "$sha_a"
run_case non-hex-sha 2 'usage' - zz11111111111111111111111111111111111111 "$sha_a"
run_case bad-tip 2 'usage' - "$sha_a" not-a-sha

printf '\nharness: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
