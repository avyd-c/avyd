#!/usr/bin/env bash
#
# avyd deploy-staleness guard (#472) — may this automatic deploy run?
#
# The Deploy workflow triggers on `workflow_run` of CI for main and deploys the
# commit CI ran on (github.event.workflow_run.head_sha). Two pushes to main can
# finish CI out of order: the older run may complete last, deploy over a newer
# one and overwrite .git/avyd-last-good-sha with an older commit. This script
# compares the deploy target with the current tip of main and tells the
# workflow to SKIP the automatic deploy when they differ.
#
# A manual workflow_dispatch deliberately bypasses this check: redeploying an
# older ref (a tag, a known-good commit) is the point of that button.
#
#   ./scripts/deploy-staleness.sh <target-sha> <main-tip-sha>
#
# Exit codes:
#   0   the target is the current main tip; the automatic deploy may run
#   2   bad usage, or an argument that is not a full 40-character lowercase
#       hex SHA
#   75  the target is not the current main tip; SKIP the automatic deploy
#       (75 = EX_TEMPFAIL: "not now", not an error in this run)
#
# Deliberately pure: no git, no network, no Docker. The workflow resolves the
# main tip with `gh api` and passes both SHAs in, so every branch here is
# testable with fixture SHAs (scripts/tests/deploy-staleness.spec.sh).

set -euo pipefail

usage() {
  printf 'usage: %s <target-sha> <main-tip-sha>\n' "$0" >&2
}

is_full_sha() { # <value> — exactly 40 lowercase hex characters
  case "$1" in
    '' | *[!0-9a-f]*) return 1 ;;
  esac
  [ "${#1}" -eq 40 ]
}

if [ "$#" -ne 2 ]; then
  usage
  exit 2
fi

TARGET_SHA="$1"
MAIN_TIP_SHA="$2"

for sha in "$TARGET_SHA" "$MAIN_TIP_SHA"; do
  if ! is_full_sha "$sha"; then
    printf 'deploy-staleness.sh: not a full 40-character lowercase hex SHA: %s\n' \
      "$sha" >&2
    usage
    exit 2
  fi
done

if [ "$TARGET_SHA" = "$MAIN_TIP_SHA" ]; then
  printf 'OK: target %s is the current main tip; the automatic deploy may run\n' \
    "${TARGET_SHA:0:7}"
  exit 0
fi

printf 'SKIP: target %s is not the current main tip (%s) - an older deploy would overwrite a newer one\n' \
  "${TARGET_SHA:0:7}" "${MAIN_TIP_SHA:0:7}"
exit 75
