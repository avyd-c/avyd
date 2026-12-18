#!/usr/bin/env bash
# Regression harness for issue #47 (and #342) — TEXT/GREP plus a scratch dry run.
#
# It never runs a restore, psql, pg_restore, docker, compose stop/up: it never
# touches a docker volume or a live stack. It reads the runbook and the two
# scripts and asserts that the documented PRODUCTION path is safe: prod compose,
# whole-stack stop, restore into a scratch database (never the live DB), explicit
# verification, and no drop/recreate-on-restore option against live data. A dev
# restore drill must be documented so the path is practiceable.
#
# Since #342 it also extracts the archive guards from the runbook and executes
# them in a scratch directory (never a docker volume): a valid tar.gz must
# restore, a missing/corrupt one must abort before the target is touched.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
DOC="$ROOT/docs/06-infrastructure/backup-restore.md"
BACKUP="$ROOT/scripts/backup.sh"
ROLLBACK="$ROOT/scripts/rollback.sh"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-restore-safety.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

pass=0
fail=0
assert() { # <label> <command...> — command exit 0 means the check passed
  local label="$1"; shift
  if "$@"; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$label"
  else
    fail=$((fail + 1)); printf 'FAIL %s\n' "$label"
  fi
}

# Machine-readable regions in the runbook. Absent before the fix -> checks fail.
P="$(awk '/<!-- RESTORE-PROD:START -->/{f=1;next} /<!-- RESTORE-PROD:END -->/{f=0} f' "$DOC")"
D="$(awk '/<!-- RESTORE-DEV:START -->/{f=1;next} /<!-- RESTORE-DEV:END -->/{f=0} f' "$DOC")"

in_prod()     { [ -n "$P" ] && grep -qF -- "$1" <<<"$P"; }
not_in_prod() { [ -n "$P" ] && ! grep -qF -- "$1" <<<"$P"; }
in_dev()      { [ -n "$D" ] && grep -qF -- "$1" <<<"$D"; }
not_in_dev()  { [ -n "$D" ] && ! grep -qF -- "$1" <<<"$D"; }
in_file()     { grep -qF -- "$1" "$2"; }
not_in_file() { ! grep -qF -- "$1" "$2"; }
not_regex_prod() { ! grep -qE -- "$1" <<<"$P"; }
dev_drill_complete() {
  grep -qF 'pg_restore' <<<"$D" || return 1
  grep -qi 'select' <<<"$D" || return 1
  grep -qF 'up -d' <<<"$D"
}
prod_volumes_ok() { in_prod 'avyd_uploads-data' && in_prod 'avyd_minio-data'; }

# ── issue #342 helpers ──────────────────────────────────────────────────────
# first_fence_with <region> <needle> -> the first ``` fence containing <needle>
first_fence_with() {
  awk -v needle="$2" '
    /^```/ {
      if (inblock) { if (found) exit; block = ""; found = 0 }
      inblock = !inblock
      next
    }
    inblock {
      block = block $0 "\n"
      if (index($0, needle)) found = 1
    }
    END { if (found) printf "%s", block }
  ' <<<"$1"
}

# wipe_guarded <region> -> every `rm -rf /data` line is preceded, in its own
# fence, by the guard that validates the archive it restores. The archive is
# derived from `tar xzf /backup/<name>` on the wipe line (never from an earlier
# mention) and must be one the guard's ARCHIVES loop validates; an archive the
# guard adds conditionally must be restored behind that same condition. At
# least one wipe must exist, so the check cannot pass vacuously.
wipe_guarded() {
  local region="$1" guard line archive cond seen=0 in_fence=0 fence_prefix=''
  guard="$(first_fence_with "$region" 'tar tzf')"
  [ -n "$guard" ] || return 1
  grep -qF 'for a in $ARCHIVES' <<<"$guard" || return 1
  grep -qF 'test -s "$B/$a"' <<<"$guard" || return 1
  grep -qF 'tar tzf "$B/$a"' <<<"$guard" || return 1
  while IFS= read -r line; do
    if [[ "$line" == '```'* ]]; then
      in_fence=$((1 - in_fence)); fence_prefix=''; continue
    fi
    [ "$in_fence" -eq 1 ] || continue
    if [[ "$line" == *'rm -rf /data'* ]]; then
      seen=1
      archive="$(sed -n 's#.*tar xzf /backup/\([^ ]*\).*#\1#p' <<<"$line")"
      [ -n "$archive" ] || return 1
      if grep -qF "ARCHIVES=\"\$ARCHIVES $archive\"" <<<"$guard"; then
        # conditionally validated archive: the wipe must be conditional too
        cond="$(sed -n 's/^[[:space:]]*if \(.*\); then[[:space:]]*$/\1/p' <<<"$fence_prefix" | tail -n 1)"
        [ -n "$cond" ] || return 1
        case "$cond" in
          *"$archive"* | *MINIO*) ;;
          *) return 1 ;;
        esac
      else
        grep -qF "ARCHIVES=\"$archive" <<<"$guard" || return 1
      fi
    fi
    fence_prefix+="$line"$'\n'
  done <<<"$region"
  [ "$seen" -eq 1 ]
}

DRY_TS='20261218T000000Z'
# dry_run_case <label> <guard> <prod|dev> <setup> <want_rc> <want_err>
# setup: valid | corrupt | missing | corrupt-minio | manifest-skip | manifest-wants-minio
# Runs the guard EXTRACTED FROM THE RUNBOOK with <ts> substituted, then simulates
# the destructive step on a scratch target (rm + extract), never a docker volume.
dry_run_case() {
  local label="$1" guard="$2" suffix="$3" setup="$4" want_rc="$5" want_err="$6"
  local sb="$TMP/dry-$suffix-$setup" bdir rc why=''
  bdir="$sb/backups/$DRY_TS-$suffix"
  rm -rf "$sb"
  mkdir -p "$bdir" "$sb/target"
  printf 'canary\n' >"$sb/target/canary"
  printf 'restored\n' >"$sb/payload"
  tar czf "$bdir/uploads.tar.gz" -C "$sb" payload
  case "$setup" in
    corrupt)       printf 'not a tar\n' >"$bdir/uploads.tar.gz" ;;
    missing)       rm -f "$bdir/uploads.tar.gz" ;;
    corrupt-minio) printf 'not a tar\n' >"$bdir/minio.tar.gz" ;;
    manifest-skip)
      printf '  minio.tar.gz (skipped - local driver)\n' >"$bdir/manifest.txt"
      printf 'not a tar\n' >"$bdir/minio.tar.gz" ;;
    manifest-wants-minio)
      printf '  minio.tar.gz (10 bytes, object storage via vol)\n' >"$bdir/manifest.txt" ;;
  esac
  (
    cd "$sb" || exit 1
    eval "${guard//<ts>/$DRY_TS}" || exit 1
    rm -rf target/* target/..?* 2>/dev/null
    tar xzf "$bdir/uploads.tar.gz" -C target
  ) >"$sb/out" 2>"$sb/err"
  rc=$?
  if [ "$want_rc" -eq 0 ] && [ "$rc" -ne 0 ]; then why="rc=$rc(want 0);"; fi
  if [ "$want_rc" -ne 0 ] && [ "$rc" -eq 0 ]; then why="rc=0(want failure);"; fi
  if [ -n "$want_err" ] && ! grep -qF "$want_err" "$sb/err"; then why="$why no[$want_err];"; fi
  if [ "$want_rc" -eq 0 ]; then
    [ -f "$sb/target/payload" ] || why="$why not-restored;"
    [ ! -e "$sb/target/canary" ] || why="$why canary-survived;"
  else
    [ -f "$sb/target/canary" ] || why="$why target-touched;"
    [ ! -e "$sb/target/payload" ] || why="$why restored-anyway;"
  fi
  if [ -z "$why" ]; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$label"
  else
    fail=$((fail + 1)); printf 'FAIL %s: %s\n' "$label" "$why"
    sed 's/^/       | /' "$sb/err" | tail -n 5
  fi
}

# 1. The production restore region exists and uses the production compose only.
assert 'prod restore region present'                 test -n "$P"
assert 'prod path uses docker-compose.yml'           in_prod 'docker compose -f docker-compose.yml'
assert 'prod path never mentions the dev compose/env' not_in_prod 'docker-compose.dev'

# 2. Production is stopped before any restore, and only postgres is restarted.
assert 'prod stops the whole stack (not down -v)'    in_prod 'docker compose -f docker-compose.yml stop'
assert 'prod restarts only postgres'                  in_prod 'docker compose -f docker-compose.yml start postgres'
assert 'no down -v / volume rm in prod commands'      not_regex_prod 'down -v|volume rm'

# 3. Safe restore: scratch database, promoted by rename, never --clean on live.
assert 'prod creates a scratch database'             in_prod 'CREATE DATABASE'
assert 'prod never pg_restores into the live DB'     not_in_prod 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
assert 'prod restores with pg_restore'               in_prod 'pg_restore'
assert 'prod promotes the scratch DB with RENAME TO'  in_prod 'RENAME TO'
assert 'prod path has no drop/recreate option'       not_in_prod '--clean'
assert 'prod verifies the restored data'             in_prod 'SELECT count'
assert 'prod uses the prod uploads/minio volumes'    prod_volumes_ok
assert 'prod region never uses dev volume names'     not_in_prod 'avyd-dev'

# 4. No CODE BLOCK in the runbook may carry the drop/recreate option. Prose may
# name it as forbidden; a command line may not.
no_clean_in_fences() {
  awk '/^```/{inblock = !inblock; next} inblock && /--clean/{found=1} END{exit found?1:0}' "$DOC"
}
assert 'no drop/recreate option in any runbook code block' no_clean_in_fences

# 5. backup.sh verifies the archive with pg_restore --list and no longer
# advertises the unsafe drop/recreate restore in its header/manifest.
assert 'backup.sh runs pg_restore --list'            in_file 'pg_restore --list' "$BACKUP"
assert 'backup.sh writes a table-of-contents file'   in_file 'postgres.list.txt' "$BACKUP"
assert 'backup.sh never advertises the unsafe option' not_in_file '--clean' "$BACKUP"

# 6. A complete dev restore drill is documented and practiceable.
assert 'dev restore drill region present'            test -n "$D"
assert 'dev drill stops the dev stack'                in_dev 'docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml stop'
assert 'dev drill uses the dev minio volume'          in_dev 'avyd-dev_minio-dev-data'
assert 'dev drill restores, verifies and restarts'    dev_drill_complete

# 7. rollback.sh agrees that Prisma migrations are forward-only (there IS a
# migration runner at boot; a code rollback simply does not revert schema).
assert 'rollback.sh states migrations are forward-only' in_file 'forward-only' "$ROLLBACK"
assert 'rollback.sh drops the false no-migration-runner claim' not_in_file 'there is no migration runner' "$ROLLBACK"

# 8. Issue #342: every volume wipe in the restore regions is preceded by an
# archive validation (existence + readability) of the archive it restores; the
# mount uses the same $B directory that was validated (canonicalized once), and
# only after the guard ran in this shell (sentinel). MinIO presence follows
# manifest.txt, the authoritative record.
assert 'prod wipe is preceded by archive validation'  wipe_guarded "$P"
assert 'dev wipe is preceded by archive validation'   wipe_guarded "$D"
assert 'prod restore mounts the validated $B dir'     in_prod '"$B:/backup"'
assert 'dev restore mounts the validated $B dir'      in_dev '"$B:/backup"'
assert 'prod never mounts the raw $PWD/$B'            not_in_prod '"$PWD/$B:/backup"'
assert 'dev never mounts the raw $PWD/$B'             not_in_dev '"$PWD/$B:/backup"'
assert 'prod canonicalizes $B once before mounting'   in_prod 'B="$(cd -- "$B" && pwd)"'
assert 'dev canonicalizes $B once before mounting'    in_dev 'B="$(cd -- "$B" && pwd)"'
assert 'prod guard sets the validation sentinel'      in_prod 'B_VALIDATED=1'
assert 'prod restore requires the sentinel'           in_prod '[ "${B_VALIDATED:-}" = 1 ]'
assert 'dev guard sets the validation sentinel'       in_dev 'B_VALIDATED=1'
assert 'dev restore requires the sentinel'            in_dev '[ "${B_VALIDATED:-}" = 1 ]'
assert 'prod minio presence follows manifest.txt'     in_prod "grep -q 'minio.tar.gz (skipped'"
assert 'dev minio presence follows manifest.txt'      in_dev "grep -q 'minio.tar.gz (skipped'"
assert 'prod aborts when the manifest promises minio' in_prod 'ABORT: manifest indicates object storage'
assert 'dev aborts when the manifest promises minio'  in_dev 'ABORT: manifest indicates object storage'

# 9. Issue #342 dry run: execute each guard extracted from the runbook against a
# scratch target. Valid archive -> restored; missing/corrupt -> ABORT with the
# target (canary) untouched.
PROD_GUARD="$(first_fence_with "$P" 'tar tzf')"
DEV_GUARD="$(first_fence_with "$D" 'tar tzf')"
assert 'prod guard block extracted from the runbook'  test -n "$PROD_GUARD"
assert 'dev guard block extracted from the runbook'   test -n "$DEV_GUARD"
for side in prod dev; do
  if [ "$side" = prod ]; then guard="$PROD_GUARD"; else guard="$DEV_GUARD"; fi
  dry_run_case "$side guard restores a valid archive"          "$guard" "$side" valid         0 ''
  dry_run_case "$side guard aborts on a corrupt archive"       "$guard" "$side" corrupt       1 'ABORT: archive corrupt'
  dry_run_case "$side guard aborts on a missing archive"       "$guard" "$side" missing       1 'ABORT: archive missing'
  dry_run_case "$side guard aborts on a corrupt minio archive" "$guard" "$side" corrupt-minio 1 'ABORT: archive corrupt'
  dry_run_case "$side guard honours a manifest skip"           "$guard" "$side" manifest-skip 0 ''
  dry_run_case "$side guard aborts when manifest wants minio"  "$guard" "$side" manifest-wants-minio 1 'ABORT: manifest indicates object storage'
done

printf '\nharness: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
