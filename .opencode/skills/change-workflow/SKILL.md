---
name: change-workflow
description: The mandatory workflow for every request in avyd — split the request into parts, make the smallest correct change, write or update tests, run the package gates, review the diff, exercise the real scenarios, fix what breaks, and report evidence. Use for any code, docs, infra or bug-fix request, however small.
---

# Change workflow — avyd

This is the default loop for **every** request. It exists to prevent three failures this repo has
already paid for: a broad change nobody reviewed, a "done" claim with no command output, and a
document that disagrees with the code.

If the request is a **question** ("how does X work?", "where is Y?"), answer it with evidence and
stop after Phase 0 — do not invent a change. Otherwise run Phases 1–7 in order.

---

## Phase 0 — Understand and split

Before editing anything, write down:

1. **The outcome** in one sentence, in the user's terms. If you cannot, ask.
2. **The packages touched**: `backend`, `frontend`, `admin`, `mobile`, `infra`, `docs`,
   `.opencode`. A request that names none of them is probably a question.
3. **The seam**: does the request body, response body, status code, error key, or a shared file
   change? If yes, it is a `contract` change — see Phase 1.
4. **The task table**:

```
# | outcome                         | owner              | files                  | verify
1 | add POST /order/cancel          | contract + backend | dto, service, i18n     | jest + eslint
2 | wire the cancel button          | frontend           | action, slice, page    | lint+test+build
3 | document the new route          | lead               | docs/05-api/endpoints  | route grep
```

Rules for the table:

- One owner per row; file-disjoint rows. Merge rows that need the same file.
- One concern per row. If `done when` needs "and" twice, split it.
- A row must not depend on an unfinished row; order the waves instead.
- Cap at two implementation waves. More means the request should have been split.
- `size:L` (more than ~8 files or ~150 lines) is split first, not attempted in one pass.

5. **The scenarios** you will exercise in Phase 5. Write them now; a scenario invented after the
   code is written tends to test the code, not the requirement.

Output of this phase is the task table plus one line: `inline` or `delegate`, and why.

---

## Phase 1 — Make the smallest correct change

**Do the least that satisfies the outcome.**

- Reuse the existing module/component/helper before adding a new one. Read the closest existing
  implementation first: `backend/src/order/`, `frontend/src/features/inventory/`,
  `admin/src/pages/UsersPage.tsx`, `mobile/lib/core/`.
- No drive-by refactors, renames, formatting sweeps, dependency additions, or "while I'm here"
  fixes. Note them in the report instead.
- No new abstraction for one call site.
- Match the surrounding style even when you would write it differently.
- Keep the diff reviewable: one concern per commit-sized change.

**If the wire changes**, run `contract` first (or do the same work inline for a tiny change):

- DTO fields and types, exact for `whitelist + forbidNonWhitelisted`.
- The response as a `ResponseFactory` result, not a hand-built envelope.
- i18n keys in **both** `fa` and `en`, flat snake_case.
- HTTP verb and path per the project convention.
- Guards, throttle, ownership and error keys.
- Paste the resulting `CONTRACT` block verbatim into every client brief.

**Hot-spots have one owner per change:** `backend/src/app.module.ts`,
`backend/src/i18n/{fa,en}/*.json`, `backend/src/common/**`, `backend/src/main.ts`,
`frontend/src/store/index.ts`, `frontend/src/app/dashboard/layout.tsx`,
`frontend/AGENTS.md`, `admin/AGENTS.md`, `admin/docs/TODO.md`, `admin/vite.config.ts`,
`nginx/nginx.conf`, lockfiles.

---

## Phase 2 — Tests before or with the change

Write the test that would fail without the change. The package determines the kind:

| package | test | where | rule |
| --- | --- | --- | --- |
| `backend` | Jest | colocated `src/**/*.spec.ts` | TDD by default: spec first, watch it fail. `setup()` + `as never`, negative assertions after rejected calls. |
| `frontend` | vitest | colocated `*.spec.ts`, pure helpers only | No DOM/jsdom/component tests. Test parsing, formatting, draft state, polling, body construction, error mapping. |
| `admin` | vitest | colocated `*.spec.ts`, pure helpers/stores only | Same; test store transitions and DTO→FormData mapping. |
| `mobile` | flutter_test | mirrored under `test/`, pure only | No widget/golden tests unless explicitly decided. |
| `infra` | shell + smoke | the deploy skill's checks | State the rollback story; a compose change without one is not done. |
| `docs` | path/grep check | — | Every path and command you cite must exist; run the command or `test -e` it. |

Rules that apply everywhere:

- A test that passes before the implementation does not test the change.
- Assert the **rule**, not the mechanics: "rejects the whole order when stock is infeasible", not
  "calls create once".
- Every rejected call gets a negative assertion (`expect(repo.create).not.toHaveBeenCalled()`).
- Do not weaken a test to get green, do not skip it, do not add `any` or `eslint-disable` to hide
  a failure.
- If a behavior is genuinely untestable in the current harness, say so in the report; do not
  pretend it is covered.

---

## Phase 3 — Run the gates

Run only the packages you touched. Pass the directory as `workdir`; do not chain across packages.

```bash
# backend — the eslint form must NOT mutate
cd backend && npx eslint "{src,apps,libs,test}/**/*.ts"
cd backend && npm test
cd backend && npm run build

# frontend
cd frontend && npm run lint && npm run test && npm run build

# admin
cd admin && npm run lint && npm run test && npm run build

# mobile
cd mobile && flutter analyze && flutter test && flutter build apk --release
```

- Paste the real output, not a summary. If a suite cannot run (no PostgreSQL/Redis, no `.env`, no
  `node_modules`, no Flutter SDK), report `BLOCKED` with the missing prerequisite — never call it
  a pass.
- `npm run lint` in `backend` has `--fix`; use it only when you intend to rewrite files.
- Run the narrowest failing spec first while iterating, then the whole suite once at the end.

---

## Phase 4 — Review the diff

Self-review first, in this order:

1. `git status` / `git diff --stat` — the file set matches the task table. A file nobody owned is
   a defect: inspect it, keep or revert deliberately.
2. Read the diff as a reviewer: correctness, ownership/auth, error paths, races, missing `await`,
   silent catches.
3. Diff the seam in both directions: field names, casing, optionality, enum spellings, `meta`,
   error keys.
4. Check i18n parity for every new key.
5. Check scope: nothing outside the objective, no new dependency, no rename.
6. Check the scenario list from Phase 0 is still the right list.

For anything larger than a trivial one-file fix, run the `review` subagent on the diff (read-only)
and route its `must-fix` findings once. A second failure in the same place means the task was
mis-scoped — fix it inline and stop delegating.

---

## Phase 5 — Exercise the scenarios (not just the unit test)

A unit test proves a function; this phase proves the request. Pick every row that applies and
actually run it. Record pass/fail and the evidence.

| scenario | what to do | expected |
| --- | --- | --- |
| happy path | the documented request with valid data | documented response/UI |
| empty | no records, empty list, first mount | empty state, not a crash or infinite spinner |
| boundary | first/last page, `limit` at the DTO max, qty 0/1, max-length string | bounded, no 500 |
| validation | an unknown DTO field, a bad type, a missing required field | 400 with a translated field message |
| auth | no cookie / expired cookie | 401, refresh attempted once, then logout |
| ownership | another tenant's id | 404, never 403 or another tenant's data |
| role | a non-admin on an admin route | 403 where the code intends it |
| duplicate / conflict | create the same unique value twice | 409/400 as specified, no partial write |
| throttle | exceed a throttled route | 429 with the translated message |
| failure path | missing resource, Redis/PostgreSQL error, downstream failure | correct status and no swallowed error |
| UI states | loading, error, empty, dark mode, RTL, narrow width | no layout break, Persian text |
| regression | nearest existing spec/suite and the neighbouring page/route | still passes |

How to exercise:

- **Backend:** the closest existing spec, or a real request through Nginx
  (`curl` against the published port) when the stack is up. A supertest/e2e case is stronger than
  a unit spec for the wire.
- **Frontend/admin:** run the dev server and use the browser tool; check the console and network
  panel. If no browser/server is available, say which UI scenario was not exercised.
- **Mobile:** `flutter test` for pure logic; no emulator in this checkout is assumed.
- **Infra:** the deploy skill's health + smoke checks, including `/admin/`.

A scenario that fails is a **real** failure until proven otherwise.

---

## Phase 6 — Fix and re-run

For every failure:

1. Find the root cause; do not patch the symptom.
2. Add or extend the test that would have caught it (this is the regression test).
3. Fix the smallest surface that explains the failure.
4. Re-run the narrow spec, then the package gate.
5. Re-run the scenario that failed.

Do not loop more than twice on the same failure without changing the diagnosis. If the cause is
outside the task (pre-existing, environment, a product decision), stop and report it with the
evidence.

---

## Phase 7 — Report

Close with, in this order:

1. **What changed** — file paths, grouped by package.
2. **What was verified** — exact commands and real result (`<n> tests, <n> passed`), plus the
   scenario table with pass/fail.
3. **What was deliberately left out** — and why (scope, `size:L`, product decision).
4. **What could not be verified** — and the missing prerequisite (no PostgreSQL/Redis, no browser, no
   Flutter SDK, no TLS).
5. **Drift found** — docs that now disagree with the code, without silently rewriting unrelated
   pages.
6. **Next action** — the one thing the human should do, or `none`.

Never claim completion without the gate output. Never commit, push or merge unless the request
or the issue pipeline explicitly owns that step.

---

## Stop conditions

Stop and ask when:

- the outcome or acceptance criteria are ambiguous;
- the change needs a product/security decision (plan limits, roles, TLS/cookie policy);
- a schema change would alter existing data and there is no backup or tested restore path;
- the work is `size:L` and has not been split;
- the environment profile is conflicting or unreadable before a deploy-shaped action;
- production is the target — that is always an explicit in-session human decision.

---

## Anti-patterns

| Do not | Instead |
| --- | --- |
| Start editing before writing the task table | Phase 0 first; it takes one minute |
| "While I'm here" cleanup | Note it in the report |
| Add a dependency for one helper | Write the helper |
| Add a DOM test framework to frontend/admin | Test the pure helper |
| Skip the scenario phase because unit tests pass | The unit test does not prove the request |
| Fix the test to match the bug | Fix the bug, add the regression test |
| Report "done" from memory | Paste the command output |
| Delegate a judgment call | The lead decides; subagents implement |
| Run two writers on one file | One owner per file per wave |
| Deploy because the container is running | Wait for every health status and smoke-test through Nginx |
