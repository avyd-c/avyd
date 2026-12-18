#!/usr/bin/env bash
# Regression harness for issue #48 — mocked curl/docker/git, never a live deploy.
# It runs the real deploy.sh / rollback.sh / preflight.sh from a throwaway
# checkout with a fake PATH, so no asset request ever leaves this process.
#
# Run:  bash scripts/tests/smoke-assets.spec.sh
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-smoke-assets.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"

for s in deploy.sh rollback.sh smoke-assets.sh; do
  ln -s "$ROOT/scripts/$s" "$TMP/repo/scripts/$s"
done
# The deploy scripts' preflight is stubbed here; preflight itself is exercised
# directly by the dedicated cases at the bottom of this harness.
printf '#!/usr/bin/env bash\nexit 0\n' > "$TMP/repo/scripts/preflight.sh"
chmod +x "$TMP/repo/scripts/preflight.sh"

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
  up)     exit 0 ;;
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
printf '%s\n' "$url" >> "${MOCK_CURL_LOG:-/dev/null}"
wfmt=''
for ((i = 1; i <= $#; i++)); do
  if [ "${!i}" = -w ]; then j=$((i + 1)); wfmt="${!j}"; fi
done
hdr=''; body=''; code=200; ctype='text/plain'; size=100
front_html="${MOCK_FRONT_HTML:-<html><head><link rel=\"stylesheet\" href=\"/_next/static/css/app.css\"></head><body><script src=\"/_next/static/chunks/main.js\"></script><script src=\"https://cdn.example.com/tracker.js\"></script></body></html>}"
admin_html="${MOCK_ADMIN_HTML:-<html><head><link rel=\"stylesheet\" href=\"/admin/assets/index.css\"></head><body><script type=\"module\" src=\"/admin/assets/index.js\"></script></body></html>}"
case "$url" in
  *'/api/health/ready')
    body='{"statusCode":200,"success":true,"message":"ok","data":{"status":"ok","database":"up","cache":"up"}}'; code=200 ;;
  *'/api/menu/public/__smoke__') body='{"success":true,"statusCode":404}'; code=404 ;;
  *'/api') code=301; hdr=$'HTTP/1.1 301 Moved Permanently\r\nLocation: /api/' ;;
  */admin/assets/index.js) code=${MOCK_ADMIN_JS_CODE:-200}; ctype=${MOCK_ADMIN_JS_TYPE:-text/javascript}; size=${MOCK_ADMIN_JS_SIZE:-2048} ;;
  */admin/assets/index.css) code=${MOCK_ADMIN_CSS_CODE:-200}; ctype=${MOCK_ADMIN_CSS_TYPE:-text/css}; size=${MOCK_ADMIN_CSS_SIZE:-512} ;;
  */_next/static/chunks/main.js) code=${MOCK_JS_CODE:-200}; ctype=${MOCK_JS_TYPE:-application/javascript}; size=${MOCK_JS_SIZE:-1234} ;;
  */_next/static/css/app.css) code=${MOCK_CSS_CODE:-200}; ctype=${MOCK_CSS_TYPE:-text/css}; size=${MOCK_CSS_SIZE:-567} ;;
  *'/admin/') body="$admin_html"; code=${MOCK_ADMIN_HTML_CODE:-200} ;;
  # A URL ending in a bare dot is a truncated stub, never a real file: this is
  # what a Next.js flight-payload chunk split leaves behind (#286).
  *.)        code=404 ;;
  */)        body="$front_html"; code=${MOCK_FRONT_HTML_CODE:-200} ;;
  *)         code=200 ;;
esac
if [ -n "$hdr" ]; then printf '%s\r\n\r\n' "$hdr"; exit 0; fi
if [[ " $* " == *' -o /dev/null '* ]]; then
  case "$wfmt" in
    *content_type*) printf '%s\n%s\n%s\n' "$code" "$ctype" "$size" ;;
    *)              printf '%s\n' "$code" ;;
  esac
  exit 0
fi
if [[ "$wfmt" == *http_code* ]]; then printf '%s\n%s\n' "$body" "$code"; else printf '%s\n' "$body"; fi
MOCK

cat > "$TMP/bin/git" <<'MOCK'
#!/usr/bin/env bash
cmd="${1:-}"
case "$cmd" in
  rev-parse) case "${!#}" in HEAD) printf 'abc1234\n' ;; HEAD~1) printf 'def5678\n' ;; *) printf '1111111111111111111111111111111111111111\n' ;; esac ;;
  log)       printf 'abc1234 mock commit\n' ;;
  checkout)
    printf 'mock checkout: %s\n' "$*"
    # A rollback checks out the good commit BEFORE its smoke walk. Simulate the
    # helper disappearing from the working tree at that moment.
    [ -z "${MOCK_REMOVE_HELPER_PATH:-}" ] || rm -f -- "$MOCK_REMOVE_HELPER_PATH"
    ;;
esac
exit 0
MOCK
chmod +x "$TMP/bin/docker" "$TMP/bin/curl" "$TMP/bin/git"

pass=0
fail=0
SVCS=$'nginx\nbackend\nfrontend'

run_case() { # <label> <script> <expect rc> <cause substring> [expect PASS|FAIL] [forbidden curl substring]
  local label="$1" script="$2" want_rc="$3" cause="${4:-}" want_result="${5:-}" forbid_curl="${6:-}"
  : > "$TMP/wait.log"; : > "$TMP/curl.log"
  {
    printf 'JWT_ACCESS_SECRET=x\nJWT_REFRESH_SECRET=y\nCOOKIE_SECRET=z\n'
    printf 'POSTGRES_USER=u\nPOSTGRES_PASSWORD=p\nPOSTGRES_DB=d\nCORS_ORIGIN=http://localhost\n'
    printf 'NEXT_PUBLIC_API_URL=/api\n'
  } > "$TMP/repo/.env"

  local out rc
  out="$(cd "$TMP/repo" && env PATH="$TMP/bin:$PATH" DEPLOY_TIMEOUT=2 \
    MOCK_WAIT_LOG="$TMP/wait.log" MOCK_CURL_LOG="$TMP/curl.log" MOCK_SVCS="$SVCS" \
    "$TMP/repo/scripts/$script" prod 2>&1)" && rc=0 || rc=$?

  local why=''
  [ "$rc" -eq "$want_rc" ] || why="$why rc=$rc(want $want_rc);"
  if [ -n "$want_result" ] && ! grep -qF "RESULT          : $want_result" <<< "$out"; then
    why="$why result!=$want_result;"
  fi
  if [ -n "$cause" ] && ! grep -qF "$cause" <<< "$out"; then why="$why no[$cause];"; fi
  if [ -n "$forbid_curl" ] && grep -qF "$forbid_curl" "$TMP/curl.log"; then
    why="$why curl-has[$forbid_curl];"
  fi
  if [ -z "$why" ]; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$label"
  else
    fail=$((fail + 1)); printf 'FAIL %s:%s\n' "$label" "$why"
    printf '%s\n' "$out" | sed 's/^/       | /' | tail -n 8
  fi
}

# Happy path — every referenced built asset is 200, non-empty and the right type.
run_case all-assets-ok-deploy deploy.sh 0 '' PASS
run_case all-assets-ok-rollback rollback.sh 0 '' PASS

# A missing JS chunk, an empty CSS file and an SPA HTML fallback for a JS asset
# must all fail — the exact cases that used to ship a blank page (#48).
MOCK_JS_CODE=404 run_case front-js-404-deploy deploy.sh 1 'smoke E failed' FAIL
MOCK_JS_CODE=404 run_case front-js-404-rollback rollback.sh 1 'smoke E failed' FAIL
MOCK_CSS_SIZE=0 run_case front-css-empty-deploy deploy.sh 1 'empty body' FAIL
MOCK_JS_TYPE=text/html run_case front-js-html-fallback-deploy deploy.sh 1 'HTML content type' FAIL
MOCK_JS_TYPE=text/css run_case front-js-wrong-type-deploy deploy.sh 1 'unexpected content type' FAIL

# Admin assets are checked as well as the frontend's.
MOCK_ADMIN_JS_CODE=404 run_case admin-js-404-deploy deploy.sh 1 'smoke F failed' FAIL
MOCK_ADMIN_CSS_SIZE=0 run_case admin-css-empty-rollback rollback.sh 1 'smoke F failed' FAIL
MOCK_ADMIN_CSS_CODE=503 run_case admin-css-503-deploy deploy.sh 1 'smoke F failed' FAIL

# Non-asset external links and an HTML page with no built assets at all.
run_case external-links-ignored deploy.sh 0 '' PASS cdn.example.com
MOCK_FRONT_HTML='<html><body>blank</body></html>' \
  run_case no-assets-blank-page-deploy deploy.sh 1 'no built asset URLs' FAIL

# Real Next.js HTML escapes the quote after a built URL (href=\"/...css\").
# A trailing backslash in the extracted path yields a 308, not the asset.
MOCK_FRONT_HTML='<html><head><link rel="stylesheet" href=\"/_next/static/css/app.css\" /></head><body><script src=\"/_next/static/chunks/main.js\"></script></body></html>' \
  run_case escaped-quote-urls-deploy deploy.sh 0 '' PASS 'app.css\'

# Next.js streams its hydration payload in fixed-size inline <script> chunks, so
# a URL that lands on a chunk boundary appears as a truncated stub next to the
# whole reference. The stub is escaped and quoted like a real URL but is never
# requested by a browser; probing it 404s and used to fail a healthy deploy
# (#286). The mock answers any URL ending in a bare dot with 404.
MOCK_FRONT_HTML='<html><head><link rel="preload" href="/_next/static/media/font-s.p.woff2" as="font" type="font/woff2"/></head><body><script>self.__next_f.push([1,":HL[\"/_next/static/media/font-s."])</script><script>self.__next_f.push([1,"p.woff2\",\"font\"])</script><script src="/_next/static/chunks/main.js"></script></body></html>' \
  run_case flight-chunk-split-url-ignored deploy.sh 0 '' PASS

# The helper must survive the rollback's checkout of an older commit, which no
# longer contains the file. Before the fix this died with "No such file".
export MOCK_REMOVE_HELPER_PATH="$TMP/repo/scripts/smoke-assets.sh"
run_case rollback-helper-survives-checkout rollback.sh 0 '' PASS
unset MOCK_REMOVE_HELPER_PATH
ln -s "$ROOT/scripts/smoke-assets.sh" "$TMP/repo/scripts/smoke-assets.sh"
MOCK_FRONT_HTML_CODE=404 run_case front-page-404-deploy deploy.sh 1 'smoke B failed' FAIL

# The helper itself must reject a page that is not HTTP 200, before any asset is
# looked for (deploy/rollback reach this branch only after smoke B).
helper_case() { # <label> <page> <expect rc> <expect substring>
  local label="$1" page="$2" want_rc="$3" expect="$4"
  local out rc
  out="$(cd "$TMP/repo" && env PATH="$TMP/bin:$PATH" MOCK_FRONT_HTML_CODE=404 \
    "$TMP/repo/scripts/smoke-assets.sh" 'http://127.0.0.1:8080' "$page" 2>&1)" && rc=0 || rc=$?
  local why=''
  [ "$rc" -eq "$want_rc" ] || why="$why rc=$rc(want $want_rc);"
  grep -qF "$expect" <<< "$out" || why="$why no[$expect];"
  if [ -z "$why" ]; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$label"
  else
    fail=$((fail + 1)); printf 'FAIL %s:%s\n' "$label" "$why"
    printf '%s\n' "$out" | sed 's/^/       | /' | tail -n 6
  fi
}
helper_case helper-page-404 '/' 3 'returned HTTP 404'

# Preflight: a build-time API URL that a browser cannot resolve is fatal.
preflight_case() { # <label> <extra env line> <expect rc> <expect substring>
  local label="$1" extra="$2" want_rc="$3" expect="$4"
  local env_file="$TMP/preflight.env" out rc
  {
    printf 'JWT_ACCESS_SECRET=x\nJWT_REFRESH_SECRET=y\nCOOKIE_SECRET=z\n'
    printf 'POSTGRES_USER=u\nPOSTGRES_PASSWORD=p\nPOSTGRES_DB=d\nCORS_ORIGIN=http://localhost\n'
    # This is a production-shaped file: preflight also gates the SMS trio (#49).
    printf 'MELIPAYAMAK_USERNAME=u\nMELIPAYAMAK_PASSWORD=p\nMELIPAYAMAK_SENDER=3000\n'
    [ -n "$extra" ] && printf '%s\n' "$extra"
  } > "$env_file"
  out="$(env PATH="$TMP/bin:$PATH" "$ROOT/scripts/preflight.sh" "$env_file" 2>&1)" && rc=0 || rc=$?
  local why=''
  [ "$rc" -eq "$want_rc" ] || why="$why rc=$rc(want $want_rc);"
  [ -z "$expect" ] || grep -qF "$expect" <<< "$out" || why="$why no[$expect];"
  if [ -z "$why" ]; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$label"
  else
    fail=$((fail + 1)); printf 'FAIL %s:%s\n' "$label" "$why"
    printf '%s\n' "$out" | sed 's/^/       | /' | tail -n 8
  fi
}
preflight_case preflight-next-public-wrong 'NEXT_PUBLIC_API_URL=http://backend:5000' 1 'FAIL: NEXT_PUBLIC_API_URL is set but is not'
preflight_case preflight-vite-wrong 'VITE_API_URL=http://backend:5000' 1 'FAIL: VITE_API_URL is set but is not'
preflight_case preflight-both-correct 'NEXT_PUBLIC_API_URL=/api' 0 'PASS: all'
preflight_case preflight-unset-ok '' 0 'PASS: all'

printf '\nharness: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
