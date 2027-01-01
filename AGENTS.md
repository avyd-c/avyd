# AGENTS.md — avyd (آوید)

Four independent packages, no root workspace. Run every command from the package
directory it belongs to. `backend/`, `frontend/` and `admin/` are npm projects
(`package-lock.json` — use `npm`, never pnpm/yarn); `mobile/` is a Flutter package
(`pubspec.yaml` — use `flutter pub get`, never `npm install`).

**The source is the truth.** When a document and the code disagree, the code wins and the
document is fixed in the same change. This file is a map, not a substitute for reading the
module you are about to edit.

Verified against the working tree on **2027-01-01**: 41 controllers / 254 routes / 24 feature
modules plus `common/` on the backend, 68 `page.tsx` files and 30 store slices on the frontend,
254 backend specs, 185 frontend specs, 38 admin specs, 58 mobile test files.

---

## 1. Layout

```
backend/     NestJS 11 + Fastify + Prisma 7 + PostgreSQL 16 + Redis (port 5000)
frontend/    Next.js 16 App Router + Redux Toolkit + Tailwind 4 (port 3000)
admin/       Vite 6 + React 19 SPA admin panel                (port 3100, served at /admin/)
mobile/      Flutter Android app for business owners          (orders + debts + assistant)
nginx/       one shared reverse-proxy config for both Compose stacks
scripts/     preflight · deploy · rollback · backup · update · next-batch
.github/     workflows: CI (lint/test/build + image build) and Deploy (SSH on main)
docs/        01-overview … 10-assistant, plus known-gaps and issue triage
.opencode/   agents, commands, skills, conventions and the playbook
```

### backend/

Entry `src/main.ts` → `src/app.module.ts`. Feature modules, plus the cross-cutting `common/`:

`auth`, `user`, `subscription`, `upload`, `admin`, `messaging`, `menu`, `inventory`, `order`,
`media`, `assistant`, `employee`, `push`, `audit`, `complaint`, `customer`, `ratings`,
`recommendations`, `reports`, `expense`, `table`, `campaign`, `kitchen`, `blog` — plus the
cross-cutting `common/`.

`PushModule` is imported by `OrderModule`, not by `AppModule`. There is **no** global route
prefix — Nginx strips `/api`. The authoritative source is the controllers (254 routes).
[`docs/05-api/endpoints.md`](docs/05-api/endpoints.md) is rebuilt from the controllers (all 41
of them) — regenerate it there when a route changes before relying on the table.

Deepest references: `src/order/` (most layered and best tested), `src/menu/`, and
`src/common/response/` (the envelope).

### frontend/

Next.js 16 App Router, React 19, Tailwind 4, Redux Toolkit, `react-hook-form` + `zod`.
Path alias `@/*` → `src/*`. 30 slices under `src/store/` (29 folders; `reports/` holds two):
`user`, `ui`, `auth`, `menu`, `inventory`, `order`, `assistant`, `push`, `subscription`,
`employee`, `cashRegister`, `shift`, `complaint`, `customer`, `customerDebt`, `expense`, `media`,
`messaging`, `rating`, `recommendations`, `reports`, `profitLoss`, `stockProposal`, `tables`,
`kitchen`, `station`, `supplier`, `purchaseOrder`, `inventoryCount`, `campaign`.
Features live in `src/features/`; pages in `src/app/`. The old
`src/app/dashboard/admin/*` pages were removed when the panel moved to `admin/`.

Design rules: [`frontend/AGENTS.md`](frontend/AGENTS.md) — read it before writing UI.

### admin/

Vite 6 + React 19 SPA, Zustand, `react-router-dom` v7, `react-hook-form` + `zod`, Tailwind 4,
`lucide-react`. Path alias `@/*` → `src/*`. Only HTTP client is `src/libs/api.ts`. Route base
is `/admin/` (`vite.config.ts` `base`). Pages: users, edit user, plans, coupons,
subscriptions, analytics, audit, login, placeholder. Board and rules: [`admin/AGENTS.md`](admin/AGENTS.md)
and [`admin/docs/TODO.md`](admin/docs/TODO.md).

### mobile/

Flutter app for **business owners**: core, login, theme, localisation, assistant and the orders
feed/screens. Menu and inventory screens are not built yet. `android/` **is committed**.
Entry `lib/main.dart`; HTTP in `lib/core/network/api_client.dart`; pure logic in
`lib/core/*`; UI in `lib/features/*`. Rules: [`mobile/AGENTS.md`](mobile/AGENTS.md);
rationale: [`docs/09-mobile/`](docs/09-mobile/).

---

## 2. Setup

```bash
cd backend && cp .env.sample .env        # then fill secrets
cd backend && npm install && npm run start:dev

cd frontend && npm install && npm run dev
cd admin && npm install && npm run dev
```

- Backend needs PostgreSQL 16 and Redis (`DATABASE_URL`, `REDIS_HOST`/`REDIS_PORT`). Apply the
  schema before the first boot: `cd backend && npx prisma migrate deploy`. Redis is not optional:
  `CacheModule.registerAsync` connects at module init, so the backend crash-loops without it.
- Frontend has no `.env.sample` (env files are gitignored). Set `NEXT_PUBLIC_API_URL`
  (e.g. `http://localhost:5000`) or go through Nginx with `/api`.
- Admin ships a tracked `.env.sample` (copy it to `.env`); `VITE_API_URL` defaults to `/api`,
  and the Vite dev proxy sends `/api` to `http://localhost:5000`.
- Ports: backend `5000` (`main.ts` fallback and `.env.sample`), frontend `3000`, admin `3100`.
  The root `README.md` port table matches these.
- Mobile needs Flutter `>= 3.35` / Dart `>= 3.10`. The `android/` wrapper **is committed**, so
  `cd mobile && flutter pub get` is enough (regenerate only if `mobile/android/` is missing:
  `flutter create --platforms=android --org ir.avyd --project-name avyd_mobile .`).
  Run with
  `flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000` (emulator; use the LAN IP on a
  device, keep `/api` when going through Nginx). There is **no** `.env` in `mobile/` — never add
  one; config is `--dart-define` only.

---

## 3. Backend gotchas

- **Fastify, not Express.** Use `FastifyReply` / `FastifyRequest` / `CustomFastifyRequest` and
  `@Res({ passthrough: true })`. Never import an Express type.
- **Validation is strict.** `AppValidationPipe` is `whitelist + forbidNonWhitelisted +
  transform`; an undeclared DTO field is a 400. Every numeric input needs `@Type(() => Number)`;
  multipart booleans need `@Transform`. No TypeScript `enum`s — const array + derived union.
- **Envelope is global and one-way.** Controllers return a `Result` from `ResponseFactory`
  (`this.results.data(...)`, `.message(...)`, `.messageOnly(...)`, `.paginated(...)`), a plain
  payload, a string, or the legacy `{ data, message }` pair. `ResponseInterceptor` normalises all
  of them to `{ success, data, message, statusCode, meta?, errors? }`. Never hand-build
  `{ success, statusCode }` in a controller.
- **Errors are i18n keys.** Domain layers throw `NotFoundException('order.not_found')` etc.;
  `AllExceptionsFilter` translates. Ownership violations are **404**, never 403.
- **Routes:** `GET /`, `GET /:id`, `POST /create`, `POST /update`, `DELETE /:id`. No `PUT`/`PATCH`
  — none exist in the codebase, even though CORS lists them.
- **Guards are per route**, never class-level: `@UseGuards(JwtAuthGuard, RolesGuard)`. Employee
  capability checks join the stack as `@UseGuards(..., CapabilitiesGuard)` with
  `@RequireCapabilities('resource:action')` (see `employee/employee-capabilities.ts`); owner/admin
  bypass them and register scoping still composes.
  Role decorators sit on admin-scoped routes: `@Roles('admin')` in `admin.controller.ts`,
  `@Roles('user', 'admin')` on the order-status route, and on the employee, cash-register and
  shift routes. Identity comes from `@User() { userId }: payloadType`; controllers forward
  `userId` and the service enforces ownership.
- **Throttling is opt-in and route-level.** The globally registered `ThrottlerSkipGuard` is inert:
  it reads a `'throttle'` metadata key that `@nestjs/throttler` v6 never writes, so it returns
  `true` for every route. `@Throttle({...})` alone enforces nothing — a throttled route needs
  `@UseGuards(ThrottlerGuard)` as well. Default is 5/min; `POST /auth/refresh` is 20/min.
  `main.ts` boots the adapter from `src/fastify-options.ts`, which sets `trustProxy: 1` (one
  Nginx hop), so behind Nginx the bucket key is the real client IP, not the proxy IP.
- **CORS** allows `GET, POST, PUT, PATCH, DELETE` with `credentials: true`; the de-facto route
  convention above still applies.
- **Cookies:** both tokens are `httpOnly`. `secure` follows `COOKIE_SECURE === 'true'`;
  `sameSite` follows `COOKIE_SAMESITE` (default `lax`, forced back to `lax` if `none` without
  `secure`). On plain `http://localhost`, `secure: true` / `sameSite: 'none'` means the browser
  will not store them.
- **i18n:** `nestjs-i18n`, fallback `fa`, resolvers `?lang` / `x-lang` / `Accept-Language`.
  Every user-facing key goes in **both** `src/i18n/fa/<ns>.json` and `src/i18n/en/<ns>.json`,
  flat snake_case. Parity is enforced by `src/i18n/i18n-parity.spec.ts` and
  `src/i18n/i18n-catalog.spec.ts` — run them when you touch DTOs or messages.
- **Uploads:** `@fastify/static` serves gitignored `./uploads/` at `/uploads/`;
  `@UploadForm('./uploads/<tree>')` writes files, coerces multipart fields and deletes files if
  the handler throws. Stored paths are repo-relative. Replacements delete the old file.
- **Data access is Prisma 7 + PostgreSQL 16.** `PrismaModule` is global; `PrismaService` is the
  only client (a driver adapter is mandatory in v7). The generated client lives in gitignored
  `src/generated/prisma` and is produced by `prebuild`/`pretest`/`prisma:generate`. Ids are UUIDs,
  not ObjectIds. Schema: `backend/prisma/schema.prisma`; migrations: `backend/prisma/migrations/`
  (`prisma migrate deploy` in the container CMD, `prisma migrate dev` only on a laptop). Read
  [`.opencode/docs/CONVENTIONS-postgres.md`](.opencode/docs/CONVENTIONS-postgres.md) before
  touching a repository.
- **Layering:** repository = Prisma access + mapping; service = orchestration, ownership,
  business rules, response shaping. Relations replace `populate`, multi-write invariants run in
  `prisma.$transaction`, and the wire keeps `_id` via `src/common/utils/wire.ts`.
- **Tests:** colocated `*.spec.ts`, Jest, manual `setup()` + `as never` style, negative
  assertions after rejected calls. TDD is the norm: write the spec first and watch it fail.
  `src/common/**` is the exception that must now be covered file by file.

Reference: [`docs/03-backend/structure-and-patterns.md`](docs/03-backend/structure-and-patterns.md),
[`.opencode/docs/CONVENTIONS-backend.md`](.opencode/docs/CONVENTIONS-backend.md).

---

## 4. Frontend gotchas

- `src/libs/axios.ts` is the only configured client: `baseURL = NEXT_PUBLIC_API_URL`,
  `withCredentials: true`, `Accept-Language: fa`, single-flight `POST /auth/refresh` on 401 and
  exactly one retry. Auth travels in HttpOnly cookies — JS never reads a token and no
  `Authorization` header is sent. Do not create another axios instance.
- Auth state lives in Redux (`src/store/auth/`, `src/store/user/`); 401 handling dispatches
  `logout()` + `setUser(null)` (`src/store/handleError.ts`).
- **Server state lives in `createAsyncThunk` + `createSlice`**, never React Query.
  Do not add React Query (`@tanstack/react-query` is not a dependency); there is no
  `QueryClientProvider`.
  Add every new reducer to `src/store/rootReducer.ts`; the persist whitelist in `src/store/index.ts` is
  `["ui", "auth", "menu", "push"]` (menu = offline last-good cache transform, push = Web Push
  subscription controls; logout resets push).
- **Tests are `vitest`, pure helpers only** (`npm test`, colocated `*.spec.ts`; 118 files). There
  is no DOM/component test setup. Don't add one unless asked; the gate is
  `npm run lint && npm run test && npm run build`.
- UI is Persian RTL: `<html lang="fa" dir="rtl">`, Vazirmatn, toast `rtl`. Keep new UI RTL-aware,
  every colour needs a `dark:` pair, and image URLs come from `src/libs/menu-image.ts`.
- Forms: `react-hook-form` + `zod`; schemas export `z.infer` and `z.input`; submit disabled on
  `pending || isSubmitting`.

Reference: [`frontend/AGENTS.md`](frontend/AGENTS.md),
[`.opencode/docs/CONVENTIONS-frontend.md`](.opencode/docs/CONVENTIONS-frontend.md).

---

## 5. Admin gotchas

- `src/libs/api.ts` is the only HTTP client: `/api` base, `withCredentials`, `Accept-Language:
  fa`, one refresh-and-retry on 401, `unwrap()` for the envelope.
- Zustand for client and server state. Do not add Redux or React Query.
- Forms use `react-hook-form` + `zod` via `@hookform/resolvers`; schemas live in `src/schemas/`.
- Persian RTL, dark mode on every colour, `lucide-react` only, glass-card style inherited from
  `frontend/AGENTS.md`. `src/pages/UsersPage.tsx` is the reference page.
- The SPA is served under `/admin/` (`base`, router basename, and `nginx-admin.conf` all agree).
  Do not change one without the others.
- Tests are `vitest`, pure helpers/stores only (29 files). Gate:
  `npm run lint && npm run test && npm run build`.
- Do not touch `../frontend/` or `../backend/` from an admin-only task.

---

## 6. Mobile gotchas

- **Auth is cookie-only for native clients too.** Login responses put tokens in `Set-Cookie`
  only; `POST /auth/refresh` reads `req.cookies['refreshToken']` exclusively. The app keeps a
  `PersistCookieJar`; Bearer alone cannot renew a session.
- `AuthInterceptor` mirrors `frontend/src/libs/axios.ts`: one in-flight refresh shared by all
  401s, exactly one retry per request, never retry the refresh itself. `POST /auth/refresh` is
  throttled to 20/min — don't "simplify" the single-flight.
- `lib/core/network/api_client.dart` is the **only** place a `Dio` may be built.
- `lib/core/**` stays free of widgets and `BuildContext`; `lib/features/**` holds UI.
- Only user preferences persist (theme). **No server state, no tokens in
  `shared_preferences`** — the session comes from the cookie jar and is re-validated with
  `GET /user/me` on cold start.
- Real-time is 30-second delta polling of `GET /orders/feed`; there is no SSE/WebSocket server.
- Unknown DTO fields are still a 400. Send exactly the documented body; multipart bracket paths
  such as `workingDays[0]` are reassembled server-side, so a naive `[]` fails.
- Tests are pure only, mirrored under `test/`; `flutter test`. No widget/golden tests unless the
  decision is made explicitly and `mobile/AGENTS.md` is updated.

---

## 7. Docker / Nginx (production and development)

```bash
docker compose up -d --build                          # production
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml up --build   # development (watch + HMR)
```

- Six services: `postgres`, `redis`, `backend`, `frontend`, `admin`, `nginx`. Only `nginx`
  publishes a host port (`NGINX_PORT` in prod, `DEV_NGINX_PORT` in dev, both default `8080`). Everything else talks over the internal `app`
  network using service names.
- Nginx: `/api/*` → `backend:5000` with the `/api` prefix stripped; `/admin/*` → `admin:3100`;
  `/` → `frontend:3000`. Upstreams resolve per request (`resolver 127.0.0.11` + variable
  `proxy_pass`), so app restarts don't 502. In `location /api/`, `set` must precede
  `rewrite ... break`.
- `NEXT_PUBLIC_API_URL` (frontend) and `VITE_API_URL` (admin) are **build args** baked into the
  bundles, default `/api`. Changing them requires a rebuild, not a restart.
- Backend `GET /` is liveness — unauthenticated, unthrottled, **enveloped**:
  `{success, message: "Hello World!", data: null, statusCode}`. The compose healthcheck and deploy
  smoke use `GET /health/ready` instead: it probes Prisma (`SELECT 1`) and the Redis cache
  (write/read/delete), returns 200 with `data: {status: "ok", database: "up", cache: "up"}` or 503
  through `AllExceptionsFilter` when either dependency is down. Smoke D also asserts the 404 status,
  not just the envelope (#41).
- Root `.env` is the only production config (gitignored). Never add another `.env`; backend local
  dev still uses `backend/.env`, and dev Compose interpolation uses the committed, secret-free
  `docker-compose.dev.env` (`DEV_*` keys only) via `--env-file` (#7). `scripts/preflight.sh` is the
  required-variable gate and rejects `replace-me…` placeholders.
- Dev stack: bind mounts + named `node_modules` volumes, its own inline credentials, database
  `avyd_dev`, webpack polling (Turbopack misses container bind-mount events), an
  `uploads-dev-data` volume, and its own `nginx` healthcheck.
- Stop one stack before starting the other — both bind port 8080 by default (`NGINX_PORT` / `DEV_NGINX_PORT`). Never
  `docker compose down -v`, `docker system prune`, or `docker volume prune`: those drop
  `postgres-data`, `redis-data`, `uploads-data`.
- Image bases are pinned (`node:22-bookworm-slim`, `postgres:16-alpine`, `redis:7-alpine`,
  `nginx:1.27-alpine`) and Dockerfiles pin `npm@11` because the lockfiles are npm-11-generated.
  The backend image installs OpenSSL (Prisma's schema engine needs it) and runs
  `prisma migrate deploy` before `node dist/main`.
- CI/CD is `.github/workflows/ci.yml` (lint/test/build + the `scripts/tests` harnesses +
  the three image builds) and `deploy.yml` (after green CI on `main`: SSH, checkout the same
  commit, run `scripts/deploy.sh`, smoke `/admin/`, roll back on failure). Secrets and the
  server-side contract are in
  [`docs/06-infrastructure/ci-cd.md`](docs/06-infrastructure/ci-cd.md). A laptop must not deploy
  over SSH; a merge into `main` is the deploy trigger.

Deploy runbook: [`.opencode/skills/deploy/SKILL.md`](.opencode/skills/deploy/SKILL.md) and
`scripts/deploy.sh [prod|dev]`. Backup/restore and update are `scripts/backup.sh` and
`scripts/update.sh`; batch work is `scripts/next-batch.sh`. For hosts with blocked direct
internet, `scripts/update-with-proxy.sh [prod|dev] --proxy URL` verifies the proxy, then hands
over to `deploy.sh` and removes the proxy env on exit; **a proxy is mandatory** (`--proxy` or
`PROXY_URL`, no defaults) and a run without one exits 2 with usage. Its mocked regression
harness is `scripts/tests/proxy-required.spec.sh` (never contacts a proxy host).

---

## 8. OpenCode workflow

Configuration is V2: [`opencode.json`](.opencode/opencode.json) with `default_agent`,
`permissions` and `experimental.subagent_depth`. Agents live in `.opencode/agents/`, commands in
`.opencode/commands/`, skills in `.opencode/skills/` (canonical plural directories). Config is
hot-reloaded on save; `/reload` forces it.

| role | file | what it does |
| --- | --- | --- |
| `lead` | `agents/lead.md` | **primary/default agent** — decomposes, delegates, integrates, gates, reports |
| `recon` | `agents/recon.md` | one read-only codebase question |
| `contract` | `agents/contract.md` | locks the HTTP wire + both i18n locales before both sides are built |
| `backend` | `agents/backend.md` | `backend/` only, test-first |
| `frontend` | `agents/frontend.md` | `frontend/` only |
| `admin` | `agents/admin.md` | `admin/` only |
| `verify` | `agents/verify.md` | runs gates, triages failures, edits nothing |
| `review` | `agents/review.md` | read-only review of the final diff |
| `deploy` | `agents/deploy.md` | Docker Compose deploy / rollback under an established profile |

- **Every request starts with the `change-workflow` skill.** It is the mandatory
  decompose → minimal change → tests → gate → review → scenario test → fix loop. The playbook
  (`.opencode/docs/PLAYBOOK.md`) adds the delegation and wave mechanics.
- Models are **not pinned** in agent files; each subagent inherits the session model. The old
  `opencode/space-bunny-free` and `opencode/muse-spark-1.3-contributor-free` IDs are no longer in
  the catalog, so a pinned agent cannot start. Verified free IDs on 2026-11-29 include
  `opencode-go/beam-free`, `opencode-go/iceman-contributor-free`, `opencode/flint-40b-free` and
  `opencode/deepseek-v4.1-flash-free`; retier only after a real invocation proves an ID works.
- Commands: `/feature`, `/review`, `/ship`, `/next-issue`, `/next-batch`. They are prompt
  templates, not permission grants. `/next-batch` runs a whole batch from `scripts/next-batch.sh`.
- Skills: `change-workflow`, `deploy`, `issue-workflow`. Do not add a skill for something a
  package `AGENTS.md` already covers.
- `experimental.subagent_depth: 1` — a subagent cannot spawn another; all fan-out belongs to
  `lead`.

The old `orchestrator` agent was removed in `8a0a756`; `lead` is its replacement, not a second
coordinator. Do not run two writers against the same change.

---

## 9. Server profiles and deploy safety

Establish the profile **before any deploy-shaped command**, in this order: `DEPLOY_PROFILE` →
running compose project → server checkout path → otherwise `local-dev`.

| profile | detected by | allowed |
| --- | --- | --- |
| `local-dev` | nothing above resolves (the default): no `DEPLOY_PROFILE`, no running `avyd` compose project, not a server checkout | change code, run gates, commit, merge into `main`, push `main`. **Never deploy.** |
| `server-staging` | `DEPLOY_PROFILE=server-staging`, or a running `avyd` project (`avyd-dev` is the dev stack and is never a deploy target), or the server checkout with a populated root `.env` | everything above, plus deploy/rollback of that stack via `deploy` |
| `server-production` | `DEPLOY_PROFILE=server-production`, or the user stated in-session that this is production. **Never inferred** | as above; production is deployed by the `Deploy` workflow on `main`, and a manual production run needs explicit confirmation |

- `DEPLOY_PROFILE` is the explicit override. Valid values are exactly `local-dev`,
  `server-staging`, `server-production`; anything else is an error to report, not to coerce.
- Conflicting or unreadable signals → stop and ask. Never default to a deploy-capable profile.
- A laptop session stops after the merge into `main` (or the branch/PR, when no issue pipeline
  is running). The `Deploy` workflow owns the deploy; a laptop must not improvise one over SSH.
- Production is never inferred from a populated `.env` or a running stack. The standing decision
  to deploy `main` automatically is recorded in `docs/06-infrastructure/ci-cd.md`; an individual
  session still may not deploy production by hand.
- Never `down -v`, never prune, never run both stacks at once, never edit `.env`, a compose file
  or `nginx.conf` mid-deploy to make it pass.

Full procedure: [`.opencode/skills/deploy/SKILL.md`](.opencode/skills/deploy/SKILL.md).

---

## 10. Issues, branches, CI

**The live tracker is GitHub.** Verified 2026-12-10: `git remote -v` is
`git@github-avyd:avyd-c/avyd.git` (`github.com/avyd-c/avyd`); `gh` is installed and
authenticated; `glab` is **not** installed. Older notes and a few `docs/` pages still mention
GitLab or a previous remote — that is history, not the live tracker. Confirm before acting on an
issue number.

- Labels: `type:` (`bug`, `security`, `feature`, `infra`, `tech-debt`, `ux`, `docs`), `area:`
  (`backend`, `frontend`, `infra`, `both`), `priority:` (`high`/`medium`/`low`), `size:`
  (`S`/`M`/`L`), and `status:` (`backlog`, `ready`, `in-progress`, `done`), plus the bare
  `in-progress` workflow label.
- `status:backlog` is never picked up. `status:ready` plus `size:S|M` is eligible. `size:L` is
  split first. `area:both` requires a `contract` step before either side is written.
- `origin/main` is the only branch today (`develop` does not exist). Branch from `origin/main`
  and merge back into `main` (open a PR instead if branch protection requires one); naming:
  `feat/<n>-<slug>`, `fix/<n>-<slug>`. CI already triggers on `develop` too, in case it is created.
- **CI is `.github/workflows/ci.yml`.** Every push and pull request runs backend, frontend,
  admin, every `scripts/tests` harness and the three image builds; `CI success` is the single
  required check. The `Deploy` workflow (`.github/workflows/deploy.yml`) deploys `main` after
  that check passes (SSH, same commit, `scripts/deploy.sh`, `/admin/` smoke, rollback). The
  manual gate in §11 is still the pre-push gate and the only gate for `mobile/`. Do not claim a
  run passed without the Actions log.
- Selection and closing rules: [`.opencode/skills/issue-workflow/SKILL.md`](.opencode/skills/issue-workflow/SKILL.md).

---

## 11. Verify (the manual gate)

Run the package's own command; do not chain across packages. For a backend gate use the
read-only eslint form — `npm run lint` has `--fix` and would mutate the tree.

CI runs the same Node gates (plus the `scripts/tests` harnesses and the three image builds) on
every push and pull request; the commands below remain the pre-push gate and the only gate for
`mobile/`.

```bash
# backend
cd backend && npx eslint "{src,apps,libs,test}/**/*.ts"   # no --fix
cd backend && npm test
cd backend && npm run build
cd backend && npx jest src/order/services/order.service.spec.ts   # one spec

# frontend
cd frontend && npm run lint && npm run test && npm run build

# admin
cd admin && npm run lint && npm run test && npm run build

# mobile (Flutter at /opt/flutter on this server; 58 test files / 743 cases last verified green 2026-12-19)
cd mobile && flutter analyze && flutter test && flutter build apk --release
```

Order: lint → test → build. No pre-commit hooks exist. If a suite cannot run because PostgreSQL,
Redis, `.env`, `node_modules` or the Flutter SDK is missing, say so and report `BLOCKED` — do
not call it a passing gate. Backend unit specs do not need a database; the migration/boot smoke
 test does.

---

## 12. Known gaps and intentionally absent things

Do not "fix" these without an explicit request; they are product/architecture decisions or
tracked work, not accidents.

- `frontend` has no DOM/component tests; `admin` and `mobile` test pure logic only.
- No React Query in the frontend; do not add `@tanstack/react-query`.
- No WebSocket/SSE; mobile polls `GET /orders/feed` every 30 seconds.
- TLS is opt-in only: `nginx/nginx.conf` is HTTP-only (`listen 80`) and `nginx/nginx-tls.conf`
  adds 443. Certificate provisioning/DNS is the remaining ops step, so `COOKIE_SECURE=true`
  still breaks cookie auth unless the TLS template is active.
- Schema changes require a Prisma migration (`prisma migrate dev --name …` locally; the container
  runs `prisma migrate deploy`). There is no schema synchronisation and no hand-run SQL on prod.
- Mobile has orders, customer debts, assistant and menu browsing; menu editing, inventory screens and push-token registration are still missing.
- CI does not cover `mobile/`: no Flutter SDK on the runners, so `flutter analyze && flutter test`
  stays manual. The three Node packages and their Docker images do have CI.
- `docs/08-reference/known-gaps.md` is the maintained list of open gaps and doc/code drift.
  Read it before trusting an older page; update it when a gap closes.

---

## 13. Evidence and reporting

- Never report a command as passing without pasting its real output. "Looks fine" is not a
  result.
- Report: files changed, exact commands with pass/fail/counts, what was deliberately left out,
  and what could not be verified (no PostgreSQL/Redis, no browser, no Flutter SDK) with the reason.
- Flag documentation drift you find. Fix the part your change owns; do not silently rewrite
  unrelated docs.
- Never commit or push unless the user asked for it or the issue pipeline explicitly owns the
  step. Never merge an MR, never push to `main`, never force-push a shared branch.
