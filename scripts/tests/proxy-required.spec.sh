#!/usr/bin/env bash
# Regression harness for issue #8 — mocked git/curl/deploy, never a live update.
# Runs the real scripts/update-with-proxy.sh from a throwaway checkout with a
# fake PATH so every external command is canned and no proxy host is contacted.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-proxy-required.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"

ln -s "$ROOT/scripts/update-with-proxy.sh" "$TMP/repo/scripts/update-with-proxy.sh"

cat > "$TMP/bin/curl" <<'MOCK'
#!/usr/bin/env bash
printf 'curl %s\n' "$*" >> "${MOCK_CALL_LOG:?}"
# Mimic curl's NO_PROXY handling (regression #509): --noproxy overrides the
# environment. An empty value bypasses nothing (the proxy is forced), '*' or a
# list containing github.com connects directly, and any other list bypasses
# nothing either. Without --noproxy, NO_PROXY/no_proxy decides.
noproxy='__UNSET__'
args=("$@")
for ((i = 0; i < ${#args[@]}; i++)); do
  case "${args[i]}" in
    --noproxy) noproxy="${args[i + 1]:-}" ;;
    --noproxy=*) noproxy="${args[i]#--noproxy=}" ;;
  esac
done
bypass=0
if [ "$noproxy" = '__UNSET__' ]; then
  case " ${NO_PROXY:-} ${no_proxy:-} " in *github.com*) bypass=1 ;; esac
elif [ -n "$noproxy" ]; then
  case ",$noproxy," in
    *',*'*) bypass=1 ;;
    *',github.com,'*) bypass=1 ;;
  esac
fi
[ "$bypass" -eq 1 ] && exit 0
exit "${MOCK_CURL_RC:-0}"
MOCK

cat > "$TMP/bin/git" <<'MOCK'
#!/usr/bin/env bash
printf 'git http_proxy=%s %s\n' "${http_proxy:-}" "$*" >> "${MOCK_CALL_LOG:?}"
case "$*" in
  *'--abbrev-ref HEAD'*)              printf 'main\n' ;;
  *'status --porcelain'*)             : ;;
  *'--short HEAD'*)                   printf 'abc1234\n' ;;
  *'symbolic-full-name'*)             printf 'origin/main\n' ;;
  *' log '*)                          printf 'abc1234 fake commit\n' ;;
esac
exit 0
MOCK

printf '#!/usr/bin/env bash\nprintf "deploy %%s\\n" "$*" >> "${MOCK_CALL_LOG:?}"\nexit 0\n' \
  > "$TMP/repo/scripts/deploy.sh"
chmod +x "$TMP/bin/curl" "$TMP/bin/git" "$TMP/repo/scripts/deploy.sh"

fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

run() { # <call-log> <label> <script args...> ; proxy env is unset
  local log="$1" label="$2"; shift 2
  : > "$log"
  MOCK_CALL_LOG="$log" MOCK_CURL_RC="${MOCK_CURL_RC:-0}" PATH="$TMP/bin:$PATH" \
    env -u PROXY_URL -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
        -u all_proxy -u ALL_PROXY -u no_proxy -u NO_PROXY \
        "$TMP/repo/scripts/update-with-proxy.sh" "$@" > "$TMP/$label.out" 2>&1
}

echo '== Issue #8: a proxy must be explicit, never a hardcoded default =='

# 1. No IP or third-party proxy port is baked into the repository.
if grep -rn --exclude-dir=.git --exclude-dir=node_modules -E '141\.11\.45\.127' "$ROOT"; then
  bad 'no hardcoded third-party proxy IP in the repo'
else
  ok 'no hardcoded third-party proxy IP in the repo'
fi
if grep -nE ':(3128|8888)' "$ROOT/scripts/update-with-proxy.sh"; then
  bad 'no hardcoded third-party proxy ports in update-with-proxy.sh'
else
  ok 'no hardcoded third-party proxy ports in update-with-proxy.sh'
fi

# 2. No --proxy / PROXY_URL: exit 2, clear usage, zero external calls.
run "$TMP/no-proxy.log" no-proxy prod
rc=$?
if [ "$rc" -eq 2 ]; then
  ok "no-proxy run exits 2 (got $rc)"
else
  bad "no-proxy run exits 2 (got $rc)"
fi
if grep -q -- '--proxy' "$TMP/no-proxy.out" && grep -q 'PROXY_URL' "$TMP/no-proxy.out"; then
  ok 'no-proxy run prints a clear proxy usage message'
else
  bad 'no-proxy run prints a clear proxy usage message'
  sed -n '1,20p' "$TMP/no-proxy.out"
fi
if [ -s "$TMP/no-proxy.log" ]; then
  bad 'no-proxy run makes no external calls'
  cat "$TMP/no-proxy.log"
else
  ok 'no-proxy run makes no external calls'
fi

# 3. --proxy still works through mocks (no network).
run "$TMP/flag.log" flag prod --proxy http://proxy.example:8080
rc=$?
if [ "$rc" -eq 0 ] && grep -q 'RESULT: PASS' "$TMP/flag.out"; then
  ok '--proxy run completes with the mocked proxy'
else
  bad '--proxy run completes with the mocked proxy'
  sed -n '1,40p' "$TMP/flag.out"
fi
for token in 'curl -x http://proxy.example:8080' 'git http_proxy=http://proxy.example:8080 fetch' 'deploy prod'; do
  if grep -Fq "$token" "$TMP/flag.log"; then
    ok "mocked --proxy run used: $token"
  else
    bad "mocked --proxy run used: $token"
    cat "$TMP/flag.log"
  fi
done

# 4. PROXY_URL still works through mocks (no network).
# Ambient proxy variables are cleared exactly like run() so each case starts
# from a known baseline; case 6 covers the pre-set proxy regression (#343).
: > "$TMP/env.log"
if MOCK_CALL_LOG="$TMP/env.log" PATH="$TMP/bin:$PATH" \
    env -u PROXY_URL -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
        -u all_proxy -u ALL_PROXY -u no_proxy -u NO_PROXY \
        PROXY_URL=http://env-proxy.example:9090 \
    "$TMP/repo/scripts/update-with-proxy.sh" prod > "$TMP/env.out" 2>&1; then
  if grep -Fq 'curl -x http://env-proxy.example:9090' "$TMP/env.log"; then
    ok 'PROXY_URL is honoured when explicit'
  else
    bad 'PROXY_URL is honoured when explicit'
    cat "$TMP/env.log"
  fi
else
  bad 'PROXY_URL is honoured when explicit'
  sed -n '1,40p' "$TMP/env.out"
fi

# 4b. Regression #473: a credential embedded in the proxy URL is never printed.
#     Fully mocked (no network): curl succeeds on the first run and fails on
#     the second, so both the success and the "no proxy was reachable" paths
#     are exercised with an authenticated proxy URL.
MOCK_CURL_RC=0
run "$TMP/redact-ok.log" redact-ok prod --proxy 'http://user:supersecret@proxy.example:8080'
rc=$?
if [ "$rc" -eq 0 ] \
    && grep -Fq '***@proxy.example:8080' "$TMP/redact-ok.out" \
    && ! grep -Fq 'supersecret' "$TMP/redact-ok.out"; then
  ok 'proxy credentials are redacted on the success path'
else
  bad "proxy credentials are redacted on the success path (got $rc)"
  sed -n '1,40p' "$TMP/redact-ok.out"
fi
MOCK_CURL_RC=1
run "$TMP/redact-fail.log" redact-fail prod --proxy 'http://user:supersecret@proxy.example:8080'
rc=$?
if [ "$rc" -ne 0 ] \
    && grep -Fq '***@proxy.example:8080' "$TMP/redact-fail.out" \
    && grep -Fq 'no proxy was reachable' "$TMP/redact-fail.out" \
    && ! grep -Fq 'supersecret' "$TMP/redact-fail.out"; then
  ok 'proxy credentials are redacted on the failure path'
else
  bad "proxy credentials are redacted on the failure path (got $rc)"
  sed -n '1,40p' "$TMP/redact-fail.out"
fi
MOCK_CURL_RC=0

# 5. Regression: a malformed timeout still fails with usage (exit 2).
: > "$TMP/timeout.log"
if MOCK_CALL_LOG="$TMP/timeout.log" PATH="$TMP/bin:$PATH" \
    env PROXY_TIMEOUT=nope \
    "$TMP/repo/scripts/update-with-proxy.sh" prod --proxy http://proxy.example:8080 \
    > "$TMP/timeout.out" 2>&1; then
  bad 'malformed PROXY_TIMEOUT still exits 2'
else
  rc=$?
  if [ "$rc" -eq 2 ]; then
    ok 'malformed PROXY_TIMEOUT still exits 2'
  else
    bad "malformed PROXY_TIMEOUT still exits 2 (got $rc)"
  fi
fi

# 6. Regression #343: a proxy already exported before the run is restored and
#    not reported as a leftover. The runner sources the real script so the
#    environment it leaves behind can be inspected after it returns (a child
#    process's final environment is otherwise unobservable); exit is wrapped so
#    failure paths snapshot too.
cat > "$TMP/repo/scripts/run-in-env.sh" <<'RUNNER'
#!/usr/bin/env bash
set -uo pipefail
snapshot() { env | grep -i -E 'proxy=' | sort > "${SNAPSHOT:?}" || true; }
exit() { snapshot; builtin exit "$@"; }
source "$(dirname -- "$0")/update-with-proxy.sh" "$@"
snapshot
RUNNER
chmod +x "$TMP/repo/scripts/run-in-env.sh"

: > "$TMP/preset.log"
: > "$TMP/preset-after.env"
SNAPSHOT="$TMP/preset-after.env" MOCK_CALL_LOG="$TMP/preset.log" PATH="$TMP/bin:$PATH" \
  env -u PROXY_URL -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
      -u all_proxy -u ALL_PROXY -u no_proxy -u NO_PROXY \
      http_proxy=http://example:1 GIT_HTTP_PROXY=http://git.example:2 \
  "$TMP/repo/scripts/run-in-env.sh" prod --proxy http://proxy.example:8080 \
  > "$TMP/preset.out" 2>&1
rc=$?
if [ "$rc" -eq 0 ] && grep -q 'RESULT: PASS' "$TMP/preset.out"; then
  ok 'pre-set proxy: mocked run completes with PASS'
else
  bad "pre-set proxy: mocked run completes with PASS (got $rc)"
  sed -n '1,40p' "$TMP/preset.out"
fi
if grep -q 'environment matches the pre-run state' "$TMP/preset.out"; then
  ok 'pre-set proxy: post-check reports a match with the pre-run state'
else
  bad 'pre-set proxy: post-check reports a match with the pre-run state'
  sed -n '1,40p' "$TMP/preset.out"
fi
if grep -qx 'http_proxy=http://example:1' "$TMP/preset-after.env"; then
  ok 'pre-set proxy: http_proxy is unchanged afterwards'
else
  bad 'pre-set proxy: http_proxy is unchanged afterwards'
  cat "$TMP/preset-after.env"
fi
if grep -qx 'GIT_HTTP_PROXY=http://git.example:2' "$TMP/preset-after.env"; then
  ok 'pre-set proxy: GIT_HTTP_PROXY is unchanged afterwards'
else
  bad 'pre-set proxy: GIT_HTTP_PROXY is unchanged afterwards'
  cat "$TMP/preset-after.env"
fi
if grep -q 'proxy.example:8080' "$TMP/preset-after.env"; then
  bad 'pre-set proxy: the temporary proxy is gone afterwards'
  cat "$TMP/preset-after.env"
else
  ok 'pre-set proxy: the temporary proxy is gone afterwards'
fi

# 7. Regression #509: an ambient NO_PROXY must not let the probe succeed
#    without touching the proxy. The mocked curl behaves like curl (a host
#    matched by NO_PROXY is reached directly), so a dead proxy is only
#    rejected when the probe passes --noproxy ''.
MOCK_CURL_RC=1
: > "$TMP/noproxy.log"
if MOCK_CALL_LOG="$TMP/noproxy.log" MOCK_CURL_RC=1 PATH="$TMP/bin:$PATH" \
    env -u PROXY_URL -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
        -u all_proxy -u ALL_PROXY \
        NO_PROXY=github.com no_proxy=github.com PROXY_TIMEOUT=1 \
    "$TMP/repo/scripts/update-with-proxy.sh" prod --proxy http://dead.proxy:9999 \
    > "$TMP/noproxy.out" 2>&1; then
  bad 'ambient NO_PROXY: a dead proxy is not selected'
else
  rc=$?
  if [ "$rc" -ne 0 ] \
      && grep -Fq 'unreachable' "$TMP/noproxy.out" \
      && grep -Fq 'no proxy was reachable' "$TMP/noproxy.out"; then
    ok 'ambient NO_PROXY: a dead proxy is rejected by the probe'
  else
    bad "ambient NO_PROXY: a dead proxy is rejected by the probe (got $rc)"
    sed -n '1,40p' "$TMP/noproxy.out"
  fi
fi
if grep -Fq -- '--noproxy' "$TMP/noproxy.log"; then
  ok 'ambient NO_PROXY: the probe passes --noproxy'
else
  bad 'ambient NO_PROXY: the probe passes --noproxy'
  cat "$TMP/noproxy.log"
fi
MOCK_CURL_RC=0

exit "$fail"
