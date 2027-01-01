#!/usr/bin/env bash
# Regression harness for scripts/blog-schedule.mjs — mock CMS on loopback,
# never contacts avyd.ir. Asserts: dry-run publishes nothing, a due approved
# revision publishes exactly once and is verified on the public URL, a second
# run is a no-op (state short-circuit), future items stay queued, and a run
# without credentials refuses to publish.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/avyd-blog-schedule.XXXXXX")"
MOCK_PID=""
cleanup() {
  [ -n "$MOCK_PID" ] && kill "$MOCK_PID" 2>/dev/null
  rm -rf "$TMP"
}
trap cleanup EXIT

fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

cat > "$TMP/queue.json" <<'JSON'
{
  "version": 1,
  "items": [
    {
      "content_id": "blog-2027-w01-cafe-qr-menu-setup",
      "slug": "cafe-qr-menu-setup",
      "articleId": "11111111-1111-1111-1111-111111111111",
      "scheduledAt": "2020-01-01T11:00:00+03:30",
      "timezone": "Asia/Tehran",
      "status": "approved"
    },
    {
      "content_id": "blog-2099-future",
      "slug": "paper-or-digital-menu",
      "articleId": "33333333-3333-3333-3333-333333333333",
      "scheduledAt": "2999-01-01T11:00:00+03:30",
      "timezone": "Asia/Tehran",
      "status": "approved"
    }
  ]
}
JSON

node "$ROOT/scripts/tests/blog-schedule-mock.mjs" > "$TMP/mock.log" 2>&1 &
MOCK_PID=$!
PORT=""
# Generous startup budget: a cold CI runner can take >3s to boot node; poll
# both the log line and real responsiveness instead of a fixed short sleep.
for _ in $(seq 1 60); do
  PORT="$(sed -n 's/^MOCK_PORT=//p' "$TMP/mock.log" 2>/dev/null | head -1)"
  if [ -n "$PORT" ] && curl -s "http://127.0.0.1:$PORT/__stats" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done
curl -s "http://127.0.0.1:${PORT:-0}/__stats" >/dev/null 2>&1 || PORT=""
[ -n "$PORT" ] || { echo "FAIL  mock server did not start"; cat "$TMP/mock.log"; exit 1; }

export AVYD_API_BASE="http://127.0.0.1:$PORT/api"
export AVYD_PUBLIC_BASE="http://127.0.0.1:$PORT"
export BLOG_QUEUE_FILE="$TMP/queue.json"
export BLOG_STATE_FILE="$TMP/state.json"
export AVYD_ADMIN_PHONE="09160000000"
export AVYD_ADMIN_PASSWORD="mock-password"

stats() { curl -s "http://127.0.0.1:$PORT/__stats"; }

# 1) dry-run lists the due slug and publishes nothing
out="$(node "$ROOT/scripts/blog-schedule.mjs" --dry-run 2>&1)" || bad "dry-run exit code"
case "$out" in *cafe-qr-menu-setup*) ok "dry-run lists due item" ;; *) bad "dry-run lists due item: $out" ;; esac
case "$(stats)" in *'"publishCalls":0'*) ok "dry-run published nothing" ;; *) bad "dry-run published nothing: $(stats)" ;; esac

# 2) real run publishes once, verifies public URL, writes state
node "$ROOT/scripts/blog-schedule.mjs" > "$TMP/run1.log" 2>&1 || { bad "first run exit code"; cat "$TMP/run1.log"; }
case "$(stats)" in *'"publishCalls":1'*) ok "published exactly once" ;; *) bad "published exactly once: $(stats)" ;; esac
grep -q '"status": "published"' "$TMP/state.json" && ok "state file marked published" || bad "state file marked published"
curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/blog/articles/cafe-qr-menu-setup" | grep -q '^200$' \
  && ok "public URL is 200 after publish" || bad "public URL is 200 after publish"
grep -q 'blog-2099-future' "$TMP/state.json" && bad "future item untouched" || ok "future item untouched"

# 3) second run is a no-op
node "$ROOT/scripts/blog-schedule.mjs" > "$TMP/run2.log" 2>&1 || bad "second run exit code"
case "$(stats)" in *'"publishCalls":1'*) ok "second run did not republish" ;; *) bad "second run did not republish: $(stats)" ;; esac

# 4) without credentials a real run refuses (fresh queue+state, due item)
rm -f "$TMP/state.json"
if AVYD_ADMIN_PASSWORD= AVYD_ADMIN_PHONE= node "$ROOT/scripts/blog-schedule.mjs" > "$TMP/run3.log" 2>&1; then
  bad "missing credentials refuses to run"
else
  ok "missing credentials refuses to run"
fi
[ ! -e "$TMP/state.json.lock" ] && ok "failed run leaves no stale lock" || bad "failed run leaves no stale lock"

# 5) a rejected login also refuses, exits nonzero, and releases the lock
#    (regression: process.exit inside try/finally used to orphan the lock)
if AVYD_ADMIN_PASSWORD=wrong-password node "$ROOT/scripts/blog-schedule.mjs" > "$TMP/run4.log" 2>&1; then
  bad "wrong password refuses to run"
else
  ok "wrong password refuses to run"
fi
[ ! -e "$TMP/state.json.lock" ] && ok "rejected login leaves no stale lock" || bad "rejected login leaves no stale lock"

[ "$fail" -eq 0 ] && echo "ALL PASS" || echo "FAILURES PRESENT"
exit "$fail"
