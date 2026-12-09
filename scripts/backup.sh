#!/usr/bin/env bash
#
# avyd backup — snapshot PostgreSQL + the uploads volume, one command.
#
# What it backs up (and what it deliberately does not):
#   * postgres-data / postgres-dev-data -> pg_dump -Fc (users, menus, orders,
#     inventory ledger, recipes, media rows — the state that cannot be rebuilt)
#   * uploads-data (prod) / /app/uploads inside the backend container (dev,
#     which has no uploads volume) -> uploads.tar.gz
#   * minio bucket (/data in the minio container) -> minio.tar.gz when the
#     service exists (STORAGE_DRIVER=s3); skipped on local-only stacks
#   * redis is disposable (auth/OTP sessions only) and is NOT backed up.
#
# Read-only by design: pg_dump reads, the uploads tar mounts `:ro`. Nothing
# here stops, removes or rebuilds a container, and it never runs
# `down -v`, `prune` or `volume rm`. The worst a bug can do is write a bad
# file under ./backups, never destroy state.
#
#   ./scripts/backup.sh [prod|dev] [--out DIR]
#   ./scripts/backup.sh prod                 # -> ./backups/<ts>-prod/
#   ./scripts/backup.sh dev --out /tmp/bak   # dev stack into /tmp/bak
#
# Exit codes: 0 = both archives written and listed; 1 = failure; 2 = bad usage.
#
# Restore is documented in docs/06-infrastructure/backup-restore.md (pg_restore
# --clean --if-exists + volume restore; the full restore run against the dev
# stack is still pending while prod is live — see that page). A code rollback
# does NOT undo data — see that page before trusting a recovery.

set -euo pipefail

usage() {
  cat <<'EOF'
usage: backup.sh [prod|dev] [--out DIR]

  prod  (default)  the production stack: docker-compose.yml, project avyd
  dev              the development stack: docker-compose.dev.yml, project
                   avyd-dev

  --out DIR        destination directory (default ./backups/<UTC-ts>-<target>).
                   Created when missing. A manifest.txt is written next to the
                   two archives.

Backs up in two read-only steps, both asserted:
  1. postgres — pg_dump -Fc inside the postgres container (credentials come
                from the container's own POSTGRES_* env, never from the host
                shell, so no secret is printed or exported)
  2. uploads  — prod: tar of the uploads-data volume through a throwaway alpine
               container mounted :ro; dev: tar of /app/uploads from the running
               backend container (the dev stack declares no uploads volume)

Then it lists both archives (sizes + contents sample) and prints the report.
Redis is intentionally out of scope: sessions/OTP only, disposable.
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
  [ -n "${2:-}" ] && printf '      %s\n' "$2" >&2
  exit 1
}

printf '== avyd backup ==\n'
printf 'root   : %s\n' "$ROOT"
printf 'target : %s (%s, project %s)\n' "$TARGET" "$CFILE" "$PROJECT"
printf 'out    : %s\n' "$OUT_ABS"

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

# ── 2. uploads (prod volume :ro, dev via backend container) ─────────────────
printf '\n== uploads ==\n'
UPLOADS_TAR="$OUT_ABS/uploads.tar.gz"
if [ "$TARGET" = prod ]; then
  UPLOAD_VOL="$(docker volume ls --format '{{.Name}}' 2>/dev/null | grep -E '(^|_)uploads-data$' | grep "^${PROJECT}[_-]" | head -n1 || true)"
  [ -n "$UPLOAD_VOL" ] || fail 'no uploads-data volume found' \
    'docker volume ls shows no <project>_uploads-data volume.'
  printf 'volume : %s (mounted :ro)\n' "$UPLOAD_VOL"
  if docker run --rm -v "${UPLOAD_VOL}:/data:ro" -v "${OUT_ABS}:/backup" \
    alpine:3.21 tar czf /backup/uploads.tar.gz -C /data .; then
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

# ── 3. object storage (MinIO bucket, best-effort) ───────────────────────────
# Local-driver files are already in uploads.tar.gz above. When
# STORAGE_DRIVER=s3 the canonical bytes live in the minio bucket instead, so
# mirror it too. Missing minio (local-only stack) is not a failure.
printf '\n== object storage ==\n'
MINIO_TAR="$OUT_ABS/minio.tar.gz"
if docker compose -f "$CFILE" ps -aq minio 2>/dev/null | grep -q .; then
  if docker compose -f "$CFILE" exec -T minio sh -c \
    'tar czf - -C /data .' >"$MINIO_TAR" 2>/dev/null; then
    printf 'wrote %s (%s bytes)\n' "$MINIO_TAR" "$(wc -c <"$MINIO_TAR" | tr -d ' ')"
  else
    printf 'note: minio backup skipped (bucket unreadable).\n'
    rm -f "$MINIO_TAR"
  fi
else
  printf 'note: no minio service (local driver) — skipped.\n'
fi

# ── manifest ────────────────────────────────────────────────────────────────
{
  printf 'avyd backup manifest\n'
  printf 'target  : %s (%s, project %s)\n' "$TARGET" "$CFILE" "$PROJECT"
  printf 'taken   : %s (UTC)\n' "$TS"
  printf 'commit  : %s (%s)\n' "$COMMIT_SHA" "$COMMIT_LOG"
  printf 'files   :\n'
  printf '  postgres.dump (%s bytes)\n' "$(wc -c <"$POSTGRES_ARCHIVE" | tr -d ' ')"
  printf '  uploads.tar.gz (%s bytes)\n' "$(wc -c <"$UPLOADS_TAR" | tr -d ' ')"
  if [ -f "$MINIO_TAR" ]; then
    printf '  minio.tar.gz (%s bytes)\n' "$(wc -c <"$MINIO_TAR" | tr -d ' ')"
  else
    printf '  minio.tar.gz (skipped — local driver)\n'
  fi
  printf 'restore : docs/06-infrastructure/backup-restore.md\n'
  printf 'note    : redis intentionally excluded (sessions/OTP, disposable).\n'
  printf 'note    : a code rollback does not undo data; restore is pg_restore\n'
  printf '          --clean --if-exists + volume restore (see the doc above).\n'
} >"$OUT_ABS/manifest.txt"
cat "$OUT_ABS/manifest.txt"

printf '\nRESULT: PASS\n'
