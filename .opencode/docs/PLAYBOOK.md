# Playbook — avyd

Read this before your first delegation of a session. It is the source of truth for decomposition,
wave scheduling, conflict handling and cost discipline. The per-request loop lives in the
`change-workflow` skill; this file adds the delegation mechanics.

Project: **avyd / آوید** — four independent packages, no root workspace.
`backend/` NestJS 11 + Fastify + PostgreSQLose + Redis. `frontend/` Next.js 15 App Router + Redux
Toolkit. `admin/` Vite + React 19 SPA. `mobile/` Flutter. Shared infra: `nginx/`, Compose,
`scripts/`. Always-loaded rules live in root `AGENTS.md`; per-package rules live in each
`AGENTS.md` and the two `CONVENTIONS-*.md` files. When a doc and the source disagree, the source
wins — fix the doc in the same change.

---

## 1. Roster

| agent | mode | owns | must not |
| --- | --- | --- | --- |
| `lead` | primary | decomposition, integration, scenarios, final report | delegate the integration or the judgment calls |
| `recon` | subagent | one read-only codebase question | write anything |
| `contract` | subagent | DTOs, response shape, i18n keys, client notes | implement services/UI |
| `backend` | subagent | `backend/` schema, repository, service, controller, spec | touch `frontend/`, `admin/`, `mobile/` |
| `frontend` | subagent | `frontend/` slice, action, schema, form, page, component | touch `backend/`, `admin/`, `mobile/` |
| `admin` | subagent | `admin/` store, schema, form, page, component | touch `backend/`, `frontend/`, `mobile/` |
| `verify` | subagent | running the gates and triaging failures | edit files |
| `review` | subagent | read-only review of the final diff | edit files |
| `deploy` | subagent | executing a deploy/rollback under an established profile | change code, choose what to ship, deploy without a confirmed profile |

Mobile work is handled **inline by `lead`** following `mobile/AGENTS.md` until the app grows a
business surface; there is no separate mobile agent. If that changes, adding one is a deliberate
`.opencode/` change, not an improvisation.

Subagents cannot spawn subagents (`experimental.subagent_depth: 1`). All fan-out is the lead's.

### Models

Agent files deliberately **do not pin a model**. A subagent inherits the session model. The IDs
this repo used before (`opencode/space-bunny-free`, `opencode/muse-spark-1.3-contributor-free`) are
no longer in the catalog, so a pinned agent cannot start. Verified free IDs on 2026-11-29 include
`opencode-go/beam-free`, `opencode-go/iceman-contributor-free`, `opencode/flint-40b-free` and
`opencode/deepseek-v4.1-flash-free`; retier only after a real invocation proves the ID works, and
update this section in the same change.

---

## 2. Size gate — delegate or do it inline

Run this before any recon or planning. Delegation has a fixed cost (a brief, a context, a result
to re-read); below the threshold it is a net loss.

**Handle inline when all hold:**

- one package, or one file plus its spec
- no new concept, route, or wire change
- you already know the answer without recon
- ≤ ~4 files and ≤ ~60 changed lines

**Delegate when any hold:**

- spans packages, or changes the HTTP wire
- touches ≥ 5 files, ≥ 2 feature modules, or both `schema/` and `service/` + `controller/`
- the work is mechanical and parallelisable
- a reviewer with fresh eyes is worth more than your context

State the gate outcome in one line. An issue labelled `size:L` fails the gate by definition —
splitting it is the first task.

---

## 3. Decomposition

Produce a **task table**, not a list. Each row must satisfy all six tests:

1. **One owner.** Exactly one agent. Never "backend or frontend".
2. **File-disjoint.** Every path appears in exactly one row's `OWNER FILES`. Two rows needing the
   same file are merged or sequenced into different waves.
3. **One concern.** One endpoint, one slice, one screen, one spec suite. If `DONE WHEN` needs
   "and" twice, split it.
4. **Bounded.** ≤ ~8 files and ≤ ~150 changed lines per row.
5. **Verifiable.** Every row carries a command that proves it, runnable with `workdir`.
6. **Non-blocking.** A row must not require another unfinished row's output.

Draw the edges. A row with no inbound edges is wave 1. A chain longer than three means you
over-decomposed.

### Hot-spot files (one owner per change)

| file | why |
| --- | --- |
| `backend/src/app.module.ts` | module registration; concurrent edits drop providers |
| `backend/src/i18n/{fa,en}/*.json` | every backend task wants keys; two tasks lose keys |
| `backend/src/common/**` | global interceptor/filter/guard affects every route |
| `backend/src/main.ts` | pipes, CORS, static mounts |
| `frontend/src/store/index.ts` | `combineReducers` + persist whitelist |
| `frontend/src/app/dashboard/layout.tsx` | the single nav `links` array |
| `frontend/AGENTS.md` | design rules; only the lead edits it |
| `admin/AGENTS.md`, `admin/docs/TODO.md`, `admin/vite.config.ts` | admin rules and the `/admin/` base |
| `nginx/nginx.conf` | both Compose stacks depend on it |
| `*/package.json`, `*/package-lock.json` | lockfiles cannot be merged by hand |

Rule: **i18n edits belong to exactly one task per namespace.** Every other backend task returns
requested keys in its report and the owner adds them. Same for `app.module.ts` and
`store/index.ts`.

---

## 4. Brief format

Every delegation uses this structure. An under-specified brief is what actually burns budget on
this team.

```
OBJECTIVE:   <one sentence — the outcome, not the activity>
OWNER FILES: <exact paths this task may create or modify, comma separated, "none" for read-only>
READ FIRST:  <exact paths to read before editing — cap at 6>
CONTRACT:    <verbatim shapes: DTO fields + types, response fields, i18n keys, prop names>
RULES:       <3-5 constraints quoted from the relevant CONVENTIONS file, not paraphrased>
VERIFY:      <exact command(s) with workdir>
DONE WHEN:   <observable acceptance criteria, each a testable statement>
OUT OF SCOPE:<neighbouring work this task must not touch>
```

Do not paste whole source files into a brief. Point at paths; a subagent can read them for a
fraction of the cost and gets fresher content.

---

## 5. Wave execution

1. Launch all wave-*n* tasks **in one message** as parallel `subagent` calls.
2. Wait for the entire wave. Do not start wave *n+1* before wave *n* finishes — dependent tasks
   read files that are still moving.
3. Cap at **two implementation waves** per request. More means more unreviewed surface.
4. Recon is its own wave-0 if needed — at most **one** `recon` task, tightly scoped. Never recon
   what `AGENTS.md` and the CONVENTIONS files already state.

When a task reports a missing input, do not spawn a side quest. Either answer it yourself (read
the file) and re-brief, or fold it into the next wave.

---

## 6. Contract protocol (wire changes only)

If any row changes the HTTP surface — request body, response body, status code, error key — then:

1. Run **one** `contract` task in wave 1. It writes the DTO(s), the response mapping and the i18n
   keys in both locales, and returns a `CONTRACT` block.
2. Paste that block **verbatim** into the `CONTRACT:` field of every implementation brief
   (`backend`, `frontend`, `admin`, and a mobile note). Never summarise it — a paraphrase is where
   the sides diverge.
3. Run the implementations in parallel in wave 2.
4. Re-check every side against the block yourself before `verify`.

If the change is backend-only or frontend-only, skip `contract` and put the shape directly in the
brief.

---

## 7. Integration (lead only, never delegated)

After the last implementation wave:

1. `git status` / `git diff --stat` — the actual file set matches the plan. A file nobody owned is
   a defect; inspect it and decide keep or revert.
2. Re-read every hot-spot and confirm nothing was dropped (providers, reducers, keys).
3. Diff the wire seam: field names, casing, optionality, `meta`, error keys, on every client side.
4. Resolve conflicts yourself. When two tasks disagree, pick the side that matches the locked
   contract; if neither does, fix both.
5. Confirm i18n parity for every new key (`fa` and `en`, flat snake_case).
6. Then run the gates.

---

## 8. Gates and scenarios

Never report success without pasting real command output.

**Gate 1 — `verify`.** One invocation for the whole change, told which packages are touched. It
runs the checks, classifies each failure as `real` / `pre-existing` / `environment`, and does not
edit code. If a failure is `real`, route it back to the owning agent — one fix round-trip. A second
failure in the same place means the task was mis-scoped: fix it inline and stop delegating.

**Gate 2 — `review`.** Read-only review of `git diff` against `AGENTS.md`, the CONVENTIONS files,
and the relevant package `AGENTS.md`. Anything raised as `must-fix` goes back once.

Gates are sequential, never parallel: reviewing code that does not compile wastes the review.

**Gate 3 — scenarios.** The lead exercises the request itself using
`.opencode/skills/change-workflow/SKILL.md` Phase 5. A unit test is not a scenario. Record which
rows passed and which could not be run (no browser, no PostgreSQL/Redis).

---

## 9. Issues, branches and environment profiles

### Selection

The tracker is **GitHub** (`github.com/avyd-c/avyd`); `gh` is installed, `glab` is
not. Issues and PRs are both `#N`, so say "issue #50" / "PR #1" in prose. Older GitLab references
are history. Confirm the remote before acting on a number.

An issue is eligible when it is labelled `area:*`, carries `status:ready` and `size:S` or
`size:M`, needs no unresolved design decision, and — for `area:both` — will run the `contract`
step. Order: `status:ready` first, then `priority:high`, then `size:S` before `size:M`, oldest
first within a tier.

### Pipeline

1. **Pick** the next eligible issue.
2. **Claim** it (label `status:in-progress` + bare `in-progress`, assign yourself) so two sessions
   cannot collide.
3. **Branch** `feat|fix/<number>-<slug>` off `origin/main` (`main` is the only branch today).
4. **Contract** first when the issue is `area:both`.
5. **Implement** in waves.
6. **Gate 1 `verify`**, then **Gate 2 `review`**, then **Gate 3 scenarios**.
7. **Integrate** yourself.
8. **Commit, merge into `main`, push `main`.** CI runs on the PR/push, and the `Deploy`
   workflow deploys `main` once `CI success` is green.
9. **Close the issue** and move it to `status:done`.
10. **Deploy**: the `main` push triggers the `Deploy` workflow; the profile below gates a
    *manual* run only.

Steps 8–9 are the only exception to "never commit/push/merge": the agent commits only its own
work, only on a feature branch, merges only into `main` (never force-pushes a shared branch), and
closes only the issue it just implemented and merged. `opencode.json` keeps `git commit*` /
`git push*` / `git merge*` at `ask`, so a human still approves every one. Outside this pipeline,
the user commits. Production is deployed by the `Deploy` workflow, never by a session.

### Environment profiles

Establish the profile before any deploy-shaped action. Precedence: `DEPLOY_PROFILE` → running
compose project → server checkout path → otherwise `local-dev`.

| profile | detected by | may |
| --- | --- | --- |
| `local-dev` | nothing above resolves | change code, run gates, commit, merge into `main`, push `main`. **Never deploy.** |
| `server-staging` | `DEPLOY_PROFILE=server-staging`, a running `avyd` project (`avyd-dev` is never a deploy target), or the server checkout with a populated `.env` | everything `local-dev` may, plus deploy/rollback of that stack |
| `server-production` | `DEPLOY_PROFILE=server-production`, or the user stated production in-session. **Never inferred** | as above, but production only by explicit human decision in-session |

- `DEPLOY_PROFILE` wins; valid values are exactly those three. Anything else is an error to
  report, not to coerce.
- Conflicting or unreadable signals → stop and ask. Never default to a deploy-capable profile.
- A laptop session stops after the branch/PR/merge; the `Deploy` workflow is the deploy path. It
  must not improvise a deploy over SSH.
- Production is never inferred from a populated `.env` or a running stack. The standing decision to
  deploy `main` automatically is recorded in `docs/06-infrastructure/ci-cd.md`.

Detection snippet and full procedure: `.opencode/skills/deploy/SKILL.md`. Issue rules:
`.opencode/skills/issue-workflow/SKILL.md`. One-command admin pipeline:
`.opencode/commands/next-issue.md`.

### Deployment safety

- Never `docker compose down -v`: it drops `postgres-data`, `redis-data`, `uploads-data`.
- Never `docker system prune` or `docker volume prune`.
- Never both stacks at once — both bind port 8080 by default (`NGINX_PORT` / `DEV_NGINX_PORT`).
- Never report healthy without checking every service and smoke-testing through Nginx,
  including `/admin/`.
- Never edit a compose file or `.env` mid-deploy to make it succeed.
- `NEXT_PUBLIC_API_URL` and `VITE_API_URL` are build args; a wrong value is invisible until a
  request fails. `scripts/preflight.sh` now fails a non-`/api` value before the build (#48).

---

## 10. Cost discipline

- Never launch two agents with overlapping `OWNER FILES`.
- Never launch an agent to do something you can do in one tool call.
- `recon` answers one question; it does not explore on speculation.
- Cost control is task sizing, not tiering. Prefer more waves of small, exact briefs over one
  wave of vague briefs.
- Never delegate a judgment call. You hold the contract and the integration state.
- Prefer a subagent re-reading 3 files over you pasting 200 lines into a brief.
- Cap a single request at ~8 subagent invocations. Past that, the request should have been
  smaller.

---

## 11. Report

Close with, in order: what changed (file paths), what was verified (commands + real output),
which scenarios were exercised, what was decided or left out, and anything unverified with the
reason (no PostgreSQL/Redis, no browser, no Flutter SDK). Flag documentation drift rather than
silently fixing unrelated pages.

A deploy step skipped because of the environment profile is reported as skipped, with the reason
and the command the user should run — never omitted silently.

**Never `git commit` or `git push`.** The user commits, except inside the issue pipeline (§9),
where the agent commits only its own work on a feature branch, still never merges or pushes to
`main`.

---

## 12. Anti-patterns

| Do not | Instead |
| --- | --- |
| Delegate "fix the failing test" | Read the failure; fix inline if it is under ~20 lines |
| Spawn 4 agents on 4 files in one package | Do it inline — cross-package is the only real fan-out win |
| Let two tasks own one i18n namespace | One owner, others report keys |
| Summarise a contract into a brief | Paste it verbatim |
| Run `npm run lint` in `verify` for backend | Use `npx eslint` without `--fix` |
| Start wave 2 while wave 1 runs | Wait — dependent tasks read moving files |
| Let a subagent resolve a merge conflict | You resolve it; you hold the contract |
| Report "done" without command output | Paste the actual verify output |
| Say "unit tests pass" and skip scenarios | Exercise the request; see change-workflow Phase 5 |
| Run `docker compose down -v` to reset a stack | It drops the data volumes; use a non-destructive reset |
| Deploy because the container is running | Wait for every health status and smoke-test through Nginx |
| Default to a deploy-capable environment profile | Establish it explicitly, or stop and ask |
| SSH to the server from a laptop | Stop and print the command for the user |
| Merge the PR because all gates are green | The human merges; green gates are necessary, not a licence |
| Fix a config file mid-deploy | A silent env edit is how environments diverge. Stop and report it |
