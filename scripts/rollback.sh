#!/usr/bin/env bash
#
# avyd rollback — put the previous known-good commit back, one command.
#
# The rollback half of the runbook in .opencode/skills/deploy/SKILL.md (§6) was a
# hand-typed `git checkout -B` plus the same `up -d --build`, health wait and smoke
# test as the deploy. This script is that sequence, transcribed and assertive.
#
# The preflight, compose file list (including the opt-in TLS overlay), up,
# health-wait, nginx reload, smoke-test and report code is deliberately a
# verbatim copy of scripts/deploy.sh rather than a shared library: these two
# scripts are the only things allowed to mutate a server, and a rollback must
# keep working when the deploy path is being changed. The copy is cheap; a
# divergence between "deploy it" and "undo it" is not.
#
#   ./scripts/rollback.sh [prod|dev] [<good-sha>]
#   ./scripts/rollback.sh prod                  # target HEAD~1
#   ./scripts/rollback.sh prod 0e0d320          # target that commit
#
# Exit codes:
#   0  health bounded and green, and all four smoke assertions held
#   1  preflight failure, unresolvable target, dirty tree, health deadline, or a
#      failed assertion
#   2  bad usage, or DEPLOY_TIMEOUT that is not a positive whole number
#
# Commit-based, not image-based. It does not tag or restore images: that would
# need `image:` keys added to docker-compose.yml on a live server. It checks out
# the good commit on a named branch and rebuilds from source.
#
#   * never a history-rewriting reset — it would discard whatever is in the tree
#   * never a detached HEAD — `checkout -B` always names a branch
#   * never over a dirty tree — it stops and asks, because `checkout -B` would
#     otherwise carry the uncommitted changes onto the rollback branch
#
# Nothing here deletes, stops or replaces anything beyond what `up -d --build`
# already does to containers. The three named volumes — postgres-data, redis-data,
# uploads-data — are never touched, so the worst a bug in this script can do is
# fail a rollback, never destroy state. There is no recovery step on failure: the
# script prints the report and the one log command a human should run next, and
# leaves the next decision to the operator.
#
# A code rollback does not undo data: `prisma migrate deploy` IS the migration
# runner (it runs at container boot) and Prisma migrations are forward-only. If
# the bad deploy changed the schema this can restore old code over data the old
# code cannot read; a real data restore comes from the backup runbook. Say so;
# do not report a clean recovery.
#
# The environment profile (skill §2) is still the operator's call and is NOT
# enforced here — this script only prints what it can see, so the report says
# whether DEPLOY_PROFILE was set and which directory it rolled back. Production
# needs an explicit human confirmation first; this script records the target in
# its output and does not prompt, so a human reads that block before it acts.

set -euo pipefail

# Never read the caller's stdin (#287). Compose attaches stdin to the container
# for `up` and `exec`, and the Deploy workflow calls this script from a
# `bash -s` heredoc: a child that drains stdin swallows the rest of that script.
# The rollback needs no input, so detach once for every child.
exec </dev/null

usage() {
  cat <<'EOF'
usage: rollback.sh [prod|dev] [<good-sha>]

  prod  (default)  the production stack: docker-compose.yml, project avyd;
                   with NGINX_CONF_FILE=nginx-tls.conf in the shell or .env
                   also docker-compose.tls.yml (the opt-in 443 host port)
  dev              the development stack: docker-compose.dev.yml, project
                   avyd-dev (HTTP only)

  <good-sha>       the commit to go back to. Omitted means HEAD~1 — the commit
                   before the one currently checked out.

Options:
  -h, --help       print this text and exit

Rolls back in six steps, all asserted:
  1. preflight   — required secrets (prod only), a valid compose config, the
                   baked NEXT_PUBLIC_API_URL, exactly one running stack, and a
                   clean tree (required for both targets here, see below)
  2. name the target — prints the bad commit, the good one, and the branch it
                   will be checked out on, then `git checkout -B rollback/<sha>`
  3. up -d --build on the checked-out good commit
  4. a health wait bounded by DEPLOY_TIMEOUT, failing at the deadline
  5. the Nginx template is compared with the running container: a drift
                   force-recreates Nginx and waits for health (#469), an equal
                   template goes through nginx -t then nginx -s reload, so a
                   rollback that only changed bind-mounted Nginx files actually
                   takes effect (#251); skipped when Nginx is not running yet
  6. six smoke checks through the published Nginx port, with the port resolved
                   from Docker and never from a shell variable

Then it prints the report block: profile, stack, commit, per-service health,
smoke results, PASS or FAIL.

Unlike the deploy, a dirty tree is fatal for the dev target too: the checkout
would carry the uncommitted changes onto the rollback branch or refuse, so
rollback stops rather than guessing what should be in the commit it builds.

`dev` is for local testing only and is never a rollback target: it uses the dev
compose file with inline dev-only credentials and interpolates only DEV_* names
with safe defaults, so no value from the root .env can reach it. Note it is started detached
(`up -d --build`) rather than in the foreground, because the health wait and the
smoke test below need to run while the stack serves.

Environment:
  DEPLOY_TIMEOUT  seconds to wait for health before FAILING (default 420). The
                  production healthcheck start periods alone are 30s (backend),
                  60s (frontend) and 15s (nginx), so a cold build plus first
                  boot legitimately exceeds two minutes. Expiring the budget is
                  a failure to triage, not a reason to wait longer.

Exit codes: 0 = PASS, 1 = failure (see the report), 2 = bad usage.
EOF
}

# ── arguments ────────────────────────────────────────────────────────────────
# Parsed before anything else so a typo costs nothing and contacts no Docker:
# a mistyped sha must not be able to start a stack.

TARGET=prod
GOOD_SHA=''
positional=0
for arg in "$@"; do
  case "$arg" in
    -h | --help)
      usage
      exit 0
      ;;
    -*)
      printf 'rollback.sh: unknown argument: %s\n' "$arg" >&2
      usage >&2
      exit 2
      ;;
    *)
      positional=$((positional + 1))
      case "$positional" in
        1)
          # Position 1 is the target, strictly prod or dev. Accepting anything
          # else here would mean `rollback.sh <sha>` silently deployed to prod —
          # so an unrecognised first argument is a usage error, never a sha.
          case "$arg" in
            prod | dev) TARGET="$arg" ;;
            *)
              printf 'rollback.sh: unknown target: %s\n' "$arg" >&2
              usage >&2
              exit 2
              ;;
          esac
          ;;
        2)
          GOOD_SHA="$arg"
          ;;
        *)
          printf 'rollback.sh: unexpected extra argument: %s\n' "$arg" >&2
          usage >&2
          exit 2
          ;;
      esac
      ;;
  esac
done

DEPLOY_TIMEOUT="${DEPLOY_TIMEOUT:-420}"
case "$DEPLOY_TIMEOUT" in
  '' | *[!0-9]*)
    printf 'rollback.sh: DEPLOY_TIMEOUT must be a whole number of seconds, got: %s\n' \
      "$DEPLOY_TIMEOUT" >&2
    exit 2
    ;;
esac
if [ "$DEPLOY_TIMEOUT" -lt 1 ]; then
  printf 'rollback.sh: DEPLOY_TIMEOUT must be at least 1 second, got: %s\n' \
    "$DEPLOY_TIMEOUT" >&2
  exit 2
fi

# ROOT from the script's own location, so the deploy works from any directory —
# compose and git are both resolved relative to it.
ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd -- "$ROOT"

# A rollback checks out the good commit below, BEFORE the smoke walk.
# smoke-assets.sh belongs to THIS (newer) tree: once the checkout swaps the
# working tree it is gone, so keep a private copy made now. Without it the
# rollback dies at its first asset check with "No such file or directory"
# (production #48 follow-up).
ASSET_SMOKE_HELPER="$(mktemp "${TMPDIR:-/tmp}/avyd-smoke-assets.XXXXXX")"
cp -- "$ROOT/scripts/smoke-assets.sh" "$ASSET_SMOKE_HELPER"
chmod +x "$ASSET_SMOKE_HELPER"
trap 'rm -f -- "$ASSET_SMOKE_HELPER"' EXIT

case "$TARGET" in
  prod) CFILE=docker-compose.yml ;;
  dev)  CFILE=docker-compose.dev.yml ;;
esac

# ── helpers ─────────────────────────────────────────────────────────────────

env_value() {
  # Last value of $1 in .env, unquoted exactly like Docker Compose; the
  # canonical implementation lives in preflight.sh.
  { grep -E "^$1=" .env 2>/dev/null || true; } | tail -n1 | cut -d= -f2- | \
    sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' \
        -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'\$//" \
        -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

# One list for every compose invocation in this script, built exactly as
# deploy.sh builds it (#340). The TLS overlay only adds the 443 host mapping
# (#214), so it is opt-in: a production rollback uses it only when
# NGINX_CONF_FILE selects the TLS template. The dev stack stays HTTP-only and
# never gets the overlay.
#
# This is a copy, not a shared function, for the reason in the header: a
# rollback must keep working while the deploy path is being changed. Keep the
# two selections identical when either is edited.
COMPOSE_FILES=(-f "$CFILE")
# Names the host template file the nginx section compares (#469).
NGINX_TEMPLATE_FILE=nginx/nginx.conf
if [ "$TARGET" = prod ]; then
  # #508: mirror deploy.sh exactly, shell value first and .env second. The
  # exported variable is the documented deploy interface, and reading only
  # .env let a rollback drop the TLS overlay while its HTTP smoke still
  # passed. This stays a copy (see the header), so keep both in step.
  nginx_conf_file="${NGINX_CONF_FILE:-}"
  if [ -z "$nginx_conf_file" ] && [ -f .env ]; then
    nginx_conf_file="$(env_value NGINX_CONF_FILE)"
  fi
  if [ "$nginx_conf_file" = nginx-tls.conf ]; then
    COMPOSE_FILES+=(-f docker-compose.tls.yml)
    NGINX_TEMPLATE_FILE=nginx/nginx-tls.conf
  fi
fi
COMPOSE_DISPLAY="${COMPOSE_FILES[*]}"

# The two project names, taken from each compose file's `name:` key. Only nginx
# publishes a host port in either stack and both publish 8080 by default
# (NGINX_PORT in prod, DEV_NGINX_PORT in dev), so
# the two projects cannot be up at the same time (skill §3c).
PROD_PROJECT=avyd
DEV_PROJECT=avyd-dev

# Every request carries this, so a hung backend can never hold the script past
# the health deadline.
CURL_MAX_TIME=10

# One-shot services in docker-compose.yml do their job and exit; they can never
# be `running healthy`. Their exit status is asserted separately with
# `docker compose wait` instead of the liveness poll below. The name is only
# skipped when it is actually in this project's service list, so a stack
# without the storage profile is unaffected.
ONE_SHOT_SVCS='minio-init'

# ── report state ─────────────────────────────────────────────────────────────
# Accumulated as the steps pass, so the report prints real values even when a
# step aborts halfway. Nothing here is a secret; nothing here is ever written.

PREFLIGHT_SECRETS='not run'
PREFLIGHT_CONFIG='not run'
PREFLIGHT_STACK='not run'
PREFLIGHT_TREE='not run'
COMMIT_SHA='unknown'
COMMIT_LOG='unknown'
HEALTH_TABLE=''
SMOKE_TABLE=''
CAUSE='unknown'

add_line() { # <table variable> <line> — append one line, no temp file, no eval
  local table="$1" line="$2"
  printf -v "$table" '%s' "${!table}${!table:+$'\n'}${line}"
}

print_report() {
  printf '\n'
  printf 'DEPLOY PROFILE : DEPLOY_PROFILE=%s PWD=%s\n' "${DEPLOY_PROFILE:-<unset>}" "$PWD"
  printf 'STACK          : %s -> %s\n' "$TARGET" "$COMPOSE_DISPLAY"
  printf 'COMMIT         : %s (%s)\n' "$COMMIT_SHA" "$COMMIT_LOG"
  printf 'PREFLIGHT      : secrets %s; compose config %s; only-one-stack %s; tree %s\n' \
    "$PREFLIGHT_SECRETS" "$PREFLIGHT_CONFIG" "$PREFLIGHT_STACK" "$PREFLIGHT_TREE"
  printf 'HEALTH\n'
  if [ -n "$HEALTH_TABLE" ]; then
    printf '%s\n' "$HEALTH_TABLE"
  else
    printf '  (not run — aborted before the health wait)\n'
  fi
  printf 'SMOKE\n'
  if [ -n "$SMOKE_TABLE" ]; then
    printf '%s\n' "$SMOKE_TABLE"
  else
    printf '  (not run — aborted before the smoke test)\n'
  fi
  printf 'RESULT          : %s\n' "$1"
}

fail() { # <cause category> [detail]
  CAUSE="$1"
  printf '\nFAIL: %s\n' "$1" >&2
  if [ -n "${2:-}" ]; then
    printf '      %s\n' "$2" >&2
  fi
  print_report FAIL
  printf '\ntriage: %s\n' "$CAUSE" >&2
  printf '  next: docker compose %s logs --tail=50 %s\n' \
    "$COMPOSE_DISPLAY" "${LOGS_SERVICE:-backend}" >&2
  printf '  no automatic recovery was attempted, and this script does not undo a\n' >&2
  printf '  rollback by itself: read that log, then pick a known-good commit and run\n' >&2
  printf '  scripts/rollback.sh again with an explicit <good-sha>.\n' >&2
  exit 1
}

body_shape() { # a short label for what came back, so a failed assertion says why
  case "$1" in
    *'"success"'* | *'"statusCode"'*) printf 'json envelope' ;;
    *'<html'* | *'<!DOCTYPE'*) printf 'html' ;;
    '') printf 'empty' ;;
    *) printf 'unrecognised (%.60s)' "$1" ;;
  esac
}

project_list() { # read-only, by container label; see the comment in the preflight
  docker ps --filter "label=com.docker.compose.project=$1" \
    --format '{{.Names}} {{.Status}}' 2>/dev/null || true
}

count_lines() {
  if [ -z "$1" ]; then printf '0\n'; else printf '%s\n' "$1" | grep -c ''; fi
}

printf '== avyd rollback ==\n'
printf 'root   : %s\n' "$ROOT"
printf 'target : %s (%s)\n' "$TARGET" "$COMPOSE_DISPLAY"
printf 'timeout: %ss\n' "$DEPLOY_TIMEOUT"

# ── preflight (skill §3) ─────────────────────────────────────────────────────
# Everything below is read-only, and it runs before any command that mutates
# container or image state, so a misconfigured host fails here instead of
# half-way through a build.

printf '\n== preflight ==\n'

# §3a — production only. The dev stack interpolates only DEV_* names with safe
# committed defaults (and optionally docker-compose.dev.env via --env-file), so
# no value from the production root .env can reach it; running the prod check
# against the dev stack would report seven MISSING names for a stack that is
# configured correctly.
if [ "$TARGET" = prod ]; then
  if preflight_out="$("$ROOT/scripts/preflight.sh" 2>&1)"; then
    printf '%s\n' "$preflight_out"
    PREFLIGHT_SECRETS='ok'
  else
    printf '%s\n' "$preflight_out" >&2
    PREFLIGHT_SECRETS='missing (see above)'
    fail 'required secrets missing, empty or still .env.sample placeholders' \
      'scripts/preflight.sh lists every unusable name at once. Fill them all in: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET sign the auth tokens, so the sample placeholders are an auth bypass on a stack that looks healthy.'
  fi
else
  PREFLIGHT_SECRETS='skipped (dev uses DEV_* only, not the root .env)'
  printf 'skipped: scripts/preflight.sh — %s\n' \
    'docker-compose.dev.yml interpolates only DEV_* names with safe defaults; no value from the root .env is used'
fi

# §3a, second half — Compose is the authority on the `:?` set and validates
# without printing a value. An invalid config would otherwise surface as an
# opaque build error after minutes of waiting.
if docker compose "${COMPOSE_FILES[@]}" config --quiet; then
  PREFLIGHT_CONFIG='valid'
  printf 'compose config: valid (%s)\n' "$COMPOSE_DISPLAY"
else
  PREFLIGHT_CONFIG='invalid'
  fail "docker compose $COMPOSE_DISPLAY config --quiet exited non-zero" \
    'A `:?` secret is missing from the root .env, the compose file has a syntax error, or this checkout has no .env. Nothing was started.'
fi

# §3b — report the build arg, never edit it. It is baked into the bundle at
# image build time, so a wrong value produces a stack that looks perfect while
# every browser request goes nowhere. Behind Nginx it must be the relative /api.
if [ "$TARGET" = prod ]; then
  grep -E '^NEXT_PUBLIC_API_URL=' .env || printf 'NEXT_PUBLIC_API_URL unset -> compose default /api (correct behind Nginx)\n'
else
  printf 'NEXT_PUBLIC_API_URL: set to /api by %s (no value from the root .env is used)\n' "$CFILE"
fi

# §3c — exactly one project may be running. `docker ps --filter label=…` reads
# container labels and never parses a compose file; `docker compose ps` would
# parse docker-compose.yml and abort with `JWT_ACCESS_SECRET is required in root
# .env` on a host where production is simply not configured (skill §2), which is
# evidence, not an error to escalate.
prod_list="$(project_list "$PROD_PROJECT")"
dev_list="$(project_list "$DEV_PROJECT")"
prod_count="$(count_lines "$prod_list")"
dev_count="$(count_lines "$dev_list")"
[ "$prod_count" -eq 0 ] || printf '%s\n' "$prod_list"
[ "$dev_count" -eq 0 ] || printf '%s\n' "$dev_list"
printf 'running containers: %s=%s  %s=%s\n' \
  "$PROD_PROJECT" "$prod_count" "$DEV_PROJECT" "$dev_count"
if [ "$prod_count" -ne 0 ] && [ "$dev_count" -ne 0 ]; then
  PREFLIGHT_STACK='no (both running)'
  fail 'both compose projects are running on this host' \
    "$PROD_PROJECT ($prod_count) and $DEV_PROJECT ($dev_count) both publish port 8080 by default. Stop one yourself — this script stops neither, and changing the port in .env to dodge the clash would silently move the published port for everyone."
fi
PREFLIGHT_STACK='yes'

# §3d — a dirty tree is fatal here for BOTH targets, where the deploy only stops
# on prod. A rollback checks out a different commit, and `git checkout -B` over
# uncommitted changes either carries them onto the rollback branch — so the
# "known-good" build is not the known-good commit — or refuses outright. Stopping
# is the only safe reading of a dirty tree during a rollback.
tree_state="$(git status --porcelain)"
if [ -n "$tree_state" ]; then
  printf '%s\n' "$tree_state"
  PREFLIGHT_TREE='dirty'
  fail 'the working tree is dirty' \
    'A rollback checks out a different commit, and git checkout -B over uncommitted changes would either carry them onto the rollback branch or refuse. Commit them, stash them, or roll back from a clean checkout — this script will not choose for you.'
fi
PREFLIGHT_TREE='clean'

# ── name the target (skill §6 step 1) ────────────────────────────────────────
# Resolved and printed BEFORE the checkout, so the operator's transcript names the
# commit the stack is about to serve. Production needs an explicit human
# confirmation before this runs; this script records the target and does not
# prompt, so nothing happens without that decision being made deliberately.

printf '\n== rollback target ==\n'
git log --oneline -5

bad_sha="$(git rev-parse --short HEAD)"
bad_log="$(git log --oneline -1)"

if [ -n "$GOOD_SHA" ]; then
  # Resolve through rev-parse so a tag, branch or full sha all work, and a typo
  # fails here instead of at the checkout.
  if good_full="$(git rev-parse --verify --quiet "${GOOD_SHA}^{commit}" 2>/dev/null)"; then
    :
  else
    good_full=''
  fi
  if [ -z "$good_full" ]; then
    fail "the requested good commit does not resolve: $GOOD_SHA" \
      'It is not in this repository. Pass a commit this checkout knows, or omit the argument to roll back to HEAD~1.'
  fi
else
  good_full="$(git rev-parse --short 'HEAD~1' 2>/dev/null)" || good_full=''
  if [ -z "$good_full" ]; then
    fail 'this checkout has no commit before HEAD' \
      'Omit the sha to roll back to HEAD~1, or pass a commit sha explicitly.'
  fi
fi

good_short="$(git rev-parse --short "$good_full")"
good_log="$(git log --oneline -1 "$good_full")"
ROLLBACK_BRANCH="rollback/$good_short"

printf 'current (bad) : %s (%s)\n' "$bad_sha" "$bad_log"
printf 'target  (good) : %s (%s)\n' "$good_short" "$good_log"
printf 'branch to create: %s\n' "$ROLLBACK_BRANCH"
printf 'data note: a code rollback does not undo data. prisma migrate deploy runs at\n'
printf '           boot but migrations are forward-only; confirm the schema before\n'
printf '           trusting this recovery (real data restore: backup-restore.md).\n'

# `checkout -B <branch> <sha>` is what guarantees the post-rollback state is
# never a detached HEAD: git names a branch and points it at the good commit, so
# the deployed commit stays referable afterwards. It is also not a
# history-rewriting reset, so nothing in the tree is discarded — and the tree was
# checked clean above, which is what makes `checkout -B` safe here at all.
if git checkout -B "$ROLLBACK_BRANCH" "$good_full"; then
  :
else
  fail "could not check out $good_short on $ROLLBACK_BRANCH" \
    'Nothing was started. Read the git error above: the working tree may have changed since it was checked.'
fi

COMMIT_SHA="$(git rev-parse --short HEAD)"
COMMIT_LOG="$(git log --oneline -1)"
printf 'checked out: %s (%s)\n' "$COMMIT_SHA" "$COMMIT_LOG"

# ── up (skill §4 step 2) ─────────────────────────────────────────────────────

# Object storage is opt-in: the minio/minio-init services carry the `storage`
# profile, so a local-driver stack never pulls their images (a bad minio tag
# must not break a rollback that does not use S3). Enable the profile only when
# this rollback actually stores bytes in S3. This is the same block deploy.sh
# uses, so `config --services`, `up` and the health wait see the same services
# on a rollback as they did on the deploy.
#
# Only the production stack reads the root .env for that decision (#344). The
# dev stack interpolates DEV_* names only (docker-compose.dev.yml header), so
# a root .env with STORAGE_DRIVER=s3 must never start MinIO on dev: dev reads
# DEV_STORAGE_DRIVER from the shell or docker-compose.dev.env, and
# docker-compose.dev.yml defaults it to local.
STORAGE_S3=0
if [ "$TARGET" = prod ]; then
  if [ "$(env_value STORAGE_DRIVER)" = s3 ]; then
    STORAGE_S3=1
  fi
else
  DEV_DRIVER="${DEV_STORAGE_DRIVER:-}"
  if [ -z "$DEV_DRIVER" ] && [ -f docker-compose.dev.env ]; then
    DEV_DRIVER="$(sed -n 's/^DEV_STORAGE_DRIVER=//p' docker-compose.dev.env \
      | tr -d '\r' | tail -n 1)"
    case "$DEV_DRIVER" in
      \"*\" | \'*\') DEV_DRIVER="${DEV_DRIVER:1:${#DEV_DRIVER}-2}" ;;
    esac
  fi
  DEV_DRIVER="${DEV_DRIVER:-local}"
  # Compose must interpolate exactly the driver this script decided on. The
  # scripts never pass docker-compose.dev.env to Compose, so a value that
  # exists only in that file would otherwise make the script say s3 while the
  # stack stays local (and a shell value would still win, as it was read first).
  export DEV_STORAGE_DRIVER="$DEV_DRIVER"
  if [ "$DEV_DRIVER" = s3 ]; then
    STORAGE_S3=1
  fi
fi
if [ "$STORAGE_S3" = 1 ]; then
  export COMPOSE_PROFILES=storage
  if [ "$TARGET" = prod ]; then
    printf 'profile: storage (STORAGE_DRIVER=s3 in .env)\n'
  else
    printf 'profile: storage (DEV_STORAGE_DRIVER=s3)\n'
  fi
fi

printf '\n== up ==\n'
if docker compose "${COMPOSE_FILES[@]}" up -d --build --remove-orphans; then
  printf 'up: containers created\n'
else
  LOGS_SERVICE=backend
  fail 'up -d --build failed' \
    'An image build or a container creation failed; the build output above names the service. The bad commit is still on its own branch, so no history was lost.'
fi

# ── health (skill §4 step 3) ─────────────────────────────────────────────────

printf '\n== health (deadline %ss) ==\n' "$DEPLOY_TIMEOUT"

# Iterate services by NAME and look each one up with `ps -aq`, rather than
# inspecting a list of ids. zsh does not word-split an unquoted parameter, so the
# id form arrives as one newline-joined argument, `docker inspect` errors out, a
# 2>/dev/null hides it, and the loop then counts a blank line as pending forever.
# `config --services` also resolves the right project label for both stacks, so
# nothing here hardcodes the `avyd-` container-name prefix — the dev
# project's containers are named `avyd-dev-<svc>-1`. The unquoted `$svcs`
# in the loops below is deliberate word splitting of a cached newline-joined list.
svcs="$(docker compose "${COMPOSE_FILES[@]}" config --services 2>/dev/null)" || svcs=''
if [ -z "$svcs" ]; then
  LOGS_SERVICE=backend
  fail 'the service list could not be read' \
    'docker compose config --services exited non-zero or returned nothing (missing :? secret, wrong directory, syntax error). An unreadable list would report pending=0 for a stack nothing ever inspected.'
fi
# The cached list is newline-joined; normalise it to spaces for membership tests.
svcs_flat="${svcs//$'\n'/ }"

svc_state() { # "<container state> <health>", or "missing" when there is no container
  local cid
  cid="$(docker compose "${COMPOSE_FILES[@]}" ps -aq "$1" 2>/dev/null | head -n1 || true)"
  if [ -z "$cid" ]; then
    printf 'missing\n'
  else
    docker inspect \
      --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' \
      "$cid" 2>/dev/null || printf 'missing\n'
  fi
}

svc_ready() {
  # Running AND healthy. `State.Health.Status` alone is the last recorded probe
  # result and says nothing about liveness, so both fields are compared; a
  # stopped or absent container yields no usable id from `ps -aq` and reads
  # `missing`.
  #
  # `no-healthcheck` counts as ready: the dev stack's nginx has no healthcheck
  # (docker-compose.dev.yml has no key for it) and there is nothing this script
  # may add, so waiting for one would hang a healthy dev stack until the
  # deadline. Production healthchecks all five services, so this never weakens
  # prod; every row it applies to is labelled "verified by smoke test only".
  case "$(svc_state "$1")" in
    'running healthy' | 'running no-healthcheck') return 0 ;;
    *) return 1 ;;
  esac
}

is_one_shot() { # exit status asserted separately, so not a liveness candidate
  case " $ONE_SHOT_SVCS " in *" $1 "*) return 0 ;; esac
  return 1
}

# `docker compose wait` blocks until a one-shot container exits and returns its
# exit code (verified on Compose 5.7.1). Checking it here means a failed bucket
# or policy setup fails the rollback instead of sitting in the health table as
# "pending" until the deadline; `timeout` bounds a hung init by the same budget.
if [ -n "$ONE_SHOT_SVCS" ]; then
  printf '\n== one-shot exit status ==\n'
  for svc in $ONE_SHOT_SVCS; do
    case " $svcs_flat " in *" $svc "*) ;; *) continue ;; esac
    one_rc=0
    timeout "$DEPLOY_TIMEOUT" docker compose "${COMPOSE_FILES[@]}" wait "$svc" || one_rc=$?
    case "$one_rc" in
      0)
        add_line HEALTH_TABLE \
          "$(printf '  %-10s exited 0  (one-shot, exit status verified)' "$svc")"
        printf '  %-10s exited 0 (one-shot, exit status verified)\n' "$svc"
        ;;
      124)
        LOGS_SERVICE="$svc"
        fail "one-shot service $svc did not exit within ${DEPLOY_TIMEOUT}s" \
          "docker compose $COMPOSE_DISPLAY wait $svc timed out; read that service log before retrying."
        ;;
      *)
        LOGS_SERVICE="$svc"
        fail "one-shot service $svc exited with code $one_rc" \
          'Its bucket/policy setup failed; the S3-backed stack is not usable. Check the MinIO health, credentials and S3_BUCKET, then retry.'
        ;;
    esac
  done
fi

pending=1 # so a zero-iteration run cannot report success
deadline=$(( $(date +%s) + DEPLOY_TIMEOUT ))
while [ "$(date +%s)" -lt "$deadline" ]; do
  pending=0
  for svc in $svcs; do
    if is_one_shot "$svc"; then continue; fi
    if ! svc_ready "$svc"; then
      pending=$((pending + 1))
    fi
  done
  if [ "$pending" -eq 0 ]; then
    break
  fi
  sleep 5
done

# `pending=0` is a claim; the table is the evidence. The verdict is recomputed
# HERE, from the same read that produces the table, rather than reused from the
# poll loop: a container that dies between the last poll and this loop would
# otherwise print `RESULT : PASS` above its own `restarting` row.
first_pending=''
pending=0
for svc in $svcs; do
  if is_one_shot "$svc"; then continue; fi
  state="$(svc_state "$svc")"
  label=''
  case "$state" in
    'running healthy' | 'running no-healthcheck') ;;
    *)
      pending=$((pending + 1))
      [ -n "$first_pending" ] || first_pending="$svc"
      ;;
  esac
  case "$state" in
    *no-healthcheck*) label='  (verified by smoke test only)' ;;
  esac
  add_line HEALTH_TABLE "$(printf '  %-10s %s%s' "$svc" "$state" "$label")"
done
printf '%s\n' "$HEALTH_TABLE"
printf 'pending=%s\n' "$pending"

if [ "$pending" -ne 0 ]; then
  LOGS_SERVICE="$first_pending"
  fail "health deadline reached after ${DEPLOY_TIMEOUT}s with $pending service(s) pending" \
    'The budget is a failure, not a longer wait, and there is deliberately no retry loop: on a crash-looping backend it only burns the budget again. nginx pending is usually a symptom — it depends_on backend and frontend with condition: service_healthy, so read those two logs first.'
fi

# ── nginx config reload (#251, mirrored by #340) ────────────────────────────
# `up -d --build` only recreates a service whose image or definition changed.
# A rollback that edits only bind-mounted Nginx files (nginx.conf,
# nginx-tls.conf, snippets/) leaves the running Nginx with its old in-memory
# config (#210: /api/health/metrics stayed public until a manual reload).
# Validate what is mounted NOW and reload only after that passes: a broken
# config fails the rollback while the old, working config keeps serving.
# A cold rollback may reach this point with Nginx still starting; Compose has
# just started it from the new files, so there is nothing to reload and the
# step is skipped quietly.
#
# Same block as deploy.sh, kept in sync by hand (see the header for why). It
# now includes the #403/#469 template compare: the template is a SINGLE-FILE
# bind mount pinned to the inode the container was created with, so a checkout
# that replaces it is invisible to `nginx -t` and a reload would keep serving
# the old rendered config.

printf '\n== nginx config ==\n'
case "$(svc_state nginx)" in
  running*)
    nginx_host_template="$(cat -- "$NGINX_TEMPLATE_FILE" 2>/dev/null || true)"
    nginx_container_template="$(docker compose "${COMPOSE_FILES[@]}" exec -T nginx \
      cat /etc/nginx/templates/default.conf.template 2>/dev/null || true)"
    if [ "$nginx_host_template" != "$nginx_container_template" ]; then
      printf 'nginx: host template differs from the running container, recreating\n'
      if ! docker compose "${COMPOSE_FILES[@]}" up -d --force-recreate nginx; then
        LOGS_SERVICE=nginx
        fail 'nginx could not be recreated to apply the new template' \
          'The running Nginx still serves the old template. Read the compose output above; nothing was reloaded.'
      fi
      nginx_deadline=$(( $(date +%s) + DEPLOY_TIMEOUT ))
      until svc_ready nginx; do
        if [ "$(date +%s)" -ge "$nginx_deadline" ]; then
          LOGS_SERVICE=nginx
          fail "nginx did not become healthy within ${DEPLOY_TIMEOUT}s after the recreate" \
            'The new template may be invalid (read the nginx log) or the container is crash-looping. The old Nginx container is gone; fix the Nginx files and roll back again.'
        fi
        sleep 5
      done
      printf 'nginx: recreated from the current template and healthy\n'
    else
      nginx_test_out=''
      if ! nginx_test_out="$(docker compose "${COMPOSE_FILES[@]}" exec -T nginx nginx -t 2>&1)"; then
        printf '%s\n' "$nginx_test_out" >&2
        LOGS_SERVICE=nginx
        fail 'nginx -t rejected the mounted Nginx configuration' \
          'The running Nginx was NOT reloaded and keeps serving its last good config. Read the nginx -t output above, fix the Nginx files (nginx/*.conf, nginx/snippets/, nginx/tls/), then roll back again.'
      fi
      nginx_reload_out=''
      if ! nginx_reload_out="$(docker compose "${COMPOSE_FILES[@]}" exec -T nginx nginx -s reload 2>&1)"; then
        printf '%s\n' "$nginx_reload_out" >&2
        LOGS_SERVICE=nginx
        fail 'nginx -s reload failed after a successful nginx -t' \
          'The mounted config is valid but the running Nginx did not accept the reload; read the nginx log before retrying.'
      fi
      printf 'nginx: config valid, reloaded\n'
    fi
    ;;
  *)
    printf 'nginx: not running yet, reload skipped (Compose started it with the new config)\n'
    ;;
esac

# ── smoke test (skill §5) ────────────────────────────────────────────────────

printf '\n== smoke ==\n'

if ! command -v curl >/dev/null 2>&1; then
  fail 'curl is not installed' \
    'The smoke test is the only proof the request path works; without curl this script refuses to report PASS on an unverified stack.'
fi

# Resolve the published port from the thing that owns it. NGINX_PORT is a Compose
# interpolation read by Compose from .env — it is never exported to the shell, so
# ${NGINX_PORT:-8080} silently becomes 8080 on every host, and something else on
# the host may own 8080: that probed a stranger and reported FAIL on a stack whose
# every container was healthy, which under the rollback rule is exactly the
# trigger for rolling back a good deploy. `docker compose … port nginx 80` cannot
# lie that way, and it returns empty rather than a default when nginx is absent.
#
# `head -n1` because `docker compose port` prints one line per binding: on a
# daemon that publishes both 0.0.0.0 and [::], `P` would become "8080\n8080" and
# trip the numeric guard below — failing a stack whose every container is healthy,
# which is the same expensive failure this resolution exists to prevent.
port_raw="$(docker compose "${COMPOSE_FILES[@]}" port nginx 80 2>/dev/null | sed 's/.*://' | head -n1 || true)"
P="$port_raw"
if [ -z "$P" ]; then
  LOGS_SERVICE=nginx
  fail "the published port could not be resolved from $COMPOSE_DISPLAY" \
    'docker compose port nginx 80 returned nothing, so nginx is not publishing. The port is never guessed from a shell variable or hardcoded.'
fi
case "$P" in
  *[!0-9]*)
    LOGS_SERVICE=nginx
    fail "docker compose $COMPOSE_DISPLAY port nginx 80 returned a non-numeric port: $P" \
      'Refusing to probe it.'
    ;;
esac

BASE="http://127.0.0.1:${P}"
# Printed so a reader can tell our stack apart from an unrelated listener.
printf 'smoke test target: %s  (resolved from docker compose %s port nginx 80)\n' \
  "$BASE" "$COMPOSE_DISPLAY"

smoke_abort() { # <cause> <detail> <service to read next> <row label> <row observed>
  # The failing check still gets its row, so a report whose SMOKE section reads
  # only "not run" cannot hide which of the six assertions actually failed — a
  # rollback is exactly when that detail matters most, because the operator is
  # deciding whether to roll back again.
  add_line SMOKE_TABLE "$(printf '  %-30s -> %s' "$4" "$5")"
  # One line saying the rest did not run, rather than four placeholder rows: the
  # cause above already says where the walk stopped.
  add_line SMOKE_TABLE '  (remaining smoke checks not run)'
  LOGS_SERVICE="$3"
  fail "$1" "$2"
}

# A. Backend readiness THROUGH the prefix strip. GET / is only liveness — it
# never touches Prisma/Redis, so a dead dependency used to pass this smoke and
# get recorded as the last good deploy (#41). /health/ready answers 200 only
# when both dependencies answer; 503 (or a non-JSON 502) fails the rollback.
a_rc=0
a_out="$(curl -sS --noproxy '*' --max-time "$CURL_MAX_TIME" -w $'\n%{http_code}' "$BASE/api/health/ready" 2>&1)" || a_rc=$?
a_code="${a_out##*$'\n'}"
a_body="${a_out%$'\n'*}"
a_ok=0
if [ "$a_rc" -eq 0 ] && [ "$a_code" = '200' ]; then a_ok=$((a_ok + 1)); fi
# `case`, not `grep`: a pipe into `grep -q` under pipefail can fail on EPIPE when
# grep exits at the first match, which would turn a true assertion into a false
# failure depending on timing.
case "$a_body" in *'"success"'*) a_ok=$((a_ok + 2)) ;; esac
case "$a_body" in *'"status":"ok"'*) a_ok=$((a_ok + 4)) ;; esac
if [ "$a_ok" -eq 7 ]; then
  add_line SMOKE_TABLE "$(printf '  %-30s -> %s json envelope {success, status:ok}' \
    'GET /api/health/ready' "$a_code")"
else
  smoke_abort 'smoke A failed: GET /api/health/ready did not report ready' \
    "curl exit $a_rc, HTTP $a_code, body shape: $(body_shape "$a_body") — 503 means PostgreSQL or Redis is down" \
    backend 'GET /api/health/ready' "$a_code $(body_shape "$a_body")"
fi

# B. The frontend, served by the catch-all location. Anything but 200 means the
# frontend container is not serving.
b_rc=0
b_code="$(curl -sS --noproxy '*' --max-time "$CURL_MAX_TIME" -o /dev/null -w '%{http_code}' \
  "$BASE/" 2>&1)" || b_rc=$?
if [ "$b_rc" -eq 0 ] && [ "$b_code" = '200' ]; then
  add_line SMOKE_TABLE "$(printf '  %-30s -> %s' 'GET /' "$b_code")"
else
  smoke_abort 'smoke B failed: GET / did not return 200' \
    "curl exit $b_rc, HTTP $b_code" \
    frontend 'GET /' "$b_code"
fi

# C. The exact /api block exists: 301 with a Location of /api/. Only the 301 and
# the path are asserted. The Location is rendered from `return 301 /api/`, so on
# a non-80 port nginx emits an absolute URL that omits the published port — that
# is pre-existing nginx behaviour and must not fail the check.
c_rc=0
c_head="$(curl -sS --noproxy '*' --max-time "$CURL_MAX_TIME" -o /dev/null -D - "$BASE/api" 2>&1)" || c_rc=$?
c_code="$(printf '%s\n' "$c_head" | awk 'toupper($1) ~ /^HTTP\/[0-9.]+$/ { code = $2 } END { print code }')"
c_loc="$(printf '%s\n' "$c_head" |
  sed -n 's/^[Ll][Oo][Cc][Aa][Tt][Ii][Oo][Nn]:[[:space:]]*//p' | tr -d '\r' | head -n1)"
if [ "$c_rc" -eq 0 ] && [ "$c_code" = '301' ]; then
  case "$c_loc" in
    *'/api/'*) ;;
    *)
      smoke_abort 'smoke C failed: GET /api redirected but not to /api/' \
        "HTTP $c_code, Location: ${c_loc:-<none>}" \
        nginx 'GET /api' "$c_code Location: ${c_loc:-<none>}"
      ;;
  esac
  add_line SMOKE_TABLE "$(printf '  %-30s -> %s Location: %s' 'GET /api' "$c_code" "$c_loc")"
else
  smoke_abort 'smoke C failed: GET /api is not the 301 from the location = /api block' \
    "curl exit $c_rc, HTTP ${c_code:-<none>}, Location: ${c_loc:-<none>}" \
    nginx 'GET /api' "${c_code:-<none>} Location: ${c_loc:-<none>}"
fi

# D. A real unauthenticated backend route on a subpath, so the rewrite is
# exercised below /api/: expect a 404 with a JSON envelope, because the request
# reached application code and came back through AllExceptionsFilter. The STATUS
# is asserted too (#41): AllExceptionsFilter emits the same envelope keys on a
# 500, so a body-only check passed a stack whose dependencies were dead.
d_rc=0
d_out="$(curl -sS --noproxy '*' --max-time "$CURL_MAX_TIME" -w $'\n%{http_code}' \
  "$BASE/api/menu/public/__smoke__" 2>&1)" || d_rc=$?
d_code="${d_out##*$'\n'}"
d_body="${d_out%$'\n'*}"
d_ok=0
if [ "$d_rc" -eq 0 ]; then d_ok=$((d_ok + 1)); fi
if [ "$d_code" = '404' ]; then d_ok=$((d_ok + 2)); fi
case "$d_body" in *'"success"'*) d_ok=$((d_ok + 4)) ;; esac
case "$d_body" in *'"statusCode"'*) d_ok=$((d_ok + 8)) ;; esac
if [ "$d_ok" -eq 15 ]; then
  add_line SMOKE_TABLE "$(printf '  %-30s -> %s 404 json envelope {success, statusCode}' \
    'GET /api/menu/public/__smoke__' "$d_code")"
else
  smoke_abort 'smoke D failed: GET /api/menu/public/__smoke__ did not return a 404 JSON envelope' \
    "curl exit $d_rc, HTTP $d_code (expected 404), body shape: $(body_shape "$d_body") — an HTML body means nginx never rewrote the prefix" \
    backend 'GET /api/menu/public/__smoke__' "$d_code $(body_shape "$d_body")"
fi

# E/F. Built assets. deploy.sh and rollback.sh deliberately run the same smoke
# walk, so a rollback onto a stack whose bundle is broken cannot report PASS
# either (#48). Same helper, same assertions: every built asset referenced by
# each page must be 200, non-empty and served with a matching content type.
check_assets() { # <row label> <page path> <service> <smoke letter>
  local label="$1" page="$2" service="$3" letter="$4"
  local out rc=0 summary detail
  out="$(SMOKE_ASSETS_CURL_MAX_TIME="$CURL_MAX_TIME" \
    "$ASSET_SMOKE_HELPER" "$BASE" "$page" 2>&1)" || rc=$?
  summary="$(printf '%s\n' "$out" | tail -n1)"
  detail="${out//$'\n'/ | }"
  if [ "$rc" -eq 0 ]; then
    add_line SMOKE_TABLE "$(printf '  %-30s -> %s' "$label" "$summary")"
  else
    smoke_abort "smoke $letter failed: built assets referenced by $page are broken" \
      "$detail — a missing chunk, an empty file or an SPA HTML fallback fails the rollback (#48)" \
      "$service" "$label" "$summary"
  fi
}
check_assets 'GET / assets' '/' frontend E
check_assets 'GET /admin/ assets' '/admin/' admin F

# ── report (skill §4 step 5) ─────────────────────────────────────────────────

print_report PASS
printf '\nOnly a 200 JSON envelope from GET /api/health/ready is the healthy shape.\n'
printf 'No browser exists in this repo, so cookie storage is not proven here; check\n'
printf 'COOKIE_SECURE in a real browser if login is in doubt.\n'
exit 0
