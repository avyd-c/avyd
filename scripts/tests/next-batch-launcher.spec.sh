#!/usr/bin/env bash
# Regression harness for issue #471 — mocked git/gh/opencode, never a real batch.
#
# scripts/next-batch.sh used to exec `opencode run --agent backend ...`. `backend`
# is a subagent restricted to backend/** with a narrow shell allowlist, but a
# batch needs gh, git, every package and a deploy. The launcher must therefore
# leave the agent to the configuration (default_agent: lead in
# .opencode/opencode.json) and never pass --agent.
#
# This harness runs the real script from a throwaway checkout with a fake PATH.
# The script derives ROOT from its own path and cd's there, so next-batch.sh is
# symlinked into <tmp>/repo/scripts and every external command is mocked.
#
# Run:  bash scripts/tests/next-batch-launcher.spec.sh
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-next-batch.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"

ln -s "$ROOT/scripts/next-batch.sh" "$TMP/repo/scripts/next-batch.sh"

cat > "$TMP/bin/git" <<'MOCK'
#!/usr/bin/env bash
printf 'git %s\n' "$*" >> "${MOCK_CALL_LOG:?}"
case "$*" in
  'status --porcelain')       printf '%s' "${MOCK_GIT_STATUS:-}" ;;
  'rev-parse --show-toplevel') printf '%s\n' "${MOCK_REPO_ROOT:-$PWD}" ;;
  'rev-parse --abbrev-ref HEAD') printf 'main\n' ;;
  *)                          printf 'abc1234\n' ;;
esac
exit 0
MOCK

cat > "$TMP/bin/gh" <<'MOCK'
#!/usr/bin/env bash
printf 'gh %s\n' "$*" >> "${MOCK_CALL_LOG:?}"
case "$*" in
  'auth status') exit "${MOCK_GH_AUTH_RC:-0}" ;;
  api*)          printf '%s\n' "${MOCK_GH_ISSUE_LINE:-}" ;;
esac
exit 0
MOCK

cat > "$TMP/bin/opencode" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${MOCK_OPENCODE_LOG:?}"
exit 0
MOCK

chmod +x "$TMP/bin/git" "$TMP/bin/gh" "$TMP/bin/opencode"

fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

# One run of the real launcher. MOCK_GIT_STATUS / MOCK_GH_AUTH_RC /
# MOCK_GH_ISSUE_LINE tune the mocks; RC is the launcher's exit code, and each
# run gets a fresh $TMP/calls.log and $TMP/opencode.log.
RC=0
run() { # <label> <args...>
  local label="$1"; shift
  : > "$TMP/calls.log"; : > "$TMP/opencode.log"
  MOCK_GIT_STATUS="${MOCK_GIT_STATUS:-}" \
  MOCK_GH_AUTH_RC="${MOCK_GH_AUTH_RC:-0}" \
  MOCK_GH_ISSUE_LINE="${MOCK_GH_ISSUE_LINE:-}" \
  MOCK_CALL_LOG="$TMP/calls.log" MOCK_OPENCODE_LOG="$TMP/opencode.log" \
  OPENCODE_BIN="$TMP/bin/opencode" PATH="$TMP/bin:$PATH" \
    "$TMP/repo/scripts/next-batch.sh" "$@" > "$TMP/$label.out" 2>&1
  RC=$?
}

expect_rc() { # <label> <expected>
  if [ "$RC" -eq "$2" ]; then ok "$1 exits $2 (got $RC)"; else bad "$1 exits $2 (got $RC)"; fi
}

no_agent() { # <label>
  if grep -q -- '--agent' "$TMP/opencode.log"; then
    bad "$1: no --agent in the opencode arguments"
    cat "$TMP/opencode.log"
  else
    ok "$1: no --agent in the opencode arguments"
  fi
}

no_launch() { # <label>
  if [ -s "$TMP/opencode.log" ]; then
    bad "$1: opencode was not launched"
    cat "$TMP/opencode.log"
  else
    ok "$1: opencode was not launched"
  fi
}

echo '== Issue #471: the batch runs under the configured default agent, not backend =='

# 1. Default run: count 3, no --auto, no --agent.
run default
expect_rc default 0
if grep -qx 'run /next-batch 3' "$TMP/opencode.log"; then
  ok 'default run records: run /next-batch 3'
else
  bad 'default run records: run /next-batch 3'
  cat "$TMP/opencode.log"
fi
if grep -q -- '--auto' "$TMP/opencode.log"; then
  bad 'default run passes no --auto'
else
  ok 'default run passes no --auto'
fi
no_agent default

# 2. --auto is forwarded only when asked.
run auto --auto
expect_rc auto 0
if grep -q -- '--auto' "$TMP/opencode.log" && grep -q '/next-batch 3' "$TMP/opencode.log"; then
  ok '--auto run forwards --auto to the batch session'
else
  bad '--auto run forwards --auto to the batch session'
  cat "$TMP/opencode.log"
fi
no_agent auto

# 3. Count and filter reach the command template.
run filter 2 area:backend
expect_rc filter 0
if grep -qx 'run /next-batch 2 area:backend' "$TMP/opencode.log"; then
  ok 'filtered run records: run /next-batch 2 area:backend'
else
  bad 'filtered run records: run /next-batch 2 area:backend'
  cat "$TMP/opencode.log"
fi
no_agent filter

# 4. --dry-run only reads: no launch, but the ready issues are listed.
MOCK_GH_ISSUE_LINE=$'471\t[DEVOPS] next-batch runs under the backend-only subagent\tarea:backend,status:ready,size:S'
run dry --dry-run
expect_rc dry 0
no_launch dry
if grep -q 'next 3 ready issue(s)' "$TMP/dry.out" && grep -q '^471' "$TMP/dry.out"; then
  ok '--dry-run lists the ready issues'
else
  bad '--dry-run lists the ready issues'
  sed -n '1,20p' "$TMP/dry.out"
fi
MOCK_GH_ISSUE_LINE=''

# 5. Guards still stop the run before any launch.
MOCK_GIT_STATUS=' M scripts/next-batch.sh'
run dirty
expect_rc dirty 1
no_launch dirty
if grep -q 'working tree is not clean' "$TMP/dirty.out"; then
  ok 'dirty tree reports the guard failure'
else
  bad 'dirty tree reports the guard failure'
  sed -n '1,20p' "$TMP/dirty.out"
fi
MOCK_GIT_STATUS=''

MOCK_GH_AUTH_RC=1
run noauth
expect_rc noauth 1
no_launch noauth
if grep -q 'gh is not authenticated' "$TMP/noauth.out"; then
  ok 'unauthenticated gh reports the guard failure'
else
  bad 'unauthenticated gh reports the guard failure'
  sed -n '1,20p' "$TMP/noauth.out"
fi
MOCK_GH_AUTH_RC=0

printf '\nharness: %s\n' "$([ "$fail" -eq 0 ] && echo 'all assertions passed' || echo 'FAILED')"
exit "$fail"
