#!/usr/bin/env bash
# Regression harness for the SEO policy (docs/10-seo not required — the policy
# is locked in frontend/src/features/seo/policy.ts) — pure source parsing,
# never a live stack. Asserts the invariants the live site was violating:
#   * www/http canonical hosts 308/301 to https://avyd.ir with path+query kept
#   * /admin/ serves X-Robots-Tag noindex from the admin container
#   * robots.txt crawl-reduction covers only token/personal/API paths — never
#     /demo, /login or /dashboard, so Google can read their noindex
#   * sitemap is built from the indexable list (no /login, no /demo, no
#     per-request `new Date()` lastmod)
#   * token/payment pages are served Cache-Control: private, no-store
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
fail=0

ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

assert_in() { # needle file label
  if grep -qF -- "$1" "$2"; then ok "$3"; else bad "$3"; fi
}

# --- canonical-host redirects -------------------------------------------------
HTTP_CONF="$ROOT/nginx/nginx.conf"
TLS_CONF="$ROOT/nginx/nginx-tls.conf"

assert_in 'server_name www.avyd.ir;' "$HTTP_CONF" \
  'HTTP template constrains the www host'
assert_in 'return 301 $scheme://avyd.ir$request_uri;' "$HTTP_CONF" \
  'HTTP template redirects www to apex preserving path+query'

redirect_count="$(grep -cF 'return 308 https://avyd.ir$request_uri;' "$TLS_CONF")"
if [[ "$redirect_count" == 3 ]]; then
  ok "TLS template redirects www:80, avyd.ir:80 and www:443 to the apex (308)"
else
  bad "TLS template must carry exactly 3 apex 308 redirects (found $redirect_count)"
fi
assert_in 'server_name avyd.ir;' "$TLS_CONF" \
  'TLS template constrains the apex host on port 80'
if grep -qF 'add_header Strict-Transport-Security' "$TLS_CONF"; then
  hsts_count="$(grep -cF 'add_header Strict-Transport-Security' "$TLS_CONF")"
  if [[ "$hsts_count" == 1 ]]; then
    ok "HSTS stays declared exactly once (redirect servers add none)"
  else
    bad "HSTS must stay declared exactly once (found $hsts_count)"
  fi
else
  bad "HSTS declaration missing from the TLS template"
fi

# --- admin shell header --------------------------------------------------------
ADMIN_CONF="$ROOT/admin/nginx-admin.conf"
admin_count="$(grep -cF 'add_header X-Robots-Tag "noindex, nofollow" always;' "$ADMIN_CONF")"
if [[ "$admin_count" == 2 ]]; then
  ok "admin container sends X-Robots-Tag noindex,nofollow on both locations"
else
  bad "admin container must send X-Robots-Tag on both locations (found $admin_count)"
fi

# --- frontend policy: single source -------------------------------------------
POLICY="$ROOT/frontend/src/features/seo/policy.ts"
# Declaration block only (up to `as const`): tolerate a multi-line reformat
# without bleeding into the neighbouring CRAWLABLE_NOINDEX_PATHS declaration.
DISALLOW_LINE="$(awk '/ROBOTS_DISALLOW =/{f=1} f{print} f&&/as const/{exit}' "$POLICY" | tr '\n' ' ')"
if [[ -z "$DISALLOW_LINE" ]]; then
  bad "ROBOTS_DISALLOW declaration missing from policy.ts"
else
  for must in '"/api/"' '"/complaint/"' '"/order/"' '"/orders/"' '"/subscription/callback"'; do
    if [[ "$DISALLOW_LINE" == *"$must"* ]]; then
      ok "robots disallows $must"
    else
      bad "robots must disallow $must"
    fi
  done
  # Crawlable noindex pages must stay readable: blocking them would hide the
  # noindex directive (the exact /demo bug this policy fixes).
  for must_not in '"/demo"' '"/login"' '"/dashboard' '"/admin' '"/menu'; do
    if [[ "$DISALLOW_LINE" == *"$must_not"* ]]; then
      bad "robots must NOT disallow $must_not (Google must read its noindex)"
    else
      ok "robots leaves $must_not crawlable"
    fi
  done
fi

INDEXABLE_LINE="$(awk '/INDEXABLE_STATIC_PATHS =/{f=1} f{print} f&&/as const/{exit}' "$POLICY" | tr '\n' ' ')"
if [[ "$INDEXABLE_LINE" == *'"/terms"'* ]]; then
  ok "sitemap indexable list includes /terms"
else
  bad "indexable list must include /terms"
fi
if [[ "$INDEXABLE_LINE" == *'"/login"'* || "$INDEXABLE_LINE" == *'"/demo"'* ]]; then
  bad "indexable list must exclude /login and /demo"
else
  ok "indexable list excludes /login and /demo"
fi

SITEMAP="$ROOT/frontend/src/app/sitemap.ts"
assert_in 'INDEXABLE_STATIC_PATHS' "$SITEMAP" 'sitemap builds from the policy list'
if grep -qF '"/login"' "$SITEMAP"; then
  bad "sitemap.ts must not list /login"
else
  ok "sitemap.ts does not list /login"
fi
if grep -qF 'new Date()' "$SITEMAP"; then
  bad "sitemap must not stamp lastmod per request (new Date())"
else
  ok "sitemap has no per-request lastmod stamp"
fi

ROBOTS_TS="$ROOT/frontend/src/app/robots.ts"
assert_in 'ROBOTS_DISALLOW' "$ROBOTS_TS" 'robots.ts reads the policy disallow list'
assert_in 'export const SITE_URL = "https://avyd.ir";' "$POLICY" 'policy SITE_URL is the canonical apex'
assert_in 'sitemap.xml' "$ROBOTS_TS" 'robots.txt points at the sitemap'

# --- sensitive frontend headers ------------------------------------------------
NEXT_CONFIG="$ROOT/frontend/next.config.ts"
for src in '"/order/track/:id"' '"/complaint/:token"' '"/subscription/callback"' '"/menu/:slug/checkout"' '"/menu/:slug/complaint"'; do
  assert_in "$src" "$NEXT_CONFIG" "sensitive headers cover $src"
done
assert_in '"private, no-store"' "$NEXT_CONFIG" 'token pages are Cache-Control: private, no-store'
assert_in '"noindex, nofollow"' "$NEXT_CONFIG" 'token pages send X-Robots-Tag noindex,nofollow'
# Referrer-Policy has exactly one owner (the edge Nginx baseline header);
# a second field from Next would make precedence unspecified.
if grep -qF '{ key: "Referrer-Policy"' "$NEXT_CONFIG"; then
  bad "next.config must not set Referrer-Policy (edge Nginx owns it)"
else
  ok "next.config leaves Referrer-Policy to the edge (single field)"
fi

if [[ "$fail" == 0 ]]; then
  printf 'RESULT: PASS\n'
else
  printf 'RESULT: FAIL\n'
fi
exit "$fail"
