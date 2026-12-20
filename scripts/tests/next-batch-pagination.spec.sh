#!/usr/bin/env bash
# Regression harness for issue #474 — next-batch.sh --dry-run must select from
# ALL pages, not page by page.
#
# `gh api --paginate --jq '<filter>'` runs the filter once per page, so the
# sort/slice inside it only ever sees 100 issues. Past that, a ready issue on a
# later page can outrank one on the first page and still be dropped. The script
# now pipes every page into `jq -s` and selects in one global pass, with exact
# label matches (index, not contains) and pull requests excluded.
#
# This harness runs the real script from a throwaway checkout with a fake PATH:
# gh prints two JSON pages (the shape --paginate produces) and jq is a logging
# stub for the structural checks. The behavioural checks run only where a real
# jq exists (CI), so this harness itself never depends on jq being installed.
#
# Run:  bash scripts/tests/next-batch-pagination.spec.sh
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-next-batch-pages.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/stub" "$TMP/repo/scripts"

ln -s "$ROOT/scripts/next-batch.sh" "$TMP/repo/scripts/next-batch.sh"

cat > "$TMP/bin/git" <<'MOCK'
#!/usr/bin/env bash
case "$*" in
  'status --porcelain') printf '%s' "${MOCK_GIT_STATUS:-}" ;;
  *)                    printf 'abc1234\n' ;;
esac
exit 0
MOCK

# The issues endpoint answers with two pages, exactly like `gh api --paginate`:
# one JSON array per page, printed one after the other.
#   page 1: #10 ready+low+S, #99 a pull request (ready+high+S),
#           #98 status:ready-for-qa (high+S)
#   page 2: #30, #29, #28 ready+high+S
# For count 3 the global order is 28, 29, 30: page 2's high-priority issues beat
# page 1's low one, and #99 (a PR) and #98 (not status:ready) are never eligible.
cat > "$TMP/bin/gh" <<'MOCK'
#!/usr/bin/env bash
printf 'gh %s\n' "$*" >> "${MOCK_CALL_LOG:?}"
case "$*" in
  'auth status') exit "${MOCK_GH_AUTH_RC:-0}" ;;
  api*)
    cat <<'JSON'
[
  {"number": 10, "title": "ready low", "labels": [{"name": "status:ready"}, {"name": "size:S"}, {"name": "priority:low"}], "pull_request": null},
  {"number": 99, "title": "a pull request", "labels": [{"name": "status:ready"}, {"name": "size:S"}, {"name": "priority:high"}], "pull_request": {"url": "https://example.invalid/pull/99"}},
  {"number": 98, "title": "ready for qa", "labels": [{"name": "status:ready-for-qa"}, {"name": "size:S"}, {"name": "priority:high"}], "pull_request": null}
]
[
  {"number": 30, "title": "ready high 30", "labels": [{"name": "status:ready"}, {"name": "size:S"}, {"name": "priority:high"}], "pull_request": null},
  {"number": 29, "title": "ready high 29", "labels": [{"name": "status:ready"}, {"name": "size:S"}, {"name": "priority:high"}], "pull_request": null},
  {"number": 28, "title": "ready high 28", "labels": [{"name": "status:ready"}, {"name": "size:S"}, {"name": "priority:high"}], "pull_request": null}
]
JSON
    ;;
esac
exit 0
MOCK

cat > "$TMP/bin/opencode" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${MOCK_OPENCODE_LOG:?}"
exit 0
MOCK

# Logging jq stub for the structural run: the harness asserts what the script
# asks of jq, not what jq computes. Real filtering is the behavioural run.
cat > "$TMP/stub/jq" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$@" >> "${MOCK_JQ_LOG:?}"
cat >/dev/null
MOCK

chmod +x "$TMP/bin/git" "$TMP/bin/gh" "$TMP/bin/opencode" "$TMP/stub/jq"

pass=0
fail=0
skip=0
ok()      { pass=$((pass + 1)); printf 'PASS  %s\n' "$1"; }
bad()     { fail=$((fail + 1)); printf 'FAIL  %s\n' "$1"; }
skipped() { skip=$((skip + 1)); printf 'SKIP  %s\n' "$1"; }

# One run of the real launcher. $1 = label, $2 = PATH prefix (the jq stub dir for
# the structural run, empty for the behavioural one), rest = launcher args.
RC=0
run() { # <label> <path-prefix> <args...>
  local label="$1" prefix="$2"; shift 2
  : > "$TMP/calls.log"; : > "$TMP/jq.log"; : > "$TMP/opencode.log"
  MOCK_CALL_LOG="$TMP/calls.log" MOCK_JQ_LOG="$TMP/jq.log" \
  MOCK_OPENCODE_LOG="$TMP/opencode.log" OPENCODE_BIN="$TMP/bin/opencode" \
  PATH="${prefix:+$prefix:}$TMP/bin:$PATH" \
    "$TMP/repo/scripts/next-batch.sh" "$@" > "$TMP/$label.out" 2>&1
  RC=$?
}

echo '== Issue #474: --dry-run selects from all pages in one global jq pass =='

# ── structural: what the script asks of gh and jq (no real jq needed) ────────
run structural "$TMP/stub" --dry-run 3
if [ "$RC" -eq 0 ]; then
  ok 'dry-run exits 0 under the mocked PATH'
else
  bad "dry-run exits 0 under the mocked PATH (got $RC)"
  sed -n '1,20p' "$TMP/structural.out"
fi

if grep -q -- '--paginate' "$TMP/calls.log"; then
  ok 'gh api is called with --paginate'
else
  bad 'gh api is called with --paginate'
  cat "$TMP/calls.log"
fi

if grep -q -- '--jq' "$TMP/calls.log"; then
  bad 'gh api is called without --jq (it would run per page)'
  cat "$TMP/calls.log"
else
  ok 'gh api is called without --jq (it would run per page)'
fi

if grep -qx -- '-sr' "$TMP/jq.log"; then
  ok 'jq runs in slurp+raw mode (-sr): one global pass, unquoted lines'
else
  bad 'jq runs in slurp+raw mode (-sr): one global pass, unquoted lines'
  cat "$TMP/jq.log"
fi

if grep -qF 'pull_request == null' "$TMP/jq.log"; then
  ok 'the filter excludes pull requests (pull_request == null)'
else
  bad 'the filter excludes pull requests (pull_request == null)'
  cat "$TMP/jq.log"
fi

if grep -qF 'index(' "$TMP/jq.log"; then
  ok 'the filter matches labels exactly (index)'
else
  bad 'the filter matches labels exactly (index)'
  cat "$TMP/jq.log"
fi

if grep -qF 'contains(' "$TMP/jq.log"; then
  bad 'the filter no longer uses substring matching (contains)'
  cat "$TMP/jq.log"
else
  ok 'the filter no longer uses substring matching (contains)'
fi

# ── behavioural: the real selection, only where jq exists ───────────────────
if command -v jq >/dev/null 2>&1; then
  run behaviour '' --dry-run 3
  if [ "$RC" -eq 0 ]; then
    ok 'dry-run exits 0 with the real jq'
  else
    bad "dry-run exits 0 with the real jq (got $RC)"
    sed -n '1,20p' "$TMP/behaviour.out"
  fi

  # The launcher also prints a header; issue lines are number<TAB>title<TAB>labels.
  TAB="$(printf '\t')"
  ISSUE_LINES="$(awk -F "$TAB" 'NF >= 3' "$TMP/behaviour.out")"
  line_count="$(printf '%s\n' "$ISSUE_LINES" | grep -c .)"
  numbers="$(printf '%s\n' "$ISSUE_LINES" | cut -f1 | paste -sd, -)"

  if [ "$line_count" -eq 3 ]; then
    ok '--dry-run 3 prints exactly 3 issue lines'
  else
    bad "--dry-run 3 prints exactly 3 issue lines (got $line_count)"
    sed -n '1,20p' "$TMP/behaviour.out"
  fi

  if [ "$numbers" = '28,29,30' ]; then
    ok 'the global order is 28,29,30 (page-2 highs before the page-1 low)'
  else
    bad "the global order is 28,29,30 (got '$numbers')"
    sed -n '1,20p' "$TMP/behaviour.out"
  fi

  never() { # <number> <why>
    if printf '%s\n' "$ISSUE_LINES" | cut -f1 | grep -qx -- "$1"; then
      bad "#$1 is never selected ($2)"
    else
      ok "#$1 is never selected ($2)"
    fi
  }
  never 99 'a pull request'
  never 98 'status:ready-for-qa, not status:ready'
  never 10 'page-1 low priority, outranked by three page-2 highs'
else
  skipped '--dry-run selection order (#28,29,30; no PR, no ready-for-qa) (jq not installed)'
fi

printf '\nharness: %d passed, %d failed, %d skipped\n' "$pass" "$fail" "$skip"
[ "$fail" -eq 0 ] || exit 1
