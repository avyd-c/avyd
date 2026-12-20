#!/usr/bin/env bash
#
# avyd backup — snapshot PostgreSQL + the uploads volume, one command.
#
# What it backs up (and what it deliberately does not):
#   * postgres-data / postgres-dev-data -> pg_dump -Fc (users, menus, orders,
#     inventory ledger, recipes, media rows — the state that cannot be rebuilt)
#   * uploads-data (prod) / /app/uploads inside the backend container (dev,
#     which has no uploads volume) -> uploads.tar.gz
#   * minio-data / minio-dev-data -> minio.tar.gz, REQUIRED when the target's
#     storage driver is s3 (STORAGE_DRIVER for prod, DEV_STORAGE_DRIVER for dev)
#     or the minio service is present; a "skipped" entry is honest only on a
#     local-driver stack. Read/empty errors are RESULT: FAIL.
#   * redis is disposable (auth/OTP sessions only) and is NOT backed up.
#
# Read-only by design: pg_dump reads, the uploads/object tars mount `:ro`. Nothing
# here stops, removes or rebuilds a container, and it never runs
# `down -v`, `prune` or `volume rm`. The worst a bug can do is write a bad
# file under ./backups, never destroy state.
#
#   ./scripts/backup.sh [prod|dev] [--out DIR]
#   ./scripts/backup.sh prod                 # -> ./backups/<ts>-prod/
#   ./scripts/backup.sh dev --out /tmp/bak   # dev stack into /tmp/bak
#
# Exit codes: 0 = all archives written and listed; 1 = failure (RESULT: FAIL);
# 2 = bad usage.
#
# Restore is documented in docs/06-infrastructure/backup-restore.md: the prod
# path stops the whole prod stack, restores into a scratch database (never the
# live DB, no drop/recreate option on live data), verifies row counts and
# promotes by rename; a complete dev drill is on the same page. This script
# verifies every dump with `pg_restore --list` (read-only, no live DB touched)
# before it reports PASS. A code rollback does NOT undo data — see that page.

set -euo pipefail

usage() {
  cat <<'EOF'
usage: backup.sh [prod|dev] [--out DIR]

  prod  (default)  the production stack: docker-compose.yml, project avyd
  dev              the development stack: docker-compose.dev.yml, project
                   avyd-dev

  --out DIR        destination directory (default ./backups/<UTC-ts>-<target>).
                   Created when missing. A manifest.txt is written next to the
                   archives.

Backs up in three read-only steps, all asserted:
  1. postgres — pg_dump -Fc inside the postgres container (credentials come
                from the container's own POSTGRES_* env, never from the host
                shell, so no secret is printed or exported)
  2. uploads  — prod: tar of the uploads-data volume through a throwaway alpine
               container mounted :ro; dev: tar of /app/uploads from the running
               backend container (the dev stack declares no uploads volume)

  3. objects  — minio-data (dev: minio-dev-data) through the same throwaway
                alpine container mounted :ro. REQUIRED when the target's driver
                is s3 (prod: STORAGE_DRIVER, dev: DEV_STORAGE_DRIVER from the
                shell or docker-compose.dev.env) or the minio service is
                present; missing/unreadable/empty => FAIL. No MinIO credentials
                are read or printed.

It then verifies the dump with pg_restore --list (postgres.list.txt), lists the
archives (sizes + contents sample) and prints the report. Redis is intentionally
out of scope: sessions/OTP only, disposable.
EOF
}

TARGET=prod
OUT=''
while [ "$#" -gt 0 ]; do
  arg="$1"
  shift
  case "$arg" in
    -h | --help)
      usage
      exit 0
      ;;
    prod | dev)
      if [ -n "${TARGET_SEEN:-}" ] && [ "$TARGET" != "$arg" ]; then
        printf 'backup.sh: only one target (prod|dev), got both\n' >&2
        usage >&2
        exit 2
      fi
      TARGET="$arg"
      TARGET_SEEN=1
      ;;
    --out=*)
      OUT="${arg#--out=}"
      ;;
    --out)
      if [ "$#" -eq 0 ]; then
        printf 'backup.sh: --out needs a value (use --out DIR)\n' >&2
        usage >&2
        exit 2
      fi
      OUT="$1"
      shift
      ;;
    --out* | -*)
      printf 'backup.sh: unknown argument: %s\n' "$arg" >&2
      usage >&2
      exit 2
      ;;
    *)
      printf 'backup.sh: unknown argument: %s\n' "$arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done

ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd -- "$ROOT"

case "$TARGET" in
  prod) CFILE=docker-compose.yml; PROJECT=avyd ;;
  dev) CFILE=docker-compose.dev.yml; PROJECT=avyd-dev ;;
esac

TS="$(date -u +%Y%m%dT%H%M%SZ)"
if [ -z "$OUT" ]; then
  OUT="backups/${TS}-${TARGET}"
fi
mkdir -p "$OUT"
OUT_ABS="$(cd -- "$OUT" && pwd)"

fail() {
  printf '\nFAIL: %s\n' "$1" >&2
  if [ -n "${2:-}" ]; then
    printf '      %s\n' "$2" >&2
  fi
  printf '\nRESULT: FAIL\n' >&2
  exit 1
}

env_value() {
  # Last value of $1 in .env, unquoted exactly like Docker Compose; the
  # canonical implementation lives in preflight.sh.
  { grep -E "^$1=" .env 2>/dev/null || true; } | tail -n1 | cut -d= -f2- | \
    sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' \
        -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'\$//" \
        -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

# Object storage is profile-gated in Compose: without the profile, `ps -aq
# minio` hides a running MinIO and the old script reported PASS while the
# canonical bytes stayed in the bucket (#43). Enable it exactly as deploy.sh
# does, before asking compose.
#
# The driver comes from the target's own configuration (#344). Only the
# production stack reads the root .env (or the shell). The dev stack
# interpolates DEV_* names only (docker-compose.dev.yml header), so a root
# .env with STORAGE_DRIVER=s3 must never switch dev to S3: dev reads
# DEV_STORAGE_DRIVER from the shell or docker-compose.dev.env, and
# docker-compose.dev.yml defaults it to local.
OBJECT_BACKUP=skip
MINIO_SERVICE=absent

# Helper image for the read-only volume tars (#347): pinned by digest like the
# compose image bases, so a moved tag cannot change what runs next to the data.
# Source tag: alpine:3.21 (multi-arch index digest).
ALPINE_IMAGE='alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab'
STORAGE_S3=0
if [ "$TARGET" = prod ]; then
  if [ "${STORAGE_DRIVER:-}" = s3 ] || \
    [ "$(env_value STORAGE_DRIVER)" = s3 ]; then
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
  case " ${COMPOSE_PROFILES:-} " in
    *" storage "*) ;;
    *) export COMPOSE_PROFILES="${COMPOSE_PROFILES:+${COMPOSE_PROFILES} }storage" ;;
  esac
  OBJECT_BACKUP=required
fi
# A MinIO container brought up manually with --profile storage also owns
# objects, even if the driver still says local. The service is profile-gated,
# so the probe must repeat --profile storage or a running MinIO stays hidden.
if docker compose -f "$CFILE" --profile storage ps -aq minio 2>/dev/null | grep -q .; then
  MINIO_SERVICE=present
  OBJECT_BACKUP=required
fi

printf '== avyd backup ==\n'
printf 'root   : %s\n' "$ROOT"
printf 'target : %s (%s, project %s)\n' "$TARGET" "$CFILE" "$PROJECT"
printf 'out    : %s\n' "$OUT_ABS"
if [ "$OBJECT_BACKUP" = required ]; then
  printf 'driver : s3 (object backup required)\n'
else
  printf 'driver : local (object backup optional)\n'
fi

# ── guard: the stack must be running (read-only check) ──────────────────────
if ! docker compose -f "$CFILE" ps --format '{{.Name}}' 2>/dev/null | grep -q .; then
  fail "the $TARGET stack has no containers" \
    "Start it first (prod: docker compose -f $CFILE up -d --build). Nothing was written."
fi
if ! docker compose -f "$CFILE" ps -aq postgres 2>/dev/null | grep -q .; then
  fail 'no postgres container found' \
    "docker compose -f $CFILE ps -aq postgres returned nothing."
fi

COMMIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || printf 'unknown')"
COMMIT_LOG="$(git log --oneline -1 2>/dev/null || printf 'unknown')"

# ── 1. postgres (pg_dump -Fc, credentials from container env) ───────────────
printf '\n== postgres ==\n'
POSTGRES_ARCHIVE="$OUT_ABS/postgres.dump"
# POSTGRES_* live INSIDE the container (compose interpolates the root .env
# values); the host shell never sees a secret.
if docker compose -f "$CFILE" exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' >"$POSTGRES_ARCHIVE"; then
  :
else
  fail 'pg_dump failed' \
    "docker compose -f $CFILE logs --tail=50 postgres"
fi
[ -s "$POSTGRES_ARCHIVE" ] || fail 'postgres.dump is empty' 'pg_dump wrote 0 bytes.'
printf 'wrote %s (%s bytes)\n' "$POSTGRES_ARCHIVE" "$(wc -c <"$POSTGRES_ARCHIVE" | tr -d ' ')"

# ── verify the archive (pg_restore --list, read-only; no live DB touched) ───
# A corrupt or truncated dump must fail HERE, not at restore time. The table of
# contents is kept beside the dump so an operator can check it before relying
# on this backup (issue #47).
printf '\n== postgres archive TOC (pg_restore --list) ==\n'
POSTGRES_LIST="$OUT_ABS/postgres.list.txt"
if docker compose -f "$CFILE" exec -T postgres sh -c \
  'pg_restore --list' <"$POSTGRES_ARCHIVE" >"$POSTGRES_LIST"; then
  :
else
  fail 'pg_restore --list failed' \
    "The dump is not a readable PostgreSQL archive; do not trust this backup. Inspect: pg_restore --list < $POSTGRES_ARCHIVE"
fi
[ -s "$POSTGRES_LIST" ] || fail 'postgres.list.txt is empty' \
  'pg_restore --list produced no table of contents; the dump may be corrupt.'
printf 'wrote %s (%s lines)\n' "$POSTGRES_LIST" "$(wc -l <"$POSTGRES_LIST" | tr -d ' ')"

# ── 2. uploads (prod volume :ro, dev via backend container) ─────────────────
printf '\n== uploads ==\n'
UPLOADS_TAR="$OUT_ABS/uploads.tar.gz"
if [ "$TARGET" = prod ]; then
  UPLOAD_VOL="$(docker volume ls --format '{{.Name}}' 2>/dev/null | grep -E '(^|_)uploads-data$' | grep "^${PROJECT}[_-]" | head -n1 || true)"
  [ -n "$UPLOAD_VOL" ] || fail 'no uploads-data volume found' \
    'docker volume ls shows no <project>_uploads-data volume.'
  printf 'volume : %s (mounted :ro)\n' "$UPLOAD_VOL"
  if docker run --rm -v "${UPLOAD_VOL}:/data:ro" -v "${OUT_ABS}:/backup" \
    "$ALPINE_IMAGE" tar czf /backup/uploads.tar.gz -C /data .; then
    :
  else
    fail 'uploads tar failed' 'The volume exists but tar could not read it.'
  fi
else
  if ! docker compose -f "$CFILE" ps -aq backend 2>/dev/null | grep -q .; then
    fail 'no backend container found for dev uploads' \
      "The dev stack declares no uploads volume; uploads live at /app/uploads."
  fi
  if docker compose -f "$CFILE" exec -T backend sh -c \
    'tar czf - -C /app/uploads .' >"$UPLOADS_TAR"; then
    :
  else
    fail 'dev uploads tar failed' \
      "docker compose -f $CFILE logs --tail=50 backend"
  fi
fi
[ -s "$UPLOADS_TAR" ] || fail 'uploads.tar.gz is empty' 'tar wrote 0 bytes.'
printf 'wrote %s (%s bytes)\n' "$UPLOADS_TAR" "$(wc -c <"$UPLOADS_TAR" | tr -d ' ')"
tar tzf "$UPLOADS_TAR" 2>/dev/null | head -n 5 || true

# ── 3. object storage (required on an s3 stack) ─────────────────────────────
# Local-driver files are already in uploads.tar.gz. With STORAGE_DRIVER=s3 (or
# a minio container) the canonical bytes live in the MinIO volume, so they must
# be archived. The minio/minio image has no tar, so use the same read-only
# alpine throwaway container as uploads: no credentials, no new image, no
# swallowed stderr. A missing volume, a failed tar or an empty archive fails
# the whole backup.
printf '\n== object storage ==\n'
MINIO_TAR="$OUT_ABS/minio.tar.gz"
if [ "$OBJECT_BACKUP" = required ]; then
  [ "$MINIO_SERVICE" = present ] || fail 'no minio service found for s3 stack' \
    "STORAGE_DRIVER=s3 but compose has no minio container. Start the storage profile; objects are NOT backed up."
  case "$TARGET" in
    prod) MINIO_PATTERN='(^|_)minio-data$' ;;
    dev)  MINIO_PATTERN='(^|_)minio-dev-data$' ;;
  esac
  MINIO_VOL="$(docker volume ls --format '{{.Name}}' 2>/dev/null \
    | grep -E "$MINIO_PATTERN" | grep "^${PROJECT}[_-]" | head -n1 || true)"
  [ -n "$MINIO_VOL" ] || fail "no minio object volume found for $TARGET" \
    "Expected a <project>_minio* volume; the s3 stack's objects cannot be backed up without it."
  printf 'volume : %s (mounted :ro)\n' "$MINIO_VOL"
  if docker run --rm -v "${MINIO_VOL}:/data:ro" -v "${OUT_ABS}:/backup" \
    "$ALPINE_IMAGE" tar czf /backup/minio.tar.gz -C /data .; then
    :
  else
    fail 'minio object backup failed' \
      "Could not tar ${MINIO_VOL} read-only; no objects were backed up."
  fi
  [ -s "$MINIO_TAR" ] || fail 'minio.tar.gz is empty' \
    'The MinIO volume archive is 0 bytes; objects are NOT backed up.'
  printf 'wrote %s (%s bytes, object storage)\n' "$MINIO_TAR" "$(wc -c <"$MINIO_TAR" | tr -d ' ')"
  tar tzf "$MINIO_TAR" 2>/dev/null | head -n 5 || true
else
  printf 'note: no object storage (local driver) — skipped.\n'
fi

# ── manifest ────────────────────────────────────────────────────────────────
{
  printf 'avyd backup manifest\n'
  printf 'target  : %s (%s, project %s)\n' "$TARGET" "$CFILE" "$PROJECT"
  printf 'taken   : %s (UTC)\n' "$TS"
  printf 'commit  : %s (%s)\n' "$COMMIT_SHA" "$COMMIT_LOG"
  printf 'files   :\n'
  printf '  postgres.dump (%s bytes)\n' "$(wc -c <"$POSTGRES_ARCHIVE" | tr -d ' ')"
  printf '  postgres.list.txt (%s lines, pg_restore --list)\n' "$(wc -l <"$POSTGRES_LIST" | tr -d ' ')"
  printf '  uploads.tar.gz (%s bytes)\n' "$(wc -c <"$UPLOADS_TAR" | tr -d ' ')"
  if [ "$OBJECT_BACKUP" = required ]; then
    printf '  minio.tar.gz (%s bytes, object storage via %s)\n' \
      "$(wc -c <"$MINIO_TAR" | tr -d ' ')" "$MINIO_VOL"
  else
    printf '  minio.tar.gz (skipped — local driver)\n'
  fi
  printf 'restore : docs/06-infrastructure/backup-restore.md\n'
  printf 'note    : redis intentionally excluded (sessions/OTP, disposable).\n'
  printf 'note    : a code rollback does not undo data; restore goes to a scratch\n'
  printf '          DB first (no drop/recreate on live data) — see the doc above.\n'
} >"$OUT_ABS/manifest.txt"
cat "$OUT_ABS/manifest.txt"

printf '\nRESULT: PASS\n'
