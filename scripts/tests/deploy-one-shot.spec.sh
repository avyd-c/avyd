#!/usr/bin/env bash
# Regression harness for issue #42 — mocked docker/git/curl, never a live deploy.
# Runs the real scripts from a throwaway checkout with a fake PATH so every
# external command is canned and all state is local to this process.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-one-shot.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"

ln -s "$ROOT/scripts/deploy.sh" "$TMP/repo/scripts/deploy.sh"
ln -s "$ROOT/scripts/rollback.sh" "$TMP/repo/scripts/rollback.sh"
# #48: both scripts now source the built-asset smoke helper.
ln -s "$ROOT/scripts/smoke-assets.sh" "$TMP/repo/scripts/smoke-assets.sh"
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
  state="${!var:-running healthy}"
  # A forced recreate can change a service's state mid-run (#403): the `up`
  # branch below writes the flag, so the post-recreate health wait sees it.
  if [ -f "${MOCK_RECREATE_FLAG:-/nonexistent}" ]; then
    case " ${MOCK_RECREATE_SVCS:-} " in
      *" $key "*) state="${MOCK_RECREATE_STATE:-$state}" ;;
    esac
  fi
  printf '%s\n' "$state"
  exit 0
fi
if [ "$sub" != compose ]; then exit 0; fi
files=''
while [ "${1:-}" = -f ]; do files="$files ${2:-}"; shift 2; done
if [ -n "$files" ]; then printf '%s\n' "${files# }" >> "${MOCK_FILES_LOG:-/dev/null}"; fi
cmd="${1:-}"; shift || true
case "$cmd" in
  config)
    if [ "${1:-}" = --services ]; then
      if [ "${MOCK_PROFILE_GATE:-0}" = 1 ] \
        && [[ " ${COMPOSE_PROFILES:-} " != *" storage "* ]]; then
        # Issue #46: Compose hides profile-gated services until the profile is
        # enabled, so a script that never exports it cannot see minio at all.
        for s in ${MOCK_SVCS:-}; do
          case "$s" in minio|minio-init) ;; *) printf '%s\n' "$s" ;; esac
        done
      else
        printf '%s\n' "${MOCK_SVCS:-}"
      fi
    fi
    exit 0 ;;
  up)
    printf 'up COMPOSE_PROFILES=%s\n' "${COMPOSE_PROFILES:-<unset>}" >> "${MOCK_UP_LOG:-/dev/null}"
    printf 'up DEV_STORAGE_DRIVER=%s\n' "${DEV_STORAGE_DRIVER:-<unset>}" >> "${MOCK_UP_LOG:-/dev/null}"
    case " $* " in
      *' --force-recreate '*)
        printf 'up --force-recreate %s\n' "${!#}" >> "${MOCK_SEQ_LOG:-/dev/null}"
        : > "${MOCK_RECREATE_FLAG:-/dev/null}" ;;
      *) printf 'up\n' >> "${MOCK_SEQ_LOG:-/dev/null}" ;;
    esac
    exit 0 ;;
  ps) printf '%s\n' "${!#}"; exit 0 ;;
  port) printf '0.0.0.0:8080\n'; exit 0 ;;
  wait)
    printf '%s\n' "${1:-}" >> "${MOCK_WAIT_LOG:?}"
    exit "${MOCK_WAIT_RC:-0}" ;;
  exec)
    case "$*" in
      *'cat /etc/nginx/templates/default.conf.template')
        printf 'exec %s\n' "$*" >> "${MOCK_SEQ_LOG:-/dev/null}"
        printf '%s' "${MOCK_MOUNTED_TEMPLATE:-}"
        exit "${MOCK_TEMPLATE_CAT_RC:-0}" ;;
    esac
    printf 'exec %s\n' "$*" >> "${MOCK_SEQ_LOG:-/dev/null}"
    case "$*" in
      *' nginx -t') exit "${MOCK_NGINX_T_RC:-0}" ;;
      *' nginx -s reload') exit "${MOCK_NGINX_RELOAD_RC:-0}" ;;
    esac
    exit 0 ;;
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
ctype='text/plain'
size=100
case "$url" in
  # Readiness is a separate probe: a dead dependency makes it 503 even though
  # the process is still up and the greeting route still answers 200.
  *'/api/health/ready')
    case "${MOCK_READY:-ok}" in
      db)    body='{"statusCode":503,"success":false,"message":"unavailable","data":null}'; code=503 ;;
      redis) body='{"statusCode":503,"success":false,"message":"unavailable","data":null}'; code=503 ;;
      *)     body='{"statusCode":200,"success":true,"message":"ok","data":{"status":"ok","database":"up","cache":"up"}}'; code=200 ;;
    esac ;;
  *'/api/menu/public/__smoke__')
    if [ "${MOCK_SMOKE_D_CODE:-404}" = 404 ]; then
      body='{"success":true,"statusCode":404}'; code=404
    else
      # The regression that let a 500 envelope pass smoke D.
      body='{"success":false,"statusCode":500}'; code=500
    fi ;;
  *'/api/') body='{"success":true,"message":"Hello World!"}'; code=200 ;;
  *'/api') code=301; hdr=$'HTTP/1.1 301 Moved Permanently\r\nLocation: /api/' ;;
  # #48: the pages carry built assets, so the asset smoke has real work to do.
  */_next/static/chunks/main.js) code=200; ctype='application/javascript'; size=1234 ;;
  */admin/assets/index.js) code=200; ctype='text/javascript'; size=2048 ;;
  *'/admin/') body='<html><script src="/admin/assets/index.js"></script></html>'; code=200 ;;
  */) body='<html><script src="/_next/static/chunks/main.js"></script></html>'; code=200 ;;
  *) body=''; code=200 ;;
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
  : > "$TMP/up.log"
  : > "$TMP/seq.log"
  : > "$TMP/files.log"
  # The nginx template the stack mounts: one file on the host, and by default
  # the same content inside the container, so a case stays on the reload path
  # unless it opts into drift (#403). The TLS template has its own content so a
  # case can prove the compare follows NGINX_CONF_FILE.
  mkdir -p "$TMP/repo/nginx"
  printf '%s\n' "${RUN_HOST_TEMPLATE:-server { listen 80; }}" > "$TMP/repo/nginx/nginx.conf"
  printf '%s\n' "${RUN_TLS_HOST_TEMPLATE:-${RUN_HOST_TEMPLATE:-server { listen 80; }}}" \
    > "$TMP/repo/nginx/nginx-tls.conf"
  rm -f "$TMP/recreated.flag"
  {
    printf 'JWT_ACCESS_SECRET=x\n'
    printf 'JWT_REFRESH_SECRET=y\n'
    printf 'NEXT_PUBLIC_API_URL=/api\n'
    if [ -n "${RUN_NGINX_CONF_FILE:-}" ]; then
      if [ "${RUN_QUOTE_ENV:-0}" = 1 ]; then
        printf 'NGINX_CONF_FILE="%s"\n' "$RUN_NGINX_CONF_FILE"
      else
        printf 'NGINX_CONF_FILE=%s\n' "$RUN_NGINX_CONF_FILE"
      fi
    fi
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

  local out rc extra=()
  if [ -n "${RUN_COMPOSE_PROFILES:-}" ]; then
    extra=(COMPOSE_PROFILES="$RUN_COMPOSE_PROFILES")
  fi
  out="$(cd "$TMP/repo" && env PATH="$TMP/bin:$PATH" DEPLOY_TIMEOUT=2 \
    MOCK_WAIT_LOG="$TMP/wait.log" MOCK_WAIT_RC="${RUN_WAIT_RC:-0}" \
    MOCK_UP_LOG="$TMP/up.log" MOCK_PROFILE_GATE="${RUN_PROFILE_GATE:-0}" \
    MOCK_SEQ_LOG="$TMP/seq.log" MOCK_NGINX_T_RC="${RUN_NGINX_T_RC:-0}" \
    MOCK_NGINX_RELOAD_RC="${RUN_NGINX_RELOAD_RC:-0}" \
    MOCK_MOUNTED_TEMPLATE="${RUN_MOUNTED_TEMPLATE-${RUN_HOST_TEMPLATE:-server { listen 80; }}}" \
    MOCK_TEMPLATE_CAT_RC="${RUN_TEMPLATE_CAT_RC:-0}" \
    MOCK_RECREATE_FLAG="$TMP/recreated.flag" \
    MOCK_RECREATE_SVCS="${RUN_RECREATE_SVCS:-}" \
    MOCK_RECREATE_STATE="${RUN_RECREATE_STATE:-}" \
    MOCK_FILES_LOG="$TMP/files.log" \
    MOCK_SVCS="${RUN_SVCS:-}" MOCK_STATE_minio_init="${RUN_MINIO_STATE:-exited no-healthcheck}" \
    MOCK_STATE_minio="${RUN_MINIO_SVC_STATE:-running healthy}" \
    MOCK_STATE_nginx="${RUN_NGINX_STATE:-running healthy}" \
    MOCK_STATE_backend="${RUN_BACKEND_STATE:-running healthy}" \
    MOCK_READY="${RUN_READY:-ok}" MOCK_SMOKE_D_CODE="${RUN_SMOKE_D:-404}" \
    DEV_STORAGE_DRIVER="${RUN_SHELL_DEV_DRIVER:-}" \
    NGINX_CONF_FILE="${RUN_SHELL_NGINX_CONF_FILE:-}" \
    "${extra[@]}" "$TMP/repo/scripts/$script" "${RUN_TARGET:-prod}" 2>&1)" && rc=0 || rc=$?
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
  if [ -n "${RUN_EXPECT_TEXT:-}" ] && ! grep -qF "$RUN_EXPECT_TEXT" <<< "$out"; then
    why="$why no[$RUN_EXPECT_TEXT];"
  fi
  if [ -n "${RUN_FORBID_TEXT:-}" ] && grep -qF "$RUN_FORBID_TEXT" <<< "$out"; then
    why="$why has[$RUN_FORBID_TEXT];"
  fi
  if [ -n "${RUN_EXPECT_UP_STORAGE:-}" ]; then
    local up_storage=no
    grep -qF 'COMPOSE_PROFILES=storage' "$TMP/up.log" && up_storage=yes
    if [ "$up_storage" != "$RUN_EXPECT_UP_STORAGE" ]; then
      why="$why up-storage=$up_storage(want $RUN_EXPECT_UP_STORAGE);"
    fi
  fi
  if [ -n "${RUN_EXPECT_UP_DRIVER:-}" ] && \
    ! grep -qF "DEV_STORAGE_DRIVER=$RUN_EXPECT_UP_DRIVER" "$TMP/up.log"; then
    why="$why up-driver!=$RUN_EXPECT_UP_DRIVER;"
  fi
  if [ -n "${RUN_EXPECT_SEQ:-}" ]; then
    local seq
    seq="$(tr '\n' '>' < "$TMP/seq.log")"
    case "$seq" in
      *"$RUN_EXPECT_SEQ"*) ;;
      *) why="$why seq[$seq]!~[$RUN_EXPECT_SEQ];" ;;
    esac
  fi
  if [ -n "${RUN_FORBID_SEQ:-}" ] && grep -qF -- "$RUN_FORBID_SEQ" "$TMP/seq.log"; then
    why="$why seq-has[$RUN_FORBID_SEQ];"
  fi
  if [ -n "${RUN_EXPECT_COMPOSE_FILE:-}" ] && ! grep -qF -- "$RUN_EXPECT_COMPOSE_FILE" "$TMP/files.log"; then
    why="$why files!~[$RUN_EXPECT_COMPOSE_FILE];"
  fi
  if [ -n "${RUN_FORBID_COMPOSE_FILE:-}" ] && grep -qF -- "$RUN_FORBID_COMPOSE_FILE" "$TMP/files.log"; then
    why="$why files-has[$RUN_FORBID_COMPOSE_FILE];"
  fi
  # Exact file list (order included), so deploy and rollback are compared on
  # the whole selection rather than on one filename being present (#508).
  if [ -n "${RUN_EXPECT_COMPOSE_LIST:-}" ] && \
    ! grep -qxF -- "$RUN_EXPECT_COMPOSE_LIST" "$TMP/files.log"; then
    why="$why files-line!~[$RUN_EXPECT_COMPOSE_LIST];"
  fi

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

# 8-9. A dead database or cache must fail the readiness smoke even while the
# process still answers the greeting with 200 — this is issue #41's core case.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_READY=db \
  run_case deploy-readiness-db-down deploy.sh 1 no 'smoke A failed' FAIL
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_READY=redis \
  run_case deploy-readiness-redis-down deploy.sh 1 no 'smoke A failed' FAIL

# 10. The backend container itself can report unhealthy when its healthcheck
# probes readiness; the bounded health wait must not call that pending.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_BACKEND_STATE='running unhealthy' \
  run_case deploy-backend-unhealthy deploy.sh 1 no 'health deadline reached' FAIL

# 11-12. Smoke D must assert the 404 status, not just the envelope: a 500 from
# AllExceptionsFilter has the same two substrings and used to pass.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_SMOKE_D=500 \
  run_case deploy-smoke-d-500-envelope deploy.sh 1 no 'smoke D failed' FAIL
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_SMOKE_D=500 \
  run_case rollback-smoke-d-500-envelope rollback.sh 1 no 'smoke D failed' FAIL

# 13. Rollback uses the same readiness probe, so a rollback onto a stack with a
# dead dependency cannot report PASS.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_READY=db \
  run_case rollback-readiness-db-down rollback.sh 1 no 'smoke A failed' FAIL

# 14. Issue #46: an S3 rollback must enable the storage profile ITSELF — not
# rely on the caller having exported it — so `up` and `config --services` see
# minio/minio-init. This is the exact case the old rollback.sh got wrong.
RUN_PROFILE=s3 RUN_PROFILE_GATE=1 RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=0 \
  RUN_EXPECT_TEXT='profile: storage (STORAGE_DRIVER=s3 in .env)' \
  RUN_EXPECT_UP_STORAGE=yes \
  run_case rollback-s3-enables-storage-profile rollback.sh 0 yes 'RESULT          : PASS' PASS

# 15. Issue #46: with the profile on, minio is a real health candidate. A dead
# MinIO must fail the rollback; before the fix it was invisible and skipped.
RUN_PROFILE=s3 RUN_PROFILE_GATE=1 RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=0 \
  RUN_MINIO_SVC_STATE='exited no-healthcheck' \
  run_case rollback-s3-minio-unhealthy-fails rollback.sh 1 yes 'health deadline reached' FAIL

# 16. Issue #46: a local-driver rollback is untouched — no profile, no MinIO
# services, still PASS.
RUN_PROFILE=local RUN_PROFILE_GATE=1 RUN_SVCS="$LOCAL_SVCS" \
  RUN_FORBID_TEXT='profile: storage' RUN_EXPECT_UP_STORAGE=no \
  run_case rollback-local-profile-unchanged rollback.sh 0 no 'RESULT          : PASS' PASS

# 17. Issue #46: deploy is the reference behaviour — the same profile line and
# the same `up` environment, so rollback and deploy stay identical.
RUN_PROFILE=s3 RUN_PROFILE_GATE=1 RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=0 \
  RUN_EXPECT_TEXT='profile: storage (STORAGE_DRIVER=s3 in .env)' \
  RUN_EXPECT_UP_STORAGE=yes \
  run_case deploy-s3-enables-storage-profile deploy.sh 0 yes 'RESULT          : PASS' PASS
# 17-quoted. Issue #470: Compose strips the quotes, so STORAGE_DRIVER="s3" is
# the same driver and must select the storage profile exactly like the bare one.
RUN_PROFILE=s3 RUN_PROFILE_GATE=1 RUN_QUOTE_ENV=1 RUN_SVCS="$S3_SVCS" RUN_WAIT_RC=0 \
  RUN_EXPECT_TEXT='profile: storage (STORAGE_DRIVER=s3 in .env)' \
  RUN_EXPECT_UP_STORAGE=yes \
  run_case deploy-s3-quoted-enables-storage-profile deploy.sh 0 yes 'RESULT          : PASS' PASS

# 17a. Issue #344: the dev target must ignore STORAGE_DRIVER=s3 in the
#      production root .env — no storage profile, no MinIO services, still PASS.
RUN_TARGET=dev RUN_PROFILE=s3 RUN_PROFILE_GATE=1 RUN_SVCS="$LOCAL_SVCS" \
  RUN_FORBID_TEXT='profile: storage' RUN_EXPECT_UP_STORAGE=no \
  run_case deploy-dev-ignores-prod-storage-env deploy.sh 0 no 'RESULT          : PASS' PASS
# 17b. ... while DEV_STORAGE_DRIVER from the dev env file still enables it.
RUN_TARGET=dev RUN_PROFILE=local RUN_DEV_DRIVER=s3 RUN_PROFILE_GATE=1 \
  RUN_SVCS=$'nginx\nbackend\nfrontend\nminio' \
  RUN_EXPECT_TEXT='profile: storage (DEV_STORAGE_DRIVER=s3)' \
  RUN_EXPECT_UP_STORAGE=yes \
  run_case deploy-dev-honours-dev-storage-driver deploy.sh 0 no 'RESULT          : PASS' PASS
# 17c. rollback.sh carries the same copied block, so dev ignores the root .env
#      there too.
RUN_TARGET=dev RUN_PROFILE=s3 RUN_PROFILE_GATE=1 RUN_SVCS="$LOCAL_SVCS" \
  RUN_FORBID_TEXT='profile: storage' RUN_EXPECT_UP_STORAGE=no \
  run_case rollback-dev-ignores-prod-storage-env rollback.sh 0 no 'RESULT          : PASS' PASS
# 17d. The resolved driver is exported to Compose even when it exists only in
#      docker-compose.dev.env (no shell value), so script and stack agree.
RUN_TARGET=dev RUN_PROFILE=local RUN_DEV_DRIVER=s3 RUN_PROFILE_GATE=1 \
  RUN_SVCS=$'nginx\nbackend\nfrontend\nminio' \
  RUN_EXPECT_UP_STORAGE=yes RUN_EXPECT_UP_DRIVER=s3 \
  run_case deploy-dev-exports-resolved-driver deploy.sh 0 no 'RESULT          : PASS' PASS
# 17e. Precedence: a shell DEV_STORAGE_DRIVER wins over the dev env file.
RUN_TARGET=dev RUN_PROFILE=local RUN_DEV_DRIVER=local RUN_SHELL_DEV_DRIVER=s3 \
  RUN_PROFILE_GATE=1 RUN_SVCS=$'nginx\nbackend\nfrontend\nminio' \
  RUN_EXPECT_TEXT='profile: storage (DEV_STORAGE_DRIVER=s3)' \
  RUN_EXPECT_UP_STORAGE=yes RUN_EXPECT_UP_DRIVER=s3 \
  run_case deploy-dev-shell-driver-wins-over-file deploy.sh 0 no 'RESULT          : PASS' PASS

# 18-21. Issue #251: a deploy that only changed bind-mounted Nginx files does
# not recreate the nginx container, so deploy.sh must validate and then reload
# the running Nginx, in that order and only after `up`. The template compare
# runs first; here the host file and the container's copy match (#403).
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  RUN_EXPECT_SEQ='up>exec -T nginx cat /etc/nginx/templates/default.conf.template>exec -T nginx nginx -t>exec -T nginx nginx -s reload' \
  RUN_FORBID_SEQ='--force-recreate' \
  RUN_EXPECT_TEXT='nginx: config valid, reloaded' \
  run_case deploy-nginx-reload-after-up deploy.sh 0 no 'RESULT          : PASS' PASS
# 19. A config that fails nginx -t fails the deploy and is never reloaded.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_T_RC=1 \
  RUN_FORBID_SEQ='nginx -s reload' \
  run_case deploy-nginx-not-reloaded-when-test-fails deploy.sh 1 no 'nginx -t rejected' FAIL
# 20. A reload that fails after a passing nginx -t still fails the deploy.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_RELOAD_RC=1 \
  run_case deploy-nginx-reload-failure deploy.sh 1 no 'nginx -s reload failed' FAIL
# 21. Cold deploy: nginx not running yet -> skip the reload quietly.
RUN_PROFILE=local RUN_SVCS=$'backend\nfrontend' RUN_NGINX_STATE='exited no-healthcheck' \
  RUN_FORBID_SEQ='exec ' RUN_EXPECT_TEXT='nginx: not running yet, reload skipped' \
  run_case deploy-nginx-reload-skips-cold deploy.sh 0 no 'RESULT          : PASS' PASS

# 21a-21c. Issue #403: the template is a single-file bind mount, so the running
# container keeps the OLD inode after a checkout and envsubst never re-runs. A
# differing host template must force-recreate nginx (never validate/reload the
# stale rendered config), and the deploy must wait for the new one to be
# healthy; a matching template keeps the cheap reload path above.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  RUN_HOST_TEMPLATE='server { listen 80; }' RUN_MOUNTED_TEMPLATE='server { listen 8080; }' \
  RUN_EXPECT_SEQ='exec -T nginx cat /etc/nginx/templates/default.conf.template>up --force-recreate nginx' \
  RUN_FORBID_SEQ='nginx -s reload' \
  RUN_EXPECT_TEXT='nginx: recreated from the current template and healthy' \
  run_case deploy-nginx-recreated-on-template-drift deploy.sh 0 no 'RESULT          : PASS' PASS
# 21b. Same content on both sides -> no recreate, reload as before (#251).
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  RUN_HOST_TEMPLATE='server { listen 80; }' RUN_MOUNTED_TEMPLATE='server { listen 80; }' \
  RUN_FORBID_SEQ='--force-recreate' \
  RUN_EXPECT_SEQ='exec -T nginx nginx -t>exec -T nginx nginx -s reload' \
  RUN_EXPECT_TEXT='nginx: config valid, reloaded' \
  run_case deploy-nginx-reload-when-template-matches deploy.sh 0 no 'RESULT          : PASS' PASS
# 21c. A recreated nginx that never becomes healthy fails the deploy instead of
# reporting success against the old edge.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  RUN_HOST_TEMPLATE='server { listen 80; }' RUN_MOUNTED_TEMPLATE='server { listen 8080; }' \
  RUN_RECREATE_SVCS=nginx RUN_RECREATE_STATE='running unhealthy' \
  RUN_FORBID_SEQ='nginx -s reload' \
  run_case deploy-nginx-recreate-unhealthy deploy.sh 1 no 'nginx did not become healthy' FAIL
# 21d. The compare follows NGINX_CONF_FILE: with the TLS template selected a
# matching nginx-tls.conf reloads even though nginx.conf differs (#403 covers
# whichever template the single-file mount points at).
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_CONF_FILE=nginx-tls.conf \
  RUN_HOST_TEMPLATE='server { listen 80; }' RUN_TLS_HOST_TEMPLATE='server { listen 443 ssl; }' \
  RUN_MOUNTED_TEMPLATE='server { listen 443 ssl; }' \
  RUN_FORBID_SEQ='--force-recreate' RUN_EXPECT_TEXT='nginx: config valid, reloaded' \
  run_case deploy-nginx-tls-template-compared deploy.sh 0 no 'RESULT          : PASS' PASS

# 22-25. Issue #340: rollback.sh must select the same compose file list as
# deploy.sh, so a rollback on a TLS stack keeps the 443 host mapping (#214).
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_CONF_FILE=nginx-tls.conf \
  RUN_EXPECT_COMPOSE_FILE=docker-compose.tls.yml \
  run_case rollback-nginx-tls-overlay rollback.sh 0 no 'RESULT          : PASS' PASS
# 23. deploy.sh is the reference: the same .env selects the overlay there too.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_CONF_FILE=nginx-tls.conf \
  RUN_EXPECT_COMPOSE_FILE=docker-compose.tls.yml \
  run_case deploy-nginx-tls-overlay deploy.sh 0 no 'RESULT          : PASS' PASS
# 23-quoted. Issue #470: NGINX_CONF_FILE="nginx-tls.conf" is the same value to
# Compose after unquoting, so the TLS overlay is still selected.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_CONF_FILE=nginx-tls.conf \
  RUN_QUOTE_ENV=1 RUN_EXPECT_COMPOSE_FILE=docker-compose.tls.yml \
  run_case deploy-nginx-tls-overlay-quoted deploy.sh 0 no 'RESULT          : PASS' PASS
# 24. HTTP-only (the default): the exact base list, and no overlay.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  RUN_EXPECT_COMPOSE_LIST='docker-compose.yml' \
  RUN_FORBID_COMPOSE_FILE=docker-compose.tls.yml \
  run_case rollback-http-no-tls-overlay rollback.sh 0 no 'RESULT          : PASS' PASS
# 25. The dev stack stays HTTP-only even when the root .env selects TLS: the
# exact dev base list, never the prod file or the overlay.
RUN_TARGET=dev RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_CONF_FILE=nginx-tls.conf \
  RUN_EXPECT_COMPOSE_LIST='docker-compose.dev.yml' \
  RUN_FORBID_COMPOSE_FILE=docker-compose.tls.yml \
  run_case rollback-dev-never-tls-overlay rollback.sh 0 no 'RESULT          : PASS' PASS

# 25a-25h. Issue #508: an exported NGINX_CONF_FILE is the documented deploy
# interface, but rollback.sh read only .env, so a TLS rollback silently ran
# without docker-compose.tls.yml and its HTTP smoke still passed. Both scripts
# must select the SAME exact file list for the same environment: shell value
# first, then .env (unquoted), no overlay when neither is set, and the shell
# value wins when both are set.
for script in deploy.sh rollback.sh; do
  RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_SHELL_NGINX_CONF_FILE=nginx-tls.conf \
    RUN_EXPECT_COMPOSE_LIST='docker-compose.yml docker-compose.tls.yml' \
    run_case "$script-nginx-tls-from-shell" "$script" 0 no 'RESULT          : PASS' PASS
  RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_CONF_FILE=nginx-tls.conf \
    RUN_EXPECT_COMPOSE_LIST='docker-compose.yml docker-compose.tls.yml' \
    run_case "$script-nginx-tls-from-env" "$script" 0 no 'RESULT          : PASS' PASS
  RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
    RUN_EXPECT_COMPOSE_LIST='docker-compose.yml' \
    RUN_FORBID_COMPOSE_FILE=docker-compose.tls.yml \
    run_case "$script-nginx-http-no-overlay" "$script" 0 no 'RESULT          : PASS' PASS
  RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_CONF_FILE=nginx.conf \
    RUN_SHELL_NGINX_CONF_FILE=nginx-tls.conf \
    RUN_EXPECT_COMPOSE_LIST='docker-compose.yml docker-compose.tls.yml' \
    run_case "$script-nginx-tls-shell-wins-over-env" "$script" 0 no 'RESULT          : PASS' PASS
done
# 25i. The .env path still goes through env_value, so a quoted
# NGINX_CONF_FILE="nginx-tls.conf" selects the overlay on rollback too (#470).
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_CONF_FILE=nginx-tls.conf RUN_QUOTE_ENV=1 \
  RUN_EXPECT_COMPOSE_LIST='docker-compose.yml docker-compose.tls.yml' \
  run_case rollback-nginx-tls-from-env-quoted rollback.sh 0 no 'RESULT          : PASS' PASS

# 26-29. Issue #340: rollback.sh runs the same #251 nginx -t then reload step
# as deploy.sh, in the same order and with the same failure semantics.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  RUN_EXPECT_SEQ='up>exec -T nginx cat /etc/nginx/templates/default.conf.template>exec -T nginx nginx -t>exec -T nginx nginx -s reload' \
  RUN_EXPECT_TEXT='nginx: config valid, reloaded' \
  run_case rollback-nginx-reload-after-up rollback.sh 0 no 'RESULT          : PASS' PASS
# 27. A config that fails nginx -t fails the rollback and is never reloaded.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_T_RC=1 \
  RUN_FORBID_SEQ='nginx -s reload' \
  run_case rollback-nginx-not-reloaded-when-test-fails rollback.sh 1 no 'nginx -t rejected' FAIL
# 28. A reload that fails after a passing nginx -t still fails the rollback.
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" RUN_NGINX_RELOAD_RC=1 \
  run_case rollback-nginx-reload-failure rollback.sh 1 no 'nginx -s reload failed' FAIL
# 29. Cold rollback: nginx not running yet -> skip the reload quietly.
RUN_PROFILE=local RUN_SVCS=$'backend\nfrontend' RUN_NGINX_STATE='exited no-healthcheck' \
  RUN_FORBID_SEQ='exec ' RUN_EXPECT_TEXT='nginx: not running yet, reload skipped' \
  run_case rollback-nginx-reload-skips-cold rollback.sh 0 no 'RESULT          : PASS' PASS

# 30-31. Issue #469: rollback applies the template like deploy (#403).
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  RUN_HOST_TEMPLATE='server { listen 80; }' RUN_MOUNTED_TEMPLATE='server { listen 8080; }' \
  RUN_EXPECT_SEQ='exec -T nginx cat /etc/nginx/templates/default.conf.template>up --force-recreate nginx' \
  RUN_EXPECT_TEXT='nginx: recreated from the current template and healthy' \
  run_case rollback-nginx-recreated-on-template-drift rollback.sh 0 no 'RESULT          : PASS' PASS
# 31. Same content on both sides -> no recreate, reload as before (#251).
RUN_PROFILE=local RUN_SVCS="$LOCAL_SVCS" \
  RUN_HOST_TEMPLATE='server { listen 80; }' RUN_MOUNTED_TEMPLATE='server { listen 80; }' \
  RUN_FORBID_SEQ='--force-recreate' RUN_EXPECT_TEXT='nginx: config valid, reloaded' \
  run_case rollback-nginx-reload-when-template-matches rollback.sh 0 no 'RESULT          : PASS' PASS

printf '\nharness: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
