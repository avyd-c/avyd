#!/usr/bin/env bash
# Regression harness for issue #42 — mocked docker/git/curl, never a live deploy.
# Runs the real scripts from a throwaway checkout with a fake PATH so every
# external command is canned and all state is local to this process.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d /tmp/opencode/avyd-one-shot.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"

ln -s "$ROOT/scripts/deploy.sh" "$TMP/repo/scripts/deploy.sh"
ln -s "$ROOT/scripts/rollback.sh" "$TMP/repo/scripts/rollback.sh"
printf '#!/usr/bin/env bash\nexit 0\n' > "$TMP/repo/scripts/preflight.sh"
chmod +x "$TMP/repo/scripts/preflight.sh"

cat > "$TMP/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -uo pipefail
sub="${1:-}"; shift || true
if [ "$sub" = inspect ]; then
  cid="${!#}"
  key="${cid//-/_}"
  var="MOCK_STATE_$key"
  printf '%s\n' "${!var:-running healthy}"
  exit 0
fi
if [ "$sub" != compose ]; then exit 0; fi
if [ "${1:-}" = -f ]; then shift 2; fi
cmd="${1:-}"; shift || true
case "$cmd" in
  config)
    if [ "${1:-}" = --services ]; then printf '%s\n' "${MOCK_SVCS:-}"; fi
    exit 0 ;;
  up) exit 0 ;;
  ps) printf '%s\n' "${!#}"; exit 0 ;;
  port) printf '0.0.0.0:8080\n'; exit 0 ;;
  wait)
    printf '%s\n' "${1:-}" >> "${MOCK_WAIT_LOG:?}"
    exit "${MOCK_WAIT_RC:-0}" ;;
  *) exit 0 ;;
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
hdr=''
case "$url" in
  *'/api/menu/public/__smoke__') body='{"success":true,"statusCode":404}'; code=404 ;;
  *'/api/') body='{"success":true,"message":"Hello World!"}'; code=200 ;;
  *'/api') code=301; hdr=$'HTTP/1.1 301 Moved Permanently\r\nLocation: /api/' ;;
  *) body=''; code=200 ;;
esac
if [ -n "$hdr" ]; then printf '%s\r\n\r\n' "$hdr"; exit 0; fi
if [[ " $* " == *' -o /dev/null '* ]]; then printf '%s\n' "$code"; exit 0; fi
if [[ "$wfmt" == *http_code* ]]; then printf '%s\n%s\n' "$body" "$code"; else printf '%s\n' "$body"; fi
MOCK

cat > "$TMP/bin/git" <<'MOCK'
#!/usr/bin/env bash
cmd="${1:-}"
case "$cmd" in
  rev-parse)
    case "${!#}" in
      HEAD) printf 'abc1234\n' ;;
      HEAD~1) printf 'def5678\n' ;;
      *) printf '1111111111111111111111111111111111111111\n' ;;
    esac ;;
  log) printf 'abc1234 mock commit\n' ;;
  checkout) printf 'mock checkout: %s\n' "$*" ;;
esac
exit 0
MOCK

chmod +x "$TMP/bin/docker" "$TMP/bin/curl" "$TMP/bin/git"

pass=0
fail=0

run_case() { # <label> <script> <expect rc> <expect wait yes|no> [cause substring] [expect PASS|FAIL]
  local label="$1" script="$2" want_rc="$3" want_wait="$4" cause="${5:-}" want_result="${6:-}"
  : > "$TMP/wait.log"
  {
    printf 'JWT_ACCESS_SECRET=x\n'
    printf 'JWT_REFRESH_SECRET=y\n'
    printf 'NEXT_PUBLIC_API_URL=/api\n'
    if [ "${RUN_PROFILE:-local}" = s3 ]; then printf 'STORAGE_DRIVER=s3\n'; fi
  } > "$TMP/repo/.env"

  local out rc extra=()
  if [ -n "${RUN_COMPOSE_PROFILES:-}" ]; then
    extra=(COMPOSE_PROFILES="$RUN_COMPOSE_PROFILES")
  fi
  out="$(cd "$TMP/repo" && env PATH="$TMP/bin:$PATH" DEPLOY_TIMEOUT=2 \
    MOCK_WAIT_LOG="$TMP/wait.log" MOCK_WAIT_RC="${RUN_WAIT_RC:-0}" \
    MOCK_SVCS="${RUN_SVCS:-}" MOCK_STATE_minio_init="${RUN_MINIO_STATE:-exited no-healthcheck}" \
    MOCK_STATE_backend="${RUN_BACKEND_STATE:-running healthy}" \
    "${extra[@]}" "$TMP/repo/scripts/$script" prod 2>&1)" && rc=0 || rc=$?
  out="${out//$'\r'/}"

  local why=''
  if [ "$rc" -ne "$want_rc" ]; then why="$why rc=$rc(want $want_rc);"; fi
  local waited=no
  [ -s "$TMP/wait.log" ] && waited=yes
  if [ "$waited" != "$want_wait" ]; then why="$why wait=$waited(want $want_wait);"; fi
  if [ -n "$want_result" ] && ! grep -qF "RESULT          : $want_result" <<< "$out"; then
    why="$why result!=$want_result;"
  fi
  if [ -n "$cause" ] && ! grep -qF "$cause" <<< "$out"; then why="$why no[$cause];"; fi

  if [ -z "$why" ]; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$label"
  else
    fail=$((fail + 1)); printf 'FAIL %s:%s\n' "$label" "$why"
    printf '%s\n' "$out" | sed 's/^/       | /' | tail -n 10
  fi
}

S3_SVCS=$'nginx\nbackend\nfrontend\nminio\nminio-init'
LOCAL_SVCS=$'nginx\nbackend\nfrontend'

# 1. s3 deploy: one-shot exited 0 must not keep the health loop pending.
RUN_PROFILE=s3 RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=0 \
  run_case deploy-s3-ok deploy.sh 0 yes 'RESULT          : PASS' PASS
# 2. s3 deploy: non-zero one-shot exit must fail, with its code in the cause.
RUN_PROFILE=s3 RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=7 \
  run_case deploy-s3-init-fails deploy.sh 1 yes 'exited with code 7' FAIL
# 3. rollback with the storage profile active: same skip + same exit check.
RUN_PROFILE=local RUN_COMPOSE_PROFILES=storage RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=0 \
  run_case rollback-s3-ok rollback.sh 0 yes 'RESULT          : PASS' PASS
# 4. rollback: non-zero one-shot exit fails too.
RUN_PROFILE=local RUN_COMPOSE_PROFILES=storage RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=7 \
  run_case rollback-s3-init-fails rollback.sh 1 yes 'exited with code 7' FAIL
# 5. non-s3 path is untouched: no wait call, still PASS.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  run_case deploy-local-unchanged deploy.sh 0 no 'RESULT          : PASS' PASS
# 6. regression: a non-one-shot service still fails the health deadline.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_BACKEND_STATE='exited no-healthcheck' \
  run_case deploy-other-service-still-checked deploy.sh 1 no 'health deadline reached' FAIL
# 7. a hung one-shot fails when the bounded wait expires, not by hanging forever.
RUN_PROFILE=s3 RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=124 \
  run_case deploy-s3-init-timeout deploy.sh 1 yes 'did not exit within 2s' FAIL

printf '\nharness: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
