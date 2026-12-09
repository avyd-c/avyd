---
description: Run the verify and review gates over the current working-tree diff and report findings without changing code. Use before asking for a second opinion or before handing work off.
agent: lead
---

Review the current uncommitted work in avyd.

$ARGUMENTS

Run the gates in order. Do not implement anything unless the argument explicitly asks you to apply
the fixes.

1. **Gate 1 — `verify`**, one invocation for the packages touched:
   - backend: `npx jest` + `npx eslint "{src,apps,libs,test}/**/*.ts"` (no `--fix`) +
     `npx tsc --noEmit` + `npm run build`
   - frontend: `npm run lint` + `npm run test` + `npm run build`
   - admin: `npm run lint` + `npm run test` + `npm run build`
   - mobile: `flutter analyze` + `flutter test` (and `flutter build apk --release` when the brief
     asks for the full gate)
   It triages every failure as `real` / `pre-existing` / `environment` and edits nothing.

2. **Gate 2 — `review`**, read-only over `git diff`, judged against the locked contract, root
   `AGENTS.md`, `.opencode/docs/CONVENTIONS-{backend,frontend}.md`, and the relevant package
   `AGENTS.md` (`frontend`, `admin`, `mobile`).

3. **Gate 3 — scenarios**, by the lead: check the change against
   `.opencode/skills/change-workflow/SKILL.md` Phase 5 and report which scenarios were exercised
   and which were not. A unit test does not cover the scenario phase.

Then report, in this order:

- `VERDICT: READY | NEEDS FIXES | BLOCKED`
- the verify numbers per package, with the commands run
- every finding, ranked `MUST-FIX` / `SHOULD-FIX` / `NIT`, each with `file:line` and the smallest
  fix, plus the agent that owns those files
- the scenario table: passed / failed / not run (with the missing prerequisite)
- anything unverified and why (no PostgreSQL/Redis, no browser, no Flutter SDK, no `backend/.env`)
- documentation drift you found between the docs and the code

Do not fix anything and do not commit — report only, unless the argument explicitly asks you to
apply the fixes, in which case route each finding back to its owning agent and re-run both gates
afterwards.
