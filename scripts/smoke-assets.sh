#!/usr/bin/env bash
#
# Built-asset smoke check for avyd (issue #48).
#
# Usage: scripts/smoke-assets.sh <base-url> <page-path>
#
# Fetch the HTML a user actually receives, extract the built asset URLs it
# references and prove each one is a real, non-empty asset. A 200 on the HTML is
# not enough: admin/nginx-admin.conf's `try_files $uri $uri/ /index.html` answers
# a missing bundle with the SPA shell (200, non-empty, text/html), and a wrong
# build-time API URL or a deleted chunk otherwise ships a blank page as a green
# deploy. Only /_next/static/ and /admin/assets/ paths are considered — external
# links in the HTML are not ours to assert on.
#
# Uses curl, which deploy.sh/rollback.sh already require. No new dependency.
# Exit 0 when every referenced asset is verified, non-zero otherwise. Per-asset
# results go to stdout, failures to stderr, and the last stdout line is always
# `checked=<n> failed=<n>` so callers can put a one-line summary in their report.

set -uo pipefail

if [ "$#" -ne 2 ]; then
  printf 'usage: %s <base-url> <page-path>\n' "$0" >&2
  exit 2
fi

BASE="$1"
PAGE="$2"
MAX_TIME="${SMOKE_ASSETS_CURL_MAX_TIME:-10}"

page_rc=0
page_out="$(curl -sS --noproxy '*' --max-time "$MAX_TIME" -w $'\n%{http_code}' \
  "${BASE}${PAGE}" 2>&1)" || page_rc=$?
page_code="${page_out##*$'\n'}"
page_html="${page_out%$'\n'*}"

if [ "$page_rc" -ne 0 ]; then
  printf 'FAIL: GET %s curl exited %s\n' "$PAGE" "$page_rc" >&2
  exit 2
fi
if [ "$page_code" != '200' ]; then
  printf 'FAIL: GET %s returned HTTP %s, expected 200\n' "$PAGE" "$page_code" >&2
  exit 3
fi

# Only built assets, deduplicated. `|| true` because grep exits 1 when there is
# no match and this script runs under pipefail.
assets="$(printf '%s\n' "$page_html" |
  # Backslash is excluded too: Next.js escapes the closing quote in inline
  # JSON as \", so a naive [^"]+ captures a trailing \ and probes a URL that
  # does not exist (a 308 here), failing a healthy deploy (#48 follow-up).
  grep -oE '/(_next/static|admin/assets)/[^"'"'"'\\[:space:]<>]+' | sort -u || true)"

# Next.js streams its hydration (flight) payload as fixed-size inline
# <script> chunks, so a URL that lands on a chunk boundary reaches this script
# as a truncated stub followed by the rest in the next chunk (#286):
#   :HL[\"/_next/static/media/x-s."])</script><script>...([1,"p.woff2\",...
# The stub is escaped and quoted exactly like a real reference, but the browser
# never requests it — it is not an asset, it just looks like one. Every real
# asset also appears whole in a <link>/<script> tag, so a candidate that is a
# strict prefix of another candidate from the same page is the stub: drop it
# instead of probing a 404 and failing a healthy deploy.
if [ -n "$assets" ]; then
  complete=''
  while IFS= read -r asset; do
    [ -n "$asset" ] || continue
    stub=0
    while IFS= read -r other; do
      [ "$other" = "$asset" ] && continue
      case "$other" in "$asset"*) stub=1; break ;; esac
    done <<< "$assets"
    [ "$stub" -eq 1 ] || complete+="$asset"$'\n'
  done <<< "$assets"
  assets="${complete%$'\n'}"
fi

if [ -z "$assets" ]; then
  printf 'FAIL: no built asset URLs found in GET %s HTML (blank page)\n' "$PAGE" >&2
  printf 'checked=0 failed=1\n'
  exit 4
fi

failures=0
checked=0
while IFS= read -r asset; do
  [ -n "$asset" ] || continue
  checked=$((checked + 1))
  asset_rc=0
  out="$(curl -sS --noproxy '*' --max-time "$MAX_TIME" -o /dev/null \
    -w $'%{http_code}\n%{content_type}\n%{size_download}' \
    "${BASE}${asset}" 2>&1)" || asset_rc=$?
  code="$(printf '%s\n' "$out" | sed -n '1p')"
  ctype="$(printf '%s\n' "$out" | sed -n '2p')"
  size="$(printf '%s\n' "$out" | sed -n '3p')"

  reason=''
  if [ "$asset_rc" -ne 0 ]; then reason="curl exit $asset_rc"; fi
  if [ "$code" != '200' ]; then reason="${reason:+$reason, }HTTP $code"; fi
  if ! [[ "$size" =~ ^[0-9]+$ ]] || [ "$size" -eq 0 ]; then
    reason="${reason:+$reason, }empty body"
  fi
  lower="$(printf '%s' "$ctype" | tr '[:upper:]' '[:lower:]')"
  # text/html for a .js/.css is admin's SPA fallback for a missing asset, not a
  # bundle — it is 200 and non-empty, so only the content type reveals it.
  case "$lower" in
    *html*) reason="${reason:+$reason, }HTML content type (SPA fallback for a missing asset)" ;;
  esac
  case "$asset" in
    *.js|*.mjs)
      case "$lower" in
        *javascript*|*ecmascript*) ;;
        *) reason="${reason:+$reason, }unexpected content type '$ctype' for a JS asset" ;;
      esac
      ;;
    *.css)
      case "$lower" in
        *css*) ;;
        *) reason="${reason:+$reason, }unexpected content type '$ctype' for a CSS asset" ;;
      esac
      ;;
  esac

  if [ -n "$reason" ]; then
    failures=$((failures + 1))
    printf 'FAIL %s (%s) %s\n' "$asset" "$code" "$reason" >&2
  else
    printf 'ok   %s (%s, %s bytes, %s)\n' "$asset" "$code" "$size" "$ctype"
  fi
done <<< "$assets"

printf 'checked=%s failed=%s\n' "$checked" "$failures"
[ "$failures" -eq 0 ] || exit 1
exit 0
