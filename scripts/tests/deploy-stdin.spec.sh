#!/usr/bin/env bash
# Regression harness for issue #287 — mocked docker/git/curl, never a live deploy.
#
# The Deploy workflow runs its remote step as `ssh ... "bash -s"` with the whole
# script on stdin. Compose's `up` and `exec` attach stdin to the container, so a
# deploy script that lets a child read stdin swallows whatever the caller's bash
# has not read yet: the caller stops at that line and exits 0, silently skipping
# the workflow's /admin/ smoke and the .git/avyd-last-good-sha write.
#
# This harness reproduces exactly that shape: a caller script is piped into
# `bash -s`, the mocked docker drains stdin on `up`/`exec`, and the caller must
# still reach the line after the deploy/rollback call.
#
# Run:  bash scripts/tests/deploy-stdin.spec.sh
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-deploy-stdin.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"

for s in deploy.sh rollback.sh smoke-assets.sh; do
  ln -s "$ROOT/scripts/$s" "$TMP/repo/scripts/$s"
done
printf '#!/usr/bin/env bash\nexit 0\n' > "$TMP/repo/scripts/preflight.sh"
chmod +x "$TMP/repo/scripts/preflight.sh"

# Compose attaches the caller's stdin to the container; `cat >/dev/null` is the
# smallest faithful stand-in and is what drains the caller's script.
cat > "$TMP/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -uo pipefail
sub="${1:-}"; shift || true
if [ "$sub" = inspect ]; then
  cid="${!#}"; key="${cid//-/_}"; var="MOCK_STATE_$key"
  printf '%s\n' "${!var:-running healthy}"; exit 0
fi
if [ "$sub" != compose ]; then exit 0; fi
if [ "${1:-}" = -f ]; then shift 2; fi
cmd="${1:-}"; shift || true
case "$cmd" in
  config) [ "${1:-}" = --services ] && printf '%s\n' "${MOCK_SVCS:-}"; exit 0 ;;
  up)     cat >/dev/null; printf 'up\n' >> "${MOCK_SEQ_LOG:-/dev/null}"; exit 0 ;;
  exec)   cat >/dev/null; printf 'exec %s\n' "$*" >> "${MOCK_SEQ_LOG:-/dev/null}"; exit 0 ;;
  ps)     printf '%s\n' "${!#}"; exit 0 ;;
  port)   printf '0.0.0.0:8080\n'; exit 0 ;;
  wait)   printf '%s\n' "${1:-}" >> "${MOCK_WAIT_LOG:?}"; exit "${MOCK_WAIT_RC:-0}" ;;
  *)      exit 0 ;;
esac
MOCK

cat > "$TMP/bin/curl" <<'MOCK'
#!/usr/bin/env bash
set -uo pipefail
url="${!#}"
wfmt=''
for ((i = 1; i <= $#; i++)); do
  if [ "${!i}" = -w ]; then j=$((i + 1)); wfmt="${!j}"; fi
done
hdr=''; ctype='text/plain'; size=100
case "$url" in
  *'/api/health/ready') body='{"statusCode":200,"success":true,"message":"ok","data":{"status":"ok","database":"up","cache":"up"}}'; code=200 ;;
  *'/api/menu/public/__smoke__') body='{"success":true,"statusCode":404}'; code=404 ;;
  *'/api') code=301; hdr=$'HTTP/1.1 301 Moved Permanently\r\nLocation: /api/' ;;
  */_next/static/chunks/main.js) ctype='application/javascript'; size=1234; code=200 ;;
  */admin/assets/index.js) ctype='text/javascript'; size=2048; code=200 ;;
  *'/admin/') body='<html><script src="/admin/assets/index.js"></script></html>'; code=200 ;;
  */) body='<html><script src="/_next/static/chunks/main.js"></script></html>'; code=200 ;;
  *) code=200 ;;
esac
if [ -n "$hdr" ]; then printf '%s\r\n\r\n' "$hdr"; exit 0; fi
if [[ " $* " == *' -o /dev/null '* ]]; then
  if [[ "$wfmt" == *content_type* ]]; then printf '%s\n%s\n%s\n' "$code" "$ctype" "$size"; else printf '%s\n' "$code"; fi
  exit 0
fi
if [[ "$wfmt" == *http_code* ]]; then printf '%s\n%s\n' "$body" "$code"; else printf '%s\n' "$body"; fi
MOCK

cat > "$TMP/bin/git" <<'MOCK'
#!/usr/bin/env bash
cmd="${1:-}"
case "$cmd" in
  rev-parse) case "${!#}" in HEAD) printf 'abc1234\n' ;; *) printf '1111111111111111111111111111111111111111\n' ;; esac ;;
  log) printf 'abc1234 mock commit\n' ;;
esac
exit 0
MOCK

chmod +x "$TMP/bin/docker" "$TMP/bin/curl" "$TMP/bin/git"

pass=0
fail=0
SVCS=$'nginx\nbackend\nfrontend'

caller_case() { # <label> <script> <marker>
  local label="$1" script="$2" marker="$3"
  : > "$TMP/wait.log"; : > "$TMP/seq.log"
  printf 'JWT_ACCESS_SECRET=x\nJWT_REFRESH_SECRET=y\nNEXT_PUBLIC_API_URL=/api\n' > "$TMP/repo/.env"

  # Unquoted delimiter: $TMP, $script and $marker expand into the caller script
  # that bash -s reads from the pipe, exactly like the workflow's heredoc.
  local out rc
  out="$(cat <<SCRIPT | env PATH="$TMP/bin:$PATH" DEPLOY_TIMEOUT=2 MOCK_SVCS="$SVCS" \
    MOCK_WAIT_LOG="$TMP/wait.log" MOCK_SEQ_LOG="$TMP/seq.log" bash -s 2>&1
set -euo pipefail
cd "$TMP/repo"
./scripts/$script prod > /dev/null 2>&1
printf '%s\n' "$marker"
SCRIPT
)" && rc=0 || rc=$?

  local why=''
  [ "$rc" -eq 0 ] || why="$why rc=$rc(want 0);"
  grep -qF "$marker" <<< "$out" || why="$why caller-line-after-$script-lost;"
  if [ -z "$why" ]; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$label"
  else
    fail=$((fail + 1)); printf 'FAIL %s:%s\n' "$label" "$why"
    printf '%s\n' "$out" | sed 's/^/       | /' | tail -n 6
  fi
}

# The deploy script runs `up` (and `exec -T nginx nginx -s reload`); the rollback
# script runs `up` too. Both must leave the caller's stdin alone.
caller_case deploy-keeps-caller-script deploy.sh CALLER-AFTER-DEPLOY
caller_case rollback-keeps-caller-script rollback.sh CALLER-AFTER-ROLLBACK

printf '\nharness: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
