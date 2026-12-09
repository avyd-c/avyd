#!/usr/bin/env bash
#
# avyd manual update — pull + rebuild + restart without logging anyone out.
#
# The failure mode this exists for: an operator shipping a new version by hand
# (`git pull` + `docker compose up -d --build`) who improvises a destructive
# step in the middle — `down -v`, recreating a stateful container, dropping a
# volume. Losing redis-data logs out EVERYONE: refresh tokens live in Redis
# (`refresh:<userId>`, 7-day TTL) alongside session records, and the access
# token only lasts 15 minutes.
#
# What this script does, all asserted:
#   1. refuse a dirty tree (a build would ship uncommitted files no commit names)
#   2. record the stateful containers (postgres, redis) + the Redis key count
#   3. `git fetch` + `git pull --ff-only` on the current branch (never merges —
#      a diverged branch stops here for a human to reconcile)
#   4. hand over to ./scripts/deploy.sh (same preflight, same bounded health
#      wait, same four smoke checks — one specification, not two)
#   5. prove sessions survived: Redis key count did not collapse, and the
#      stateful containers were not recreated
#
# Idempotent: a second run pulls "Already up to date", rebuilds from cache,
# re-passes health/smoke, and reports the same preserved state.
#
#   ./scripts/update.sh [prod|dev]
#
# Exit codes: 0 = updated, healthy, smoke green, sessions preserved;
#             1 = any step failed (nothing was rolled back automatically);
#             2 = bad usage.
#
# Never runs `down -v`, `prune` or `volume rm`. `up -d --build` only recreates
# containers whose image or config changed — postgres/redis keep running unless
# their (pinned) image or config actually moved, and even then their data and
# sessions live on named volumes and survive.

set -euo pipefail

usage() {
  cat <<'EOF'
usage: update.sh [prod|dev]

  prod  (default)  the production stack: docker-compose.yml, project avyd
  dev              the development stack: docker-compose.dev.yml, project
                   avyd-dev (local testing only, never a deploy target)

Updates the checkout and the stack in five asserted steps:
  1. clean-tree guard
  2. record postgres/redis container ids + redis key count (dbsize)
  3. git fetch + git pull --ff-only (fails on a diverged branch — reconcile
     by hand, this script never merges)
  4. ./scripts/deploy.sh <target> (the full preflight/health/smoke report)
  5. sessions check: redis key count did not collapse to zero and the
     stateful containers report their before/after ids

Sessions survive because nothing here touches the named volumes (postgres-data,
redis-data, uploads-data): the only destructive commands in the repo —
down -v, prune, volume rm — are absent from this script by construction.
EOF
}

TARGET=prod
TARGET_SEEN=''
while [ "$#" -gt 0 ]; do
  arg="$1"
  shift
  case "$arg" in
    -h | --help)
      usage
      exit 0
      ;;
    prod | dev)
      if [ -n "$TARGET_SEEN" ]; then
        printf 'update.sh: only one target (prod|dev)\n' >&2
        usage >&2
        exit 2
      fi
      TARGET="$arg"
      TARGET_SEEN=1
      ;;
    *)
      printf 'update.sh: unknown argument: %s\n' "$arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done

ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd -- "$ROOT"

case "$TARGET" in
  prod) CFILE=docker-compose.yml ;;
  dev) CFILE=docker-compose.dev.yml ;;
esac

fail() {
  printf '\nFAIL: %s\n' "$1" >&2
  [ -n "${2:-}" ] && printf '      %s\n' "$2" >&2
  exit 1
}

printf '== avyd update ==\n'
printf 'root   : %s\n' "$ROOT"
printf 'target : %s (%s)\n' "$TARGET" "$CFILE"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" = HEAD ] && fail 'detached HEAD' \
  'Check out a branch first (e.g. main) — updating from a detached HEAD would build a commit nothing refers to. A CD-managed checkout is deliberately detached; use the Deploy workflow there.'
printf 'branch : %s (%s)\n' "$BRANCH" "$(git rev-parse --short HEAD)"

# ── 1. clean tree ───────────────────────────────────────────────────────────
# Unconditional (stricter than deploy.sh, which only warns on dev): a pull on
# top of uncommitted changes would carry them into the deployed state, so the
# update refuses rather than guessing what should be in the commit it builds.
if [ -n "$(git status --porcelain)" ]; then
  git status --porcelain
  fail 'the working tree is dirty' \
    'A build would ship uncommitted files with no way to name the deployed state. Commit or stash first.'
fi
printf 'tree   : clean\n'

# ── 2. record stateful state (read-only) ────────────────────────────────────
cid_of() {
  docker compose -f "$CFILE" ps -aq "$1" 2>/dev/null | head -n1 || true
}
POSTGRES_BEFORE="$(cid_of postgres)"
REDIS_BEFORE="$(cid_of redis)"
[ -n "$POSTGRES_BEFORE" ] || fail 'no postgres container found' \
  "docker compose -f $CFILE ps -aq postgres returned nothing — is the $TARGET stack running?"
[ -n "$REDIS_BEFORE" ] || fail 'no redis container found' \
  "docker compose -f $CFILE ps -aq redis returned nothing — is the $TARGET stack running?"
DBSIZE_BEFORE="$(docker compose -f "$CFILE" exec -T redis redis-cli dbsize 2>/dev/null | tr -d '\r' || true)"
printf 'before : postgres %s / redis %s / redis dbsize %s\n' \
  "${POSTGRES_BEFORE:0:12}" "${REDIS_BEFORE:0:12}" "${DBSIZE_BEFORE:-unknown}"

# ── 3. pull (fetch + ff-only — never merges) ────────────────────────────────
git fetch origin || fail 'git fetch failed' 'Network or remote issue — nothing was changed.'
BEFORE_SHA="$(git rev-parse --short HEAD)"
# Pull the upstream of the current branch when one exists; otherwise skip the
# pull (offline-safe). Never pulls an implicit branch: on an upstream-less
# branch (e.g. a fresh local branch) there is nothing safe to pull.
UPSTREAM="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)"
if [ -n "$UPSTREAM" ]; then
  git pull --ff-only || fail 'git pull --ff-only failed' \
    "The branch diverged from $UPSTREAM. Reconcile by hand (merge/rebase) — this script never merges."
else
  printf 'no upstream for this branch — skipping pull (offline-safe)\n'
fi
AFTER_SHA="$(git rev-parse --short HEAD)"
if [ "$BEFORE_SHA" = "$AFTER_SHA" ]; then
  printf 'pull   : already up to date (%s)\n' "$AFTER_SHA"
else
  printf 'pull   : %s -> %s\n' "$BEFORE_SHA" "$AFTER_SHA"
  git log --oneline "${BEFORE_SHA}..${AFTER_SHA}" | head -n 10
fi

# ── 4. deploy (the single health/smoke specification) ───────────────────────
printf '\n== handing over to deploy.sh ==\n'
"./scripts/deploy.sh" "$TARGET" || fail 'deploy.sh reported FAIL' \
  'Read its report above (health table + smoke rows), triage, then re-run this script or scripts/rollback.sh.'

# ── 5. sessions survived ────────────────────────────────────────────────────
printf '\n== sessions ==\n'
POSTGRES_AFTER="$(cid_of postgres)"
REDIS_AFTER="$(cid_of redis)"
DBSIZE_AFTER="$(docker compose -f "$CFILE" exec -T redis redis-cli dbsize 2>/dev/null | tr -d '\r' || true)"
printf 'after  : postgres %s / redis %s / redis dbsize %s\n' \
  "${POSTGRES_AFTER:0:12}" "${REDIS_AFTER:0:12}" "${DBSIZE_AFTER:-unknown}"
if [ "$POSTGRES_BEFORE" = "$POSTGRES_AFTER" ]; then
  printf 'postgres : preserved (same container)\n'
else
  printf 'postgres : recreated (data lives on the named volume — expected only when its image/config moved)\n'
fi
if [ "$REDIS_BEFORE" = "$REDIS_AFTER" ]; then
  printf 'redis  : preserved (same container)\n'
else
  printf 'redis  : recreated (sessions live on the named volume — checking key count below)\n'
fi
case "$DBSIZE_AFTER" in
  '' | *[!0-9]*)
    fail 'redis dbsize unreadable after the update' \
      "docker compose -f $CFILE exec -T redis redis-cli dbsize — sessions cannot be proven preserved."
    ;;
  0)
    # An empty Redis right after an update means every refresh token and
    # session record is gone — the exact logout-everyone failure this script
    # exists to prevent. (A stack that was already empty before the update
    # reports its before-count above; 0 -> 0 on a dev box is still PASS-worthy
    # only when the before count was also 0.)
    if [ "${DBSIZE_BEFORE:-unknown}" = '0' ]; then
      printf 'dbsize : 0 -> 0 (was already empty — nothing to lose)\n'
    else
      fail 'redis is empty after the update (dbsize 0)' \
        "Before: ${DBSIZE_BEFORE:-unknown}. Refresh tokens and sessions are gone — investigate before serving users."
    fi
    ;;
  *)
    printf 'dbsize : %s -> %s (sessions preserved, no logout)\n' \
      "${DBSIZE_BEFORE:-unknown}" "$DBSIZE_AFTER"
    # TTL expiry makes a strict equality check flaky, so a drop is a WARN,
    # not a FAIL — but a large unexplained drop deserves a human look.
    case "${DBSIZE_BEFORE:-unknown}" in
      '' | *[!0-9]*) ;;
      *)
        if [ "$DBSIZE_AFTER" -lt "$DBSIZE_BEFORE" ]; then
          printf 'WARN   : redis key count dropped %s -> %s; if no mass expiry was expected, investigate before trusting sessions.\n' \
            "$DBSIZE_BEFORE" "$DBSIZE_AFTER" >&2
        fi
        ;;
    esac
    ;;
esac

printf '\nRESULT: PASS (updated %s -> %s, smoke green, sessions preserved)\n' \
  "$BEFORE_SHA" "$AFTER_SHA"
