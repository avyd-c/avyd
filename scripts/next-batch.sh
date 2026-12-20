#!/usr/bin/env bash
#
# avyd batch runner — up to 3 ready issues per run, then one deploy.
#
# This script is the unattended entry point for `.opencode/command/next-batch.md`:
# it guards the run (clean tree, valid count, authenticated `gh`), optionally shows
# what would be picked (`--dry-run`, read-only, claims nothing), and otherwise hands
# the batch to a single OpenCode session that works the issues one by one and
# deploys once at the end on a server profile.
#
#   ./scripts/next-batch.sh [count] [--dry-run] [--auto] [-- <filter...>]
#   ./scripts/next-batch.sh 3
#   ./scripts/next-batch.sh 2 area:backend
#   ./scripts/next-batch.sh --dry-run
#   ./scripts/next-batch.sh 3 --auto -- area:backend
#
# Exit codes:
#   0  the batch session ran to completion (see its ledger for landed/skipped)
#   1  guard failure (dirty tree, gh unauthenticated, opencode run failed)
#   2  bad usage (count outside 1-3, unknown flag)
#
# Nothing here builds, deploys, or mutates containers: the only mutating step is
# the `opencode run` itself, which follows next-batch.md (merge into `main`
# only, then watch the CI/Deploy workflows; never deploy production by hand).
# `--dry-run` only reads (`git status`, `gh api`) and changes nothing.
#
# The batch cap is 3 (BATCH_MAX in next-batch.md). A larger backlog is worked
# through by running this script again, not by widening the batch.

set -euo pipefail

BATCH_MAX=3
COUNT="$BATCH_MAX"
DRY_RUN=0
AUTO=0
FILTER=""

usage() {
  cat <<'EOF'
usage: next-batch.sh [count] [--dry-run] [--auto] [-- <filter...>]

  count        1-3, default 3. How many ready issues to take this run.
               Anything above 3 is rejected: run again instead.
  <filter...>  passed through to /next-batch (issue number, keyword,
               or label like area:backend).
  --dry-run    list the next <count> ready issues (number, title, labels)
               without claiming, branching, or changing anything.
  --auto       forward --auto to `opencode run` (auto-approve permissions
               that are not explicitly denied). Without it the batch may
               stop on permission prompts (git push, docker up).
  -h, --help   print this text and exit.

Guards before any batch: clean tree, `gh` authenticated.

Examples:
  ./scripts/next-batch.sh
  ./scripts/next-batch.sh 2 area:backend
  ./scripts/next-batch.sh --dry-run
  ./scripts/next-batch.sh 3 --auto -- area:backend
EOF
}

# ── arguments ────────────────────────────────────────────────────────────────
# Parsed before anything else so bad usage costs nothing and claims nothing.

while [ "$#" -gt 0 ]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --auto) AUTO=1; shift ;;
    --) shift; FILTER="$*"; break ;;
    --*) echo "error: unknown flag $1" >&2; usage >&2; exit 2 ;;
    *)
      if [ "$FILTER" = "" ] && [ "$COUNT" = "$BATCH_MAX" ]; then
        case "$1" in
          ''|*[!0-9]*) FILTER="$1"; shift; FILTER="$FILTER $*"; break ;;
          *)
            if [ "$1" -ge 1 ] 2>/dev/null && [ "$1" -le "$BATCH_MAX" ]; then
              COUNT="$1"; shift
            else
              echo "error: count must be 1-$BATCH_MAX, got '$1'" >&2
              echo "hint: work the backlog with repeated runs, not a wider batch." >&2
              exit 2
            fi
            ;;
        esac
      else
        FILTER="$FILTER $1"; shift
      fi
      ;;
  esac
done
# Normalise whitespace in the filter.
FILTER="$(printf '%s' "$FILTER" | tr -s ' ' | sed 's/^ //;s/ $//')"

# ── repo root ────────────────────────────────────────────────────────────────
# The script lives in <root>/scripts, so the root is its parent. All git/gh
# commands run there regardless of the caller's cwd.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$ROOT"

# ── guards (read-only) ───────────────────────────────────────────────────────

if [ -n "$(git status --porcelain)" ]; then
  echo "error: working tree is not clean — commit or stash first:" >&2
  git status --porcelain >&2
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "error: gh is not authenticated (gh auth status failed)." >&2
  exit 1
fi

# ── selection query (same rule as issue-workflow SKILL §3) ───────────────────
# status:ready first, then priority high->medium->low, then size S->M, oldest
# first (issue number ascending). Labels are matched exactly (index), never by
# substring (contains), and pull requests are excluded: the issues endpoint
# returns both.
#
# `gh api --jq` runs the filter once per page, so a sort/slice inside it only
# ever sees one page of 100: past that, a ready issue on a later page can
# outrank one on the first page and still be dropped. So --jq is not used;
# instead every page is piped into `jq -sr`, which slurps them all into one array
# and makes a single global pass (add merges the pages back into one list). The
# /next-batch session applies the same rule before claiming.

next_ready() { # $1 = count
  gh api "repos/avyd-c/avyd/issues?state=open&per_page=100" \
    --paginate \
    | jq -sr --argjson count "$1" '
        (add // [])
        | map(select(.pull_request == null))
        | map(select(
            (.labels | map(.name) | index("status:ready")) != null
            and ((.labels | map(.name) | index("size:S")) != null
                 or (.labels | map(.name) | index("size:M")) != null)))
        | sort_by([
            (if (.labels | map(.name) | index("priority:high")) != null then 0
             elif (.labels | map(.name) | index("priority:medium")) != null then 1
             elif (.labels | map(.name) | index("priority:low")) != null then 2
             else 3 end),
            (if (.labels | map(.name) | index("size:S")) != null then 0
             elif (.labels | map(.name) | index("size:M")) != null then 1
             else 2 end),
            .number
          ])
        | .[:$count]
        | .[] | "\(.number)\t\(.title)\t\(.labels | map(.name) | join(","))"
      '
}

if [ "$DRY_RUN" -eq 1 ]; then
  echo "next $COUNT ready issue(s) (no claim, no changes):"
  if [ -n "$FILTER" ]; then
    echo "(note: filter '$FILTER' is applied by the batch session, not by --dry-run)"
  fi
  next_ready "$COUNT"
  exit 0
fi

# ── hand off to one batch session ────────────────────────────────────────────

OPENCODE_BIN="${OPENCODE_BIN:-/root/.opencode/bin/opencode}"
if ! command -v "$OPENCODE_BIN" >/dev/null 2>&1; then
  if command -v opencode >/dev/null 2>&1; then
    OPENCODE_BIN="opencode"
  else
    echo "error: opencode CLI not found ($OPENCODE_BIN missing, no opencode on PATH)." >&2
    exit 1
  fi
fi

MSG="/next-batch $COUNT"
if [ -n "$FILTER" ]; then
  MSG="$MSG $FILTER"
fi

echo "starting batch: count=$COUNT filter='${FILTER:-none}' (cap $BATCH_MAX)"
# No --agent: a batch needs gh, git, every package and the deploy, so it runs
# under the configured default agent (lead). `backend` is a backend-only subagent.
if [ "$AUTO" -eq 1 ]; then
  exec "$OPENCODE_BIN" run --auto "$MSG"
else
  exec "$OPENCODE_BIN" run "$MSG"
fi
