---
description: Full multi-agent pipeline for a large cross-package change — decompose, contract, build in parallel waves, integrate, verify, review, exercise scenarios. Use for anything that spans packages or touches more than ~5 files.
agent: lead
---

Run the full pipeline for the following request:

$ARGUMENTS

Follow the **`change-workflow` skill** and `.opencode/docs/PLAYBOOK.md` in order. Do not skip
sections.

1. **Size gate** (PLAYBOOK §2). If this is genuinely small — one package, ≤ 4 files, no new
   concept, no wire change — say so and do it inline. Do not manufacture a delegation to look
   busy.
2. **Decompose** into file-disjoint tasks (PLAYBOOK §3), each with one owner, one concern, a
   bound, a verification command, and no dependency on unfinished work. Print the task table with
   `OWNER FILES` before dispatching. Assign exactly one owner to each i18n namespace,
   `app.module.ts`, `store/index.ts`, `dashboard/layout.tsx`, `admin/vite.config.ts`,
   `admin/docs/TODO.md`, `frontend/AGENTS.md` and `nginx/nginx.conf`.
3. **Contract** (PLAYBOOK §6) if the HTTP wire changes at all: one `contract` task first, then
   paste its `CONTRACT` block verbatim into every implementation brief.
4. **Dispatch** every task in a wave as parallel `subagent` calls in a single message, using the
   `OBJECTIVE / OWNER FILES / READ FIRST / CONTRACT / RULES / VERIFY / DONE WHEN / OUT OF SCOPE`
   brief format. Point at paths; never paste whole source files into a brief.
5. **Integrate yourself** (PLAYBOOK §7): reconcile the real file set against the plan, re-read
   every hot-spot, diff the wire seam in every direction, confirm each new i18n key exists in
   `fa` and `en`, and resolve conflicts in favour of the locked contract. Never delegate this.
6. **Gate 1 — `verify`** (PLAYBOOK §8): one invocation for the whole change, told which packages
   are touched. Route `real` failures back to their owner, one round-trip. A second failure in the
   same place means the task was mis-scoped: fix it inline and stop delegating.
7. **Gate 2 — `review`** (PLAYBOOK §8): read-only review of the final diff. Route `must-fix`
   findings once.
8. **Gate 3 — scenarios** (change-workflow Phase 5): the lead exercises the request itself and
   records what passed, what failed, and what could not run.

Finish with the closing report: files changed, the actual verify output, the scenario table, what
was left out, and anything unverified with the reason. Do not commit.
