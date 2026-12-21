#!/usr/bin/env bash
#
# avyd update via a temporary proxy — pull + rebuild + restart.
#
# The failure mode this exists for: a server whose direct internet to
# github.com / docker hub / npm is blocked, so `git fetch` and
# `docker compose up -d --build` only succeed from behind a proxy.
# The proxy is needed ONLY for the duration of this run: the script
# exports it, proves it works, pulls the current branch through it,
# hands over to ./scripts/deploy.sh (same preflight, same bounded health
# wait, same smoke checks — one specification, not two), and then removes
# every variable it added, even when a step fails (trap on EXIT/INT/TERM).
#
# What this script does, all asserted:
#   1. require an explicit proxy (--proxy or PROXY_URL) and prove it works
#   2. export it for every child process (shell, git, docker, npm, curl)
#      with a no_proxy bypass for localhost and the compose network, and
#      arm the cleanup trap BEFORE anything that can fail
#   3. refuse a detached HEAD and refuse a dirty tree (a pull on top of
#      uncommitted changes would carry them into the deployed state)
#   4. `git fetch` + `git pull --ff-only` on the current branch through the
#      proxy (the exported environment, never a persistent `git config`
#      change — there is nothing global left to clean)
#   5. hand over to ./scripts/deploy.sh (inherits the exported proxy env,
#      so image pulls and `npm ci` inside the build see it via BuildKit's
#      predefined proxy ARGs; smoke curls bypass it via no_proxy)
#   6. remove the proxy on exit (restore previous values when there were
#      any, otherwise unset) and report the before/after commit
#
# There is NO default proxy: running without --proxy or PROXY_URL exits 2
# before any network or Docker call, so traffic is never silently routed
# through a third-party host chosen by this script.
#
# Idempotent: a second run uses the same supplied proxy, pulls "Already up
# to date", rebuilds from cache, re-passes health/smoke, and reports the
# same preserved state with a clean environment afterwards.
#
#   ./scripts/update-with-proxy.sh [prod|dev] --proxy URL
#   ./scripts/update-with-proxy.sh prod --proxy http://127.0.0.1:8080
#   ./scripts/update-with-proxy.sh dev --proxy http://127.0.0.1:8080
#
# Exit codes: 0 = proxy cleaned, updated, healthy, smoke green;
#             1 = any step failed (proxy still cleaned, nothing rolled back);
#             2 = bad usage.
#
# Never runs `down -v`, `prune` or `volume rm`. `up -d --build` (inside
# deploy.sh) only recreates containers whose image or config changed —
# postgres/redis keep running unless their (pinned) image or config actually
# moved, and even then their data and sessions live on named volumes.
# Never edits .env, a compose file or nginx.conf to make a step pass.

set -euo pipefail

# Hosts that must NEVER go through the proxy: the loopback smoke target,
# the compose service names on the internal `app` network, and the private
# ranges. Without this, deploy.sh smoke curls to 127.0.0.1 would be sent
# to the proxy and report FAIL on a healthy stack.
NO_PROXY_VALUE='localhost,127.0.0.1,::1,postgres,redis,backend,frontend,admin,nginx,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16'

usage() {
  cat <<'EOF'
usage: update-with-proxy.sh [prod|dev] --proxy URL

  prod  (default)  the production stack: docker-compose.yml, project avyd
  dev              the development stack: docker-compose.dev.yml, project
                   avyd-dev (local testing only, never a deploy target)

  --proxy URL      the proxy to use for this run; REQUIRED (there is no
                   default proxy). May be repeated; each value is tried in
                   order.

Updates the checkout and the stack through a temporary proxy:
  1. require an explicit proxy and prove it works (curl through it to github.com)
  2. export http_proxy/https_proxy (+ upper case + all_proxy) and a
     no_proxy bypass for localhost and the compose network
  3. clean-tree + branch guards, then git fetch + git pull --ff-only
     on the current branch through the proxy (no persistent git config)
  4. ./scripts/deploy.sh <target> (the full health/smoke report)
  5. remove every proxy variable this script added (trap, always runs)

The proxy never touches disk: no file under scripts/, no .env edit, no
`git config --global`, no /etc/environment change. `env | grep -i proxy`
after the run shows exactly what was there before the run.

Environment:
  PROXY_URL        single proxy URL; same effect as one --proxy flag.
                   Explicit --proxy flags win over PROXY_URL.
  PROXY_TIMEOUT    seconds per proxy probe (default 10).
  DEPLOY_TIMEOUT   forwarded to deploy.sh (default 420 there).

Exit codes: 0 = PASS, 1 = failure (proxy still removed), 2 = bad usage.
EOF
}

# ── arguments ──────────────────────────────────────────────────────────
# Parsed before anything else so bad usage costs nothing and touches
# neither the network nor Docker.

TARGET=prod
TARGET_SEEN=''
PROXY_ARGS=()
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
        printf 'update-with-proxy.sh: only one target (prod|dev)\n' >&2
        usage >&2
        exit 2
      fi
      TARGET="$arg"
      TARGET_SEEN=1
      ;;
    --proxy)
      if [ "$#" -eq 0 ]; then
        printf 'update-with-proxy.sh: --proxy needs a URL\n' >&2
        usage >&2
        exit 2
      fi
      PROXY_ARGS+=("$1")
      shift
      ;;
    --proxy=*)
      PROXY_ARGS+=("${arg#--proxy=}")
      ;;
    -*)
      printf 'update-with-proxy.sh: unknown flag: %s\n' "$arg" >&2
      usage >&2
      exit 2
      ;;
    *)
      printf 'update-with-proxy.sh: unknown argument: %s\n' "$arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done

PROXY_TIMEOUT="${PROXY_TIMEOUT:-10}"
case "$PROXY_TIMEOUT" in
  '' | *[!0-9]*)
    printf 'update-with-proxy.sh: PROXY_TIMEOUT must be a whole number of seconds, got: %s\n' \
      "$PROXY_TIMEOUT" >&2
    exit 2
    ;;
esac
if [ "$PROXY_TIMEOUT" -lt 1 ]; then
  printf 'update-with-proxy.sh: PROXY_TIMEOUT must be at least 1 second, got: %s\n' \
    "$PROXY_TIMEOUT" >&2
  exit 2
fi

# No silent fallback: the operator always names the proxy. This check runs
# before anything that touches the network, git or Docker.
if [ "${#PROXY_ARGS[@]}" -eq 0 ] && [ -z "${PROXY_URL:-}" ]; then
  printf 'update-with-proxy.sh: no proxy configured - pass --proxy URL or set PROXY_URL (there is no default proxy)\n' >&2
  usage >&2
  exit 2
fi

ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd -- "$ROOT"

case "$TARGET" in
  prod) CFILE=docker-compose.yml ;;
  dev)  CFILE=docker-compose.dev.yml ;;
esac

fail() {
  printf '\nFAIL: %s\n' "$1" >&2
  [ -n "${2:-}" ] && printf '      %s\n' "$2" >&2
  exit 1
}

# ── proxy cleanup (always runs) ────────────────────────────────────────
# Snapshot whatever was in the environment BEFORE this script exports
# anything, so cleanup restores rather than blindly unsets: a developer
# who already had a proxy keeps theirs, everyone else ends with none.
OLD_http_proxy="${http_proxy:-__UNSET__}"
OLD_https_proxy="${https_proxy:-__UNSET__}"
OLD_HTTP_PROXY="${HTTP_PROXY:-__UNSET__}"
OLD_HTTPS_PROXY="${HTTPS_PROXY:-__UNSET__}"
OLD_all_proxy="${all_proxy:-__UNSET__}"
OLD_ALL_PROXY="${ALL_PROXY:-__UNSET__}"
OLD_no_proxy="${no_proxy:-__UNSET__}"
OLD_NO_PROXY="${NO_PROXY:-__UNSET__}"
OLD_GIT_HTTP_PROXY="${GIT_HTTP_PROXY:-__UNSET__}"
OLD_GIT_HTTPS_PROXY="${GIT_HTTPS_PROXY:-__UNSET__}"

restore_one() { # <NAME> <OLD_VALUE-or-__UNSET__>
  if [ "$2" = '__UNSET__' ]; then
    unset "$1" || true
  else
    printf -v "$1" '%s' "$2"
    export "$1"
  fi
}

cleanup_proxy() {
  restore_one http_proxy "$OLD_http_proxy"
  restore_one https_proxy "$OLD_https_proxy"
  restore_one HTTP_PROXY "$OLD_HTTP_PROXY"
  restore_one HTTPS_PROXY "$OLD_HTTPS_PROXY"
  restore_one all_proxy "$OLD_all_proxy"
  restore_one ALL_PROXY "$OLD_ALL_PROXY"
  restore_one no_proxy "$OLD_no_proxy"
  restore_one NO_PROXY "$OLD_NO_PROXY"
  restore_one GIT_HTTP_PROXY "$OLD_GIT_HTTP_PROXY"
  restore_one GIT_HTTPS_PROXY "$OLD_GIT_HTTPS_PROXY"
}
trap cleanup_proxy EXIT INT TERM

printf '== avyd update-with-proxy ==\n'
printf 'root   : %s\n' "$ROOT"
printf 'target : %s (%s)\n' "$TARGET" "$CFILE"

# ── 1. prove the operator-supplied proxy works before any real work ───

# Proxies may embed user:password. Redact the userinfo before a URL is
# printed: terminal scrollback and CI logs must never hold a credential.
redact_proxy() {
  printf '%s' "$1" | sed -E 's#(://)[^@/]+@#\1***@#'
}

CANDIDATES=()
if [ "${#PROXY_ARGS[@]}" -gt 0 ]; then
  CANDIDATES=("${PROXY_ARGS[@]}")
else
  CANDIDATES=("$PROXY_URL")
fi

command -v curl >/dev/null 2>&1 || fail 'curl is not installed' \
  'The proxy probe and the deploy.sh smoke test both need curl. Install it and re-run.'

ACTIVE_PROXY=''
REDACTED=()
for p in "${CANDIDATES[@]}"; do
  REDACTED+=("$(redact_proxy "$p")")
  case "$p" in
    http://* | https://*)
      ;;
    *)
      printf 'skipping invalid proxy URL (must start with http:// or https://): %s\n' "$(redact_proxy "$p")" >&2
      continue
      ;;
  esac
  printf 'probing proxy: %s ... ' "$(redact_proxy "$p")"
  # A 200 from github.com through the proxy proves TCP + HTTP CONNECT work.
  # Kept short by PROXY_TIMEOUT so a dead proxy fails quickly.
  # --noproxy '' overrides any ambient NO_PROXY/no_proxy for this one call:
  # without it curl skips the proxy for a host the caller already bypasses,
  # so a dead proxy would be reported ok (#509). The no_proxy exported for
  # the rest of the run is unchanged.
  if curl -x "$p" --noproxy '' --max-time "$PROXY_TIMEOUT" -fsS -o /dev/null https://github.com 2>/dev/null; then
    printf 'ok\n'
    ACTIVE_PROXY="$p"
    break
  else
    printf 'unreachable\n'
  fi
done
[ -n "$ACTIVE_PROXY" ] || fail 'no proxy was reachable' \
  "Tried: ${REDACTED[*]}. Check the host:port lines and that this machine may open them."

# Export for EVERY child process: git, docker CLI, BuildKit image pulls and
# `npm ci` RUN steps (predefined proxy ARGs), and curl. Upper case matters:
# curl honours lower case, many npm/docker helpers read upper case.
export http_proxy="$ACTIVE_PROXY"
export https_proxy="$ACTIVE_PROXY"
export HTTP_PROXY="$ACTIVE_PROXY"
export HTTPS_PROXY="$ACTIVE_PROXY"
export all_proxy="$ACTIVE_PROXY"
export ALL_PROXY="$ACTIVE_PROXY"
export no_proxy="$NO_PROXY_VALUE"
export NO_PROXY="$NO_PROXY_VALUE"
printf 'proxy  : %s (exported for this run only)\n' "$(redact_proxy "$ACTIVE_PROXY")"
printf 'no_proxy: %s\n' "$NO_PROXY_VALUE"

# ── 2. branch + tree guards (read-only, before any mutation) ──────────
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" = HEAD ] && fail 'detached HEAD' \
  'Check out a branch first (e.g. main) — updating from a detached HEAD would build a commit nothing refers to. A CD-managed checkout is deliberately detached; use the Deploy workflow there.'
printf 'branch : %s (%s)\n' "$BRANCH" "$(git rev-parse --short HEAD)"

if [ -n "$(git status --porcelain)" ]; then
  git status --porcelain
  fail 'the working tree is dirty' \
    'A pull on top of uncommitted changes would carry them into the deployed state. Commit or stash first.'
fi
printf 'tree   : clean\n'

# ── 3. pull the current branch THROUGH the proxy ───────────────────────
# The exported http_proxy/https_proxy are already scoped to this run (the
# trap above restores the environment on exit): no per-command `git -c`
# config is needed, and `git config --global http.proxy` would persist past
# the run and is banned here.
git fetch origin \
  || fail 'git fetch failed through the proxy' \
    "Proxy $(redact_proxy "$ACTIVE_PROXY") could not reach the remote. Nothing was changed; the proxy env is already scheduled for removal on exit."
BEFORE_SHA="$(git rev-parse --short HEAD)"
UPSTREAM="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)"
if [ -n "$UPSTREAM" ]; then
  git pull --ff-only \
    || fail 'git pull --ff-only failed' \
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

# ── 4. build + up (the single health/smoke specification) ──────────────
# deploy.sh inherits the exported proxy env (pulls + npm builds go through
# it) and inherits no_proxy (its 127.0.0.1 smoke curls bypass it).
printf '\n== handing over to deploy.sh ==\n'
"./scripts/deploy.sh" "$TARGET" || fail 'deploy.sh reported FAIL' \
  'Read its report above (health table + smoke rows), triage, then re-run this script or scripts/rollback.sh.'

# ── 5. explicit removal + proof (the trap repeats this on every exit) ─
cleanup_proxy
trap - EXIT INT TERM

# Compare against the pre-run snapshot rather than asserting that every
# proxy variable is absent: a host that already exported a proxy must get
# it back (restore_one above), not be reported as a leak. Each OLD_* is
# either __UNSET__ (the variable must be absent) or the exact value that
# must be back in place.
MISMATCHED=''
check_one() { # <NAME> <OLD_VALUE-or-__UNSET__>
  local name="$1" want="$2" now
  now="${!name:-__UNSET__}"
  if [ "$now" != "$want" ]; then
    MISMATCHED="${MISMATCHED:+$MISMATCHED, }$name"
  fi
}
check_one http_proxy "$OLD_http_proxy"
check_one https_proxy "$OLD_https_proxy"
check_one HTTP_PROXY "$OLD_HTTP_PROXY"
check_one HTTPS_PROXY "$OLD_HTTPS_PROXY"
check_one all_proxy "$OLD_all_proxy"
check_one ALL_PROXY "$OLD_ALL_PROXY"
check_one no_proxy "$OLD_no_proxy"
check_one NO_PROXY "$OLD_NO_PROXY"
check_one GIT_HTTP_PROXY "$OLD_GIT_HTTP_PROXY"
check_one GIT_HTTPS_PROXY "$OLD_GIT_HTTPS_PROXY"
if [ -n "$MISMATCHED" ]; then
  fail 'proxy environment does not match the pre-run state' \
    "Differing variables: $MISMATCHED. This is a script bug: report the \`env | grep -i proxy\` output above."
fi
printf '\nproxy  : environment matches the pre-run state\n'

printf '\nRESULT: PASS (proxy cleaned up, %s -> %s, smoke green)\n' \
  "$BEFORE_SHA" "$AFTER_SHA"
