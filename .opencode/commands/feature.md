---
description: Build one end-to-end feature or bug fix, using only the subagents the size gate actually justifies. Use for a medium task — one package, or a thin vertical slice.
agent: lead
---

Implement the following in avyd:

$ARGUMENTS

Run the **`change-workflow` skill** end to end, and use `.opencode/docs/PLAYBOOK.md` for the
delegation mechanics. Do not skip the scenario phase.

Start by printing the task table and the size-gate outcome (`inline` or `delegate`, and why).
Likely shapes:

- **Backend unit** (endpoint, service rule, schema, DTO, spec) → `backend` task, then `verify`.
  If the wire shape is new or ambiguous, run `contract` first and paste its block verbatim.
- **Frontend unit** (screen, form, slice, action, zod schema, pure helper) → `frontend` task,
  then `verify`.
- **Admin unit** (page, store, schema, shared component) → `admin` task, then `verify`.
- **Mobile unit** → do it inline following `mobile/AGENTS.md`, then `verify`.
- **Vertical slice across packages** → `contract` first, then `backend` / `frontend` / `admin`
  as parallel tasks in one wave with the same `CONTRACT` block, then integrate, then `verify`,
  then `review`.
- **"I don't know where this lives"** → one tightly scoped `recon` task, then decide as above.

Hard requirements for this run:

- Use the `OBJECTIVE / OWNER FILES / READ FIRST / CONTRACT / RULES / VERIFY / DONE WHEN /
  OUT OF SCOPE` brief format (PLAYBOOK §4).
- Backend is test-first: spec written and watched to fail before the implementation, colocated
  `*.spec.ts`, `setup()` + `as never`, negative assertions on every rejected call.
- Frontend and admin: vitest for **pure helpers only**; do not add a DOM/component test setup.
- Mobile: pure tests under `test/`; no `.env`, no widget tests.
- Every new i18n key lands in **both** `fa` and `en`.
- No new dependencies, no renames, no unrelated cleanup, no commits.
- Exercise the Phase 5 scenario matrix and report which rows passed and which could not run.

End with the closing report: files changed, real gate output, scenarios, what was left out, and
anything unverified and why.
