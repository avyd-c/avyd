#!/usr/bin/env bash
# Regression harness for issue #43 — mocked docker/git, never a real backup.
# Runs the real scripts/backup.sh from a throwaway checkout with a fake PATH so
# every external command is canned and all state stays local to this process.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-backup-s3.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"

ln -s "$ROOT/scripts/backup.sh" "$TMP/repo/scripts/backup.sh"

cat > "$TMP/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -uo pipefail
sub="${1:-}"; shift || true
case "$sub" in
  compose)
    profile_arg=0
    while :; do
      case "${1:-}" in
        -f) shift 2 ;;
        --profile)
          [ "${2:-}" = storage ] && profile_arg=1
          shift 2 ;;
        *) break ;;
      esac
    done
    # Record what Compose would interpolate, so a case can assert the script
    # exported its own decision instead of leaving the stack on another value.
    printf 'DEV_STORAGE_DRIVER=%s\n' "${DEV_STORAGE_DRIVER:-<unset>}" \
      >> "${MOCK_ENV_LOG:-/dev/null}"
    cmd="${1:-}"; shift || true
    case "$cmd" in
      ps)
        if [ "${1:-}" = --format ]; then
          printf '%s\n' "${MOCK_SVCS:-}"
          exit 0
        fi
        svc="${!#}"
        case "$svc" in
          postgres) printf 'fake-postgres\n' ;;
          backend)  printf 'fake-backend\n' ;;
          minio)
            # A profile-gated service is invisible to compose unless the
            # storage profile is active (via the env var or --profile) —
            # exactly what backup.sh used to miss.
            if [ "${MOCK_MINIO:-0}" = 1 ] && { [ "$profile_arg" = 1 ] || \
              [[ " ${COMPOSE_PROFILES:-} " == *" storage "* ]]; }; then
              printf 'fake-minio\n'
            fi ;;
        esac
        exit 0 ;;
      exec)
        svc=''
        for a in "$@"; do
          case "$a" in
            -T | -i) ;;
            *) if [ -z "$svc" ]; then svc="$a"; fi ;;
          esac
        done
        if [ "$svc" = minio ]; then
          # The real minio/minio image has no tar: this command fails.
          printf 'tar: not found\n' >&2
          exit 127
        fi
        if [ "${MOCK_EXEC_RC:-0}" -ne 0 ]; then exit "$MOCK_EXEC_RC"; fi
        case "$svc" in
          postgres) printf 'FAKE-PG-DUMP-BYTES\n' ;;
          backend)  printf 'FAKE-UPLOADS-TAR-BYTES\n' ;;
          *)        printf 'FAKE-BYTES\n' ;;
        esac
        exit 0 ;;
      *) exit 0 ;;
    esac
    ;;
  volume)
    if [ "${1:-}" = ls ]; then printf '%s\n' "${MOCK_VOLUMES:-}"; fi
    exit 0 ;;
  run)
    outdir=''; target=''
    for a in "$@"; do
      case "$a" in
        *:/backup) outdir="${a%:/backup}" ;;
        /backup/*) target="${a#/backup/}" ;;
      esac
    done
    if [ -n "$outdir" ] && [ -n "$target" ]; then
      rc=0
      if [ "$target" = minio.tar.gz ]; then
        rc="${MOCK_MINIO_RUN_RC:-0}"
        [ "${MOCK_MINIO_EMPTY:-0}" = 1 ] && : > "$outdir/$target" && exit 0
      fi
      if [ "$rc" -eq 0 ]; then printf 'FAKE-TAR-BYTES\n' > "$outdir/$target"; fi
      exit "$rc"
    fi
    exit 0 ;;
  *) exit 0 ;;
esac
MOCK

cat > "$TMP/bin/git" <<'MOCK'
#!/usr/bin/env bash
case "${1:-}" in
  rev-parse) printf 'abc1234\n' ;;
  log)       printf 'abc1234 mock commit\n' ;;
esac
exit 0
MOCK

chmod +x "$TMP/bin/docker" "$TMP/bin/git"

pass=0
fail=0

run_case() { # <label> <want_rc> <want_result> <cause substring>
  local label="$1" want_rc="$2" want_result="$3" cause="${4:-}"
  local dir="$TMP/out/$label"
  mkdir -p "$dir"
  {
    printf 'JWT_ACCESS_SECRET=x\n'
    printf 'JWT_REFRESH_SECRET=y\n'
    if [ "${RUN_PROFILE:-local}" = s3 ]; then
      if [ "${RUN_QUOTE_ENV:-0}" = 1 ]; then
        printf 'STORAGE_DRIVER="s3"\n'
      else
        printf 'STORAGE_DRIVER=s3\n'
      fi
    fi
  } > "$TMP/repo/.env"
  # The dev stack's own driver lives in docker-compose.dev.env, never in the
  # production root .env (#344).
  if [ -n "${RUN_DEV_DRIVER:-}" ]; then
    printf 'DEV_STORAGE_DRIVER=%s\n' "$RUN_DEV_DRIVER" > "$TMP/repo/docker-compose.dev.env"
  else
    rm -f "$TMP/repo/docker-compose.dev.env"
  fi

  : > "$dir/env.log"
  local out rc
  # DEV_STORAGE_DRIVER is passed explicitly (empty unless the case sets it) so
  # an exported value from the caller's shell can never flip a case.
  out="$(cd "$TMP/repo" && env PATH="$TMP/bin:$PATH" \
    MOCK_SVCS="${RUN_SVCS:-}" \
    MOCK_MINIO="${RUN_MINIO:-0}" \
    MOCK_VOLUMES="${RUN_VOLUMES:-}" \
    MOCK_MINIO_RUN_RC="${RUN_MINIO_RC:-0}" \
    MOCK_MINIO_EMPTY="${RUN_MINIO_EMPTY:-0}" \
    MOCK_EXEC_RC="${RUN_EXEC_RC:-0}" \
    MOCK_ENV_LOG="$dir/env.log" \
    COMPOSE_PROFILES="${RUN_COMPOSE_PROFILES:-}" \
    DEV_STORAGE_DRIVER="${RUN_SHELL_DEV_DRIVER:-}" \
    "$TMP/repo/scripts/backup.sh" "${RUN_TARGET:-prod}" --out "$dir" 2>&1)" && rc=0 || rc=$?

  local why=''
  if [ "$rc" -ne "$want_rc" ]; then why="$why rc=$rc(want $want_rc);"; fi
  if ! grep -qF "RESULT: $want_result" <<< "$out"; then why="$why result!=$want_result;"; fi
  if [ -n "$cause" ] && ! grep -qF "$cause" <<< "$out"; then why="$why no[$cause];"; fi
  if [ -n "${RUN_MANIFEST_HAS:-}" ] && ! grep -qF "$RUN_MANIFEST_HAS" "$dir/manifest.txt" 2>/dev/null; then
    why="$why manifest-missing[$RUN_MANIFEST_HAS];"
  fi
  if [ -n "${RUN_MANIFEST_NOT:-}" ] && grep -qF "$RUN_MANIFEST_NOT" "$dir/manifest.txt" 2>/dev/null; then
    why="$why manifest-has[$RUN_MANIFEST_NOT];"
  fi
  if [ -n "${RUN_EXPECT_ENV_DRIVER:-}" ] && \
    ! grep -qF "DEV_STORAGE_DRIVER=$RUN_EXPECT_ENV_DRIVER" "$dir/env.log" 2>/dev/null; then
    why="$why env-driver!=$RUN_EXPECT_ENV_DRIVER;"
  fi

  if [ -z "$why" ]; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$label"
  else
    fail=$((fail + 1)); printf 'FAIL %s:%s\n' "$label" "$why"
    printf '%s\n' "$out" | sed 's/^/       | /' | tail -n 12
  fi
}

S3_SVCS=$'postgres\nbackend\nminio\nnginx'
LOCAL_SVCS=$'postgres\nbackend\nnginx'
PROD_VOLS=$'avyd_postgres-data\navyd_uploads-data\navyd_minio-data'
DEV_VOLS=$'avyd-dev_postgres-dev-data\navyd-dev_minio-dev-data'

# 1. The reported bug: an s3 stack must never PASS while objects are unbacked.
RUN_PROFILE=s3 RUN_SVCS="$S3_SVCS" RUN_MINIO=1 RUN_VOLUMES="$PROD_VOLS" \
  RUN_MANIFEST_HAS='object storage' RUN_MANIFEST_NOT='skipped — local driver' \
  run_case s3-objects-backed-up 0 PASS 'minio.tar.gz'

# 2. s3 selected but MinIO absent → explicit FAIL, never a silent skip.
RUN_PROFILE=s3 RUN_SVCS="$LOCAL_SVCS" RUN_MINIO=0 RUN_VOLUMES="$PROD_VOLS" \
  run_case s3-minio-missing-fails 1 FAIL 'minio'

# 3. MinIO present but its volume cannot be read → FAIL, not a swallowed error.
RUN_PROFILE=s3 RUN_SVCS="$S3_SVCS" RUN_MINIO=1 RUN_VOLUMES="$PROD_VOLS" \
  RUN_MINIO_RC=1 \
  run_case s3-minio-read-error-fails 1 FAIL 'minio'

# 4. Empty archive must fail too (the old code deleted it and still passed).
RUN_PROFILE=s3 RUN_SVCS="$S3_SVCS" RUN_MINIO=1 RUN_VOLUMES="$PROD_VOLS" \
  RUN_MINIO_EMPTY=1 \
  run_case s3-minio-empty-fails 1 FAIL 'minio.tar.gz is empty'

# 5. Local-driver stack is unchanged: PASS with an honest "skipped" manifest.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_MINIO=0 RUN_VOLUMES="$PROD_VOLS" \
  RUN_MANIFEST_HAS='skipped — local driver' \
  run_case local-driver-unchanged 0 PASS 'postgres.dump'

# 6. Dev s3 stack must use the dev MinIO volume, also honestly manifested.
#    The dev driver comes from docker-compose.dev.env, not the root .env.
RUN_PROFILE=local RUN_DEV_DRIVER=s3 RUN_TARGET=dev RUN_SVCS="$S3_SVCS" RUN_MINIO=1 RUN_VOLUMES="$DEV_VOLS" \
  RUN_MANIFEST_HAS='object storage' RUN_MANIFEST_NOT='skipped — local driver' \
  run_case dev-s3-objects-backed-up 0 PASS 'minio.tar.gz'

# 6a. #344: a production root .env with STORAGE_DRIVER=s3 must not switch the
#     dev backup to S3. No dev driver set -> local, no MinIO requirement.
RUN_PROFILE=s3 RUN_TARGET=dev RUN_SVCS="$LOCAL_SVCS" RUN_MINIO=0 RUN_VOLUMES="$DEV_VOLS" \
  RUN_MANIFEST_HAS='skipped — local driver' RUN_MANIFEST_NOT='object storage' \
  run_case dev-ignores-prod-storage-driver 0 PASS 'postgres.dump'

# 6b. The same root .env is still honoured for prod (the guard is target-only).
RUN_PROFILE=s3 RUN_TARGET=prod RUN_SVCS="$S3_SVCS" RUN_MINIO=1 RUN_VOLUMES="$PROD_VOLS" \
  RUN_MANIFEST_HAS='object storage' \
  run_case prod-still-honours-storage-driver 0 PASS 'minio.tar.gz'

# 6b-quoted. Issue #470: STORAGE_DRIVER="s3" is the same driver to Compose, so
# a prod s3 stack without MinIO still fails loudly instead of skipping objects.
RUN_PROFILE=s3 RUN_QUOTE_ENV=1 RUN_TARGET=prod RUN_SVCS="$LOCAL_SVCS" RUN_MINIO=0 \
  RUN_VOLUMES="$PROD_VOLS" \
  run_case prod-quoted-storage-driver-fails-without-minio 1 FAIL 'minio'

# 6c. The shell value wins over the dev env file, exactly like Compose's
#     interpolation order (shell > env-file > default).
RUN_PROFILE=local RUN_DEV_DRIVER=local RUN_SHELL_DEV_DRIVER=s3 RUN_TARGET=dev \
  RUN_SVCS="$S3_SVCS" RUN_MINIO=1 RUN_VOLUMES="$DEV_VOLS" \
  RUN_MANIFEST_HAS='object storage' RUN_EXPECT_ENV_DRIVER=s3 \
  run_case dev-shell-driver-wins-over-file 0 PASS 'minio.tar.gz'

# 6d. The resolved driver is exported to Compose even when it exists only in
#     docker-compose.dev.env (no shell value), so script and stack agree.
RUN_PROFILE=local RUN_DEV_DRIVER=s3 RUN_TARGET=dev \
  RUN_SVCS="$S3_SVCS" RUN_MINIO=1 RUN_VOLUMES="$DEV_VOLS" \
  RUN_EXPECT_ENV_DRIVER=s3 \
  run_case dev-exports-resolved-driver 0 PASS 'minio.tar.gz'

# 6e. A MinIO started manually under --profile storage is backed up even when
#     the driver says local: the probe must repeat the profile or it is blind.
RUN_PROFILE=local RUN_TARGET=dev RUN_SVCS="$LOCAL_SVCS" RUN_MINIO=1 \
  RUN_VOLUMES="$DEV_VOLS" RUN_MANIFEST_HAS='object storage' \
  run_case dev-manual-minio-still-backed-up 0 PASS 'minio.tar.gz'

# 7. Regression: postgres failure still fails the whole backup.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_EXEC_RC=1 \
  run_case postgres-failure-still-fails 1 FAIL 'pg_dump failed'

printf '\nharness: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
