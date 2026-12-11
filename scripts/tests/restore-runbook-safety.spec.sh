#!/usr/bin/env bash
# Regression harness for issue #47 — TEXT/GREP ONLY.
#
# It never runs a restore, psql, pg_restore, compose stop/up, or any destructive
# command. It only reads the runbook and the two scripts and asserts that the
# documented PRODUCTION path is safe: prod compose, whole-stack stop, restore
# into a scratch database (never the live DB), explicit verification, and no
# drop/recreate-on-restore option against live data. A dev restore drill must be
# documented so the path is practiceable.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
DOC="$ROOT/docs/06-infrastructure/backup-restore.md"
BACKUP="$ROOT/scripts/backup.sh"
ROLLBACK="$ROOT/scripts/rollback.sh"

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
in_file()     { grep -qF -- "$1" "$2"; }
not_in_file() { ! grep -qF -- "$1" "$2"; }
not_regex_prod() { ! grep -qE -- "$1" <<<"$P"; }
dev_drill_complete() {
  grep -qF 'pg_restore' <<<"$D" || return 1
  grep -qi 'select' <<<"$D" || return 1
  grep -qF 'up -d' <<<"$D"
}
prod_volumes_ok() { in_prod 'avyd_uploads-data' && in_prod 'avyd_minio-data'; }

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

printf '\nharness: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
