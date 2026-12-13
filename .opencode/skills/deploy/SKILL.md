---
name: deploy
description: Deploy avyd to staging or production over Docker Compose and Nginx, detect whether this session is on a developer laptop or on the server, wait for health, smoke test (including /admin/), and roll back. Use when deploying, redeploying, checking whether a stack is healthy, or rolling back a bad deploy.
---

# Deploy — avyd

The runbook for putting a commit in front of users. `scripts/preflight.sh`,
`scripts/deploy.sh` and `scripts/rollback.sh` run most of it as asserted commands; this document
is the specification and the reasoning. The scripts deliberately do **not** decide the
environment profile (the agent does) or whether a manual rollback is warranted (a human decision,
guided by triage; the `Deploy` workflow performs its own rollback on a failed deploy). When a
script and this document disagree, fix the script.

CI (`.github/workflows/ci.yml`) runs the gate on every push and pull request, and on `main` the
`Deploy` workflow runs this runbook automatically. A manual run here is for a host that has no CD,
or for an operator-directed recovery: the CI check for that commit must be green first, and the
manual gate in `AGENTS.md` §11 must already have passed locally. A green deploy proves *this run
worked*, not that the deploy is reproducible.

**Nothing here may run without an established environment profile.**

---

## 1. Topology

Two Compose stacks, one shared Nginx config, one published host port by default
(the opt-in TLS overlay adds a second).

| | production `docker-compose.yml` | development `docker-compose.dev.yml` |
| --- | --- | --- |
| project name | `avyd` | `avyd-dev` |
| services | `postgres`, `redis`, `backend`, `frontend`, `admin`, `nginx` | same six |
| published port | `${NGINX_PORT:-8080}:80` on `nginx` only; the opt-in TLS overlay (`docker-compose.tls.yml`) adds `${NGINX_TLS_PORT:-8443}:443` | `${DEV_NGINX_PORT:-8080}:80` → both default to 8080, so **the stacks cannot run together** |
| restart policy | `unless-stopped` on all six | none |
| logging | `json-file`, `max-size 10m` × `max-file 3` | none — unbounded |
| volumes | `postgres-data`, `redis-data`, `uploads-data` | `postgres-dev-data`, `redis-dev-data`, `admin/backend/frontend` node_modules, build-output volumes; **no uploads volume** |
| healthchecks | all six | `postgres`, `redis`, `backend`, `frontend`, `admin`; **none on `nginx`** |
| config | single root `.env` | inline dev-only credentials + committed `docker-compose.dev.env` (`DEV_*` only, via `--env-file`); database `avyd_dev`. A production root `.env` cannot supply a value to dev (#7). |

Facts that hold for both:

- Services talk over the internal `app` network by service name: `backend:5000`,
  `frontend:3000`, `admin:3100`, `postgres:5432`, `redis:6379`.
- Nginx (`nginx/nginx.conf`, mounted by both):
  - `location /api/` → `backend:5000` with the `/api` prefix stripped
    (`/api/auth/login` → `/auth/login`; `/api/` → `/`). `set` must precede `rewrite ... break`.
  - `location = /api` → `301 /api/`.
  - `location /admin/` → `admin:3100`, URI forwarded verbatim (the admin image strips
    `/admin/` itself).
  - `location /` → `frontend:3000`.
  - Upstreams resolve per request through `resolver 127.0.0.11` + variable `proxy_pass`, so an
    app restart does not leave a stale-IP 502.
- **HTTP by default.** `nginx/nginx.conf` is `listen 80` only; `nginx/nginx-tls.conf` is the
  opt-in TLS template (443 + HSTS), activated with `NGINX_CONF_FILE=nginx-tls.conf`, certs in
  `nginx/tls/`, and the `docker-compose.tls.yml` overlay (`scripts/deploy.sh` adds it
  automatically). Certificate provisioning/DNS is the remaining ops step. Without it,
  `COOKIE_SECURE=true` breaks cookie auth.
- Backend `GET /` is liveness — unauthenticated, unthrottled, **enveloped**:
  `{success: true, message: "Hello World!", data: null, statusCode: 200}`. It never touches Prisma
  or Redis, so it is **not** the healthcheck. Both compose stacks and the deploy smoke probe
  `GET /health/ready` instead: `SELECT 1` on Prisma plus a cache write/read/delete. 200 with
  `data: {status: "ok", database: "up", cache: "up"}` means ready; 503 (enveloped, through
  `AllExceptionsFilter`) means a dependency is down and the deploy must fail (#41).
- The backend cannot boot without a reachable Redis: `CacheModule.registerAsync` connects at
  module init, so a Redis problem presents as a crash-looping backend.
- `NEXT_PUBLIC_API_URL` (frontend) and `VITE_API_URL` (admin) are **build args baked into the
  bundles** (default `/api`). A wrong value produces a healthy-looking stack whose browser
  requests go nowhere. Check before the build, not after the first 502.
- Production env: Compose hard-fails without `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and
  `COOKIE_SECRET` (`:?`). `POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` have no default and silently
  misbehave when blank. `DATABASE_URL` is synthesised by Compose — never set it by hand.

---

## 2. Environment profile (mandatory, before any Docker command)

| profile | detection | may |
| --- | --- | --- |
| `local-dev` | `DEPLOY_PROFILE` unset, no running `avyd` project for this checkout, not the server checkout | edit code, run gates, run the dev stack locally. **Must not deploy.** |
| `server-staging` | `DEPLOY_PROFILE=server-staging`, or the `avyd` project is running here, or this is the server checkout with a populated `.env` | deploy/rollback the staging stack |
| `server-production` | `DEPLOY_PROFILE=server-production`, or the user confirmed production in this session | deploy/rollback production, only after explicit confirmation |

Precedence, first match wins:

1. `DEPLOY_PROFILE`, if set. Valid values are exactly `local-dev`, `server-staging`,
   `server-production`. Any other value is an error: stop and ask. Never coerce it.
2. Is the `avyd` project running here? → `server-staging` unless the user says otherwise.
3. Is this the server checkout? → `server-staging`.
4. Otherwise → `local-dev`.

Detection is read-only and cheap. Print the whole snippet:

```bash
printf 'DEPLOY_PROFILE=%s\n' "${DEPLOY_PROFILE:-<unset>}"
printf 'PWD=%s\n' "$(pwd -P)"
docker compose version 2>&1 | head -1
docker ps --filter label=com.docker.compose.project=avyd     --format 'prod {{.Names}} {{.Status}}'
docker ps --filter label=com.docker.compose.project=avyd-dev --format 'dev  {{.Names}} {{.Status}}'
```

`docker ps --filter label=…` never parses a Compose file. Do not use `docker compose ps` for
detection: on a host without a root `.env` it aborts on the `:?` secrets, and that abort is the
answer, not an error to escalate.

If the profile is not `server-staging` — or `server-production` with explicit confirmation —
**stop**. On a GitHub-managed host the deploy path is the `Deploy` workflow (Actions → Deploy →
Run workflow, with `main` or a SHA); otherwise print the command the user runs on the server:

```bash
git fetch origin && git checkout main && git pull --ff-only && docker compose -f docker-compose.yml up -d --build --remove-orphans
```

Never improvise an SSH/rsync deploy. If the stack is not in front of you, you cannot deploy it.

---

## 3. Preflight

`scripts/preflight.sh` is the authoritative required-variable gate. It reads the `REQUIRED` array,
reports every missing name in one pass, never prints a value, never runs `docker compose`, and
exits non-zero. **A non-zero exit stops the deploy** — never "work around" a missing variable by
editing `.env`.

```bash
./scripts/preflight.sh
test -f .env || echo 'MISSING: root .env'
docker compose -f docker-compose.yml config --quiet && echo 'compose config: valid'
docker ps --filter label=com.docker.compose.project=avyd     --format '{{.Names}}' | wc -l
docker ps --filter label=com.docker.compose.project=avyd-dev --format '{{.Names}}' | wc -l
git rev-parse --short HEAD
git status --porcelain
```

A value still matching `^VAR=replace-me` counts as MISSING. Those are `.env.sample` placeholders;
`JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` sign the tokens, so leaving one is an auth bypass on a
stack that otherwise looks healthy.

Any `MISSING` line, a dirty tree (for `prod`), or both stack counts non-zero stops the deploy and
goes in the report.

---

## 4. Deploy

**Run the script:** `./scripts/deploy.sh [prod|dev]`. It performs preflight, `up -d --build`, a
bounded health wait and the smoke checks, asserts each step, and exits non-zero on failure. It
starts the dev stack detached so the health wait can run while the stack serves, and requires a
clean tree for `prod`.

On a GitHub-managed host, `.github/workflows/deploy.yml` runs this same script after CI is green
on `main`, then adds the `/admin/` smoke check and rolls back to `.git/avyd-last-good-sha` if
either step fails. Run it by hand only on a host without CD, or as an operator-directed recovery.

If you diagnose by hand, keep the order:

```bash
docker compose -f docker-compose.yml up -d --build --remove-orphans
```

`up` returning 0 means containers were created, not that they work.

### Wait for health, bounded

```bash
svcs=$(docker compose -f docker-compose.yml config --services) || exit 1
[ -n "$svcs" ] || { echo 'no services - aborting'; exit 1; }

svc_state() {
  cid=$(docker compose -f docker-compose.yml ps -aq "$1" | head -n1)
  if [ -z "$cid" ]; then echo missing
  else docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "$cid"
  fi
}

pending=1
deadline=$(( $(date +%s) + 420 ))
while [ "$(date +%s)" -lt "$deadline" ]; do
  pending=0
  for svc in $(printf '%s\n' "$svcs"); do
    [ "$(svc_state "$svc")" = 'running healthy' ] || pending=$((pending + 1))
  done
  [ "$pending" -eq 0 ] && break
  sleep 5
done
for svc in $(printf '%s\n' "$svcs"); do printf '%-10s %s\n' "$svc" "$(svc_state "$svc")"; done
echo "pending=$pending"
```

`pending=0` alone is a claim; the table is the evidence. Do not report success while anything is
`starting`, `unhealthy`, restarting, or `no-healthcheck`. Past the deadline is a **FAIL** that goes
to triage, not a longer wait.

### Smoke test through the published Nginx port

Resolve the port from Docker — **never** from a shell `$NGINX_PORT` (Compose interpolation, not an
exported variable):

```bash
CFILE=docker-compose.yml        # docker-compose.dev.yml for dev
P=$(docker compose -f "$CFILE" port nginx 80 2>/dev/null | head -n1 | sed 's/.*://')
[ -n "$P" ] || { echo 'FAIL: cannot resolve published port'; exit 1; }

curl -fsS "http://127.0.0.1:${P}/api/health/ready"           # 200 + ready envelope
curl -sS -o /dev/null -w 'GET /       -> %{http_code}\n' "http://127.0.0.1:${P}/"
curl -sS -o /dev/null -w 'GET /admin/ -> %{http_code}\n' "http://127.0.0.1:${P}/admin/"
curl -sS -o /dev/null -w 'GET /api     -> %{http_code}\n' "http://127.0.0.1:${P}/api"
curl -sS -w '\n%{http_code}\n' "http://127.0.0.1:${P}/api/menu/public/__smoke__"
```

Expected:

- `/api/health/ready` → **200** JSON envelope with `success:true` and
  `data: {status:"ok", database:"up", cache:"up"}`. A 503 means PostgreSQL or Redis is down; a
  502/HTML means the prefix rewrite or the backend is broken. `GET /api/` (the greeting) is no
  longer the health assertion.
- `/` → 200 (frontend).
- `/admin/` → 200 HTML (admin SPA). Covered by `deploy.sh` and `rollback.sh` since #48.
- `/api` → 301 to `/api/`.
- `/api/menu/public/__smoke__` → **404** with a JSON body containing `success` and `statusCode`;
  the status is asserted as well as the envelope — a 500 envelope has the same keys and must fail
  (#41). An HTML 404 or a 502 means the prefix rewrite or the backend is broken.

A 200 on the HTML is **not** proof the UI loads. `scripts/deploy.sh` and `scripts/rollback.sh`
also fetch each page's HTML, extract the built URLs under `/_next/static/` and `/admin/assets/`
and verify every one returns 200 with a non-empty body and a matching content type
(`scripts/smoke-assets.sh`; external links are ignored). This fails a deleted chunk, an empty
file and the admin SPA fallback that answers a missing asset with `index.html` — 200, non-empty,
`text/html` — which used to ship a blank page as a green deploy (#48). `scripts/preflight.sh`
makes a non-`/api` `NEXT_PUBLIC_API_URL`/`VITE_API_URL` fatal, since those values are baked into
the bundles at build time.

Check C's `Location` may omit the port on a non-80 published port — assert the 301 and `/api/`,
not the host. Do not edit `nginx/nginx.conf` during a smoke run.

---

## 5. Report

```
DEPLOY PROFILE : <local-dev | server-staging | server-production>
PROFILE EVIDENCE: DEPLOY_PROFILE=<value|unset>; PWD=<path>; <compose version>; <the two docker ps lines>
STACK          : docker-compose.yml (staging) | docker-compose.yml (production) | SKIPPED
COMMIT         : <git rev-parse --short HEAD> (<git log --oneline -1>)
PREFLIGHT      : secrets ok/missing <names>; compose config valid/invalid; only-one-stack yes/no; tree clean/dirty
HEALTH
  postgres / redis / backend / frontend / admin / nginx   <status> <health>
SMOKE
  GET /api/health/ready -> <code> <json|html|empty> | GET / -> <code> | GET /admin/ -> <code>
  GET /api -> <code> | GET /api/menu/public/__smoke__ -> <code> <json|html|empty>
  GET / assets -> checked=<n> failed=<n> | GET /admin/ assets -> checked=<n> failed=<n>
RESULT          : PASS | FAIL
TRIAGE          : <the triage row below you matched, and the log line that supports it>
ROLLBACK        : not needed | attempted <command> -> <result>
UNVERIFIED      : <what you could not check and why>
NEXT ACTION     : <the one thing the human must do, or "none">
```

On `FAIL`, the result line is `FAIL` even if most services are green.

---

## 6. Triage

| symptom | likely cause | next step |
| --- | --- | --- |
| `compose config` / `up` aborts on `:?` | missing secret in root `.env` | `./scripts/preflight.sh`, report the missing names, stop |
| backend crash-loops | PostgreSQL/Redis unreachable, bad `DATABASE_URL`, missing Redis | read `docker compose logs backend`; check postgres/redis health |
| backend healthy, `/api/` 502 | Nginx upstream/rewrite or backend port | check `docker compose logs nginx`, `port nginx 80`, `rewrite` ordering |
| `/api/` returns HTML | request hit the frontend, prefix not stripped | check `location /api/` and `set` before `rewrite` |
| `/` 502 | frontend not healthy or not listening on 3000 | `docker compose logs frontend` |
| `/admin/` 404/502 | admin not healthy, `/admin/` base mismatch, or upstream wrong | check `admin` logs, `admin/nginx-admin.conf`, `base` in `vite.config.ts` |
| asset smoke fails with HTTP 200 but `text/html` | `try_files … /index.html` served the SPA shell for a missing chunk, or the wrong API URL was baked in | rebuild with `VITE_API_URL`/`NEXT_PUBLIC_API_URL=/api`; check the asset path in the served HTML, do not edit `nginx.conf` mid-deploy |
| login fails but stack is "healthy" | `COOKIE_SECURE=true` on plain HTTP, wrong `CORS_ORIGIN`, or `NEXT_PUBLIC_API_URL` baked wrong | inspect cookies and the built bundle; rebuild with the right arg |
| every request 429 | no `trustProxy`, so all traffic shares the proxy IP | expected behind Nginx; size limits or add proxy trust deliberately |
| smoke fails but containers are healthy and the port looks right | `docker compose port` returned multiple bindings, so `P` contains a newline | pipe through `head -n1` |
| image built before a code change | Docker layer cache | rebuild with `--build` (the script does) |

Stop at the first structural cause. Do not "fix" a deploy by editing a compose file, Dockerfile,
`nginx.conf` or `.env` — that is a reviewed code change. Report the blocker.

---

## 7. Rollback

`./scripts/rollback.sh [prod|dev] [<good-sha>]` redeploys a known-good commit, re-waits for health
and re-runs the smoke checks. It also requires an established profile; production requires explicit
confirmation.

The `Deploy` workflow calls this script itself when `deploy.sh` or the `/admin/` smoke check fails,
targeting `.git/avyd-last-good-sha` (falling back to the previous `HEAD` on a checkout it has never
deployed). A manual rollback is for a host without CD, or when the automatic one reported
`ROLLBACK FAILED`.

Manual fallback when diagnosing:

```bash
git checkout -B rollback/<sha> <good-sha>
docker compose -f docker-compose.yml up -d --build --remove-orphans
# re-wait for health, re-smoke, then report
```

A rollback restores code and images. It does **not** undo data: `postgres-data` and `uploads-data`
survive. Prisma migrations are **forward-only** — rolling the image back does not revert a
migration that already ran, and an older binary may not understand the newer schema. Restore a
backup for that. Say so in the report.

---

## 8. Safety

- Never `docker compose down -v` / `down --volumes`: it drops `postgres-data`, `redis-data`,
  `uploads-data`.
- Never prune, never `docker volume rm`.
- Never run both stacks at once — both bind port 8080 by default (`NGINX_PORT` / `DEV_NGINX_PORT`). Stop one first; do not change
  the port to dodge the clash.
- Never report healthy without checking every service **and** the smoke checks.
- Never deploy production from an agent session: production is deployed by the `Deploy` workflow
  on `main`. A manual production run needs explicit in-session confirmation.
- Never `git commit`, `git push`, `git reset --hard` or `git clean` from a deploy.
- Never claim a check passed without pasting its real output.
- Never invent a fact about the deployment. If you did not verify it, say it is unverified.
