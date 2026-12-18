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
exit "${MOCK_CURL_RC:-0}"
MOCK

cat > "$TMP/bin/git" <<'MOCK'
#!/usr/bin/env bash
printf 'git %s\n' "$*" >> "${MOCK_CALL_LOG:?}"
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
  MOCK_CALL_LOG="$log" PATH="$TMP/bin:$PATH" \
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
for token in 'curl -x http://proxy.example:8080' 'git -c http.proxy=' 'deploy prod'; do
  if grep -Fq "$token" "$TMP/flag.log"; then
    ok "mocked --proxy run used: $token"
  else
    bad "mocked --proxy run used: $token"
    cat "$TMP/flag.log"
  fi
done

# 4. PROXY_URL still works through mocks (no network).
# Ambient proxy variables are cleared exactly like run(): the script restores
# whatever it inherited, so a developer behind a proxy would otherwise trip its
# "proxy variables are still present after cleanup" check.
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

exit "$fail"
