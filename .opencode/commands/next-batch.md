---
description: Take up to 3 ready GitHub issues end to end in one run - same select/claim/branch/gate/merge/close pipeline as next-issue per issue, then a single staging deploy at the end if this session is on the server.
agent: lead
---

Take up to **N ready GitHub issues** for **avyd / آوید** through the full
`next-issue` pipeline one by one — branch off `main`, implement, gate, review, merge into
`main`, close — and then let **one** CI/Deploy run cover the batch instead of one per issue.

`$ARGUMENTS`, if given, is an optional count followed by an optional filter. The first numeric
token `1`-`3` is the batch size (default `3`); anything above `3` is clamped to `3` with a note.
The remainder acts as a filter for step 2a (an issue number like `#142`, a keyword, or a label
like `area:backend`). Examples: `/next-batch`, `/next-batch 2`, `/next-batch 3 area:backend`.

**Hard cap: `BATCH_MAX=3` selections per run.** A larger backlog is worked through by running
this command again, not by widening the batch — each issue costs up to ~8 subagent invocations
(PLAYBOOK §10), so 3 issues bound a run to ~24.

Work through `.opencode/docs/PLAYBOOK.md` for decomposition, briefs, waves, gates and cost.
Work through `.opencode/skills/deploy/SKILL.md` for topology, profile detection, deploy, smoke
test, triage and rollback. Work through `.opencode/skills/issue-workflow/SKILL.md` for readiness,
selection, claim and close rules. Work through `admin/AGENTS.md` for admin rules.

---

## Step 0 — Establish the environment and load the rules

Identical to `next-issue` Step 0:

1. Load the `deploy` skill. Read `.opencode/docs/PLAYBOOK.md`,
   `.opencode/skills/issue-workflow/SKILL.md`, `admin/AGENTS.md`.
2. Detect the environment profile with the read-only snippet from the deploy skill —
   `DEPLOY_PROFILE`, then `docker ps --filter label=com.docker.compose.project=avyd`,
   then the checkout path.
3. **Print the profile**, in one line, together with the evidence that produced it.
4. **Hard stop:** if the profile cannot be established with confidence, stop and ask. Do not
   proceed on an assumed profile, and never assume a deployment-capable one.

## Step 1 — Parse the batch size and filter

1. `N = 3` by default. If `$ARGUMENTS` starts with a number: `1`-`3` → use it; above `3` →
   clamp to `3` and say so; `0` or non-numeric first token → ignore it as part of the filter.
2. The rest of `$ARGUMENTS` (if any) is the selection filter for step 2a.
3. Print one line: `BATCH N=<n> FILTER=<filter|none> PROFILE=<profile>`.

## Step 2 — The loop (at most N selections)

Repeat 2a–2h while `selections < N`. Each iteration is one `next-issue` Step 1–8 run against a
single issue. **Every selection — landed, skipped, or stopped — consumes one of the N slots**,
so the batch always terminates.

### 2a. Select the next ready issue

1. List open issues and apply the selection rule (skill §3): `status:ready` first, then
   `priority:high` → `medium` → `low`, then `size:S` → `size:M`, oldest first within a tier.
   Respect the Step 1 filter if given.
2. State the choice before acting on it — `BATCH <k>/<N> — issue <n>, <title>, area:, size:,
   status:` — so a wrong pick costs one line of output to catch.
3. If nothing ready matches, end the loop early and go to Step 3 with what landed (possibly
   nothing).

### 2b. Claim it before writing any code

Same snippet as `next-issue` (skill §4), so two sessions cannot implement the same issue:

```bash
gh issue edit <n> --add-label status:in-progress --add-label in-progress --add-assignee @me
gh issue comment <n> --body "Claimed by an opencode batch session (batch of <N>). Branch: feat/<n>-<short-slug>. Base: main. Gate: backend npx eslint + npm test + npm run build; frontend/admin npm run lint + npm run test + npm run build; mobile flutter analyze + flutter test."
```

If the issue already has another assignee or already carries `status:in-progress` from another
session, it is claimed — unclaim nothing, pick the next candidate within the same slot.

### 2c. Branch

1. Confirm the working tree is clean **before** branching (it must be: the previous iteration
   merged and deleted its branch):

   ```bash
   git status --porcelain
   ```

   **Hard stop for the whole batch** if it is not empty — report and go to Step 3.
2. Create a branch from the issue, off an up-to-date `main` (`fix/` for `type:bug` /
   `type:security`, otherwise `feat/`):

   ```bash
   git fetch origin
   git checkout main && git pull --ff-only
   git checkout -b <type>/<n>-<short-slug>
   ```

### 2d. Read the issue and size-gate it

1. Read the full issue body plus every file it references. At most **one** tightly scoped
   `recon` task if truly unclear.
2. Apply the PLAYBOOK §2 size gate. **State the gate outcome in one line.**
3. Produce the task table before writing anything: `owner` / `OWNER FILES` / `VERIFY`.
4. If the issue turns out to be `size:L`, to carry an unresolved design choice, or to need a
   split (skill §2): **do not implement it.** Comment on the issue with the proposed split or
   the decision it needs, move it back out of the claimed state
   (`--remove-label status:in-progress --remove-label in-progress`, re-add `status:ready` for a
   transient skip or `status:backlog` for a structural one with the reason stated), and consume
   the slot — move to the next iteration.

### 2e. Contract if needed

If the issue is `area:both` (wire change): run **one** `contract` task first, paste the
`CONTRACT` block verbatim into backend/frontend briefs (PLAYBOOK §6). Otherwise skip and put
the shape directly in the brief.

### 2f. Implement

Waves of parallel `subagent` calls per PLAYBOOK §4–§5 with the
`OBJECTIVE / OWNER FILES / READ FIRST / CONTRACT / RULES / VERIFY / DONE WHEN / OUT OF SCOPE`
brief format. Cap at two implementation waves per issue. Backend work is test-first. Never add
a dependency, never touch `../frontend/` or `../backend/` except via contract, never edit
`frontend/AGENTS.md`.

### 2g. Gate 1 `verify`, then Gate 2 `review`

Sequential, never parallel — one `verify` subagent for the whole issue change, then one `review`
subagent over `git diff`. Route every `real` / `must-fix` finding back to its owner — **one**
round-trip each. A second failure in the same place means the issue was mis-scoped: stop the
batch (comment on the issue exactly what landed and what failed, leave it `status:in-progress`
with the branch kept), and go to Step 3 with whatever already landed.

### 2h. Integrate, commit, merge into `main`, close the issue

Same as `next-issue` Steps 7–8, done by you in this context, never delegated:

```bash
git status
git diff --stat
git add <the exact paths from integration>
git commit -m "<feat|fix>(<scope>): <imperative summary> (#<n>)"

git checkout main && git pull --ff-only
git merge --no-ff <type>/<n>-<short-slug> -m "Merge <type>/<n>-<short-slug> into main (#<n>)"
git push origin main

gh issue comment <n> --body "Landed on main as <short-sha> (batch of <N>). Gates: <paste the real gate output>. Branch <type>/<n>-<short-slug> merged and deleted."
gh issue edit <n> --add-label status:done --remove-label status:in-progress --remove-label in-progress
gh issue close <n>
git branch -d <type>/<n>-<short-slug>
```

Record `<n>` + merge SHA in the batch ledger. **Do not deploy here** — that happens once in
Step 3.

## Step 3 — Deploy once, branching on the profile from step 0

The merged work is on `main`; the `Deploy` workflow deploys it after `CI success`. Exactly one of:

- **Nothing landed → SKIP.** Say so with the per-slot reasons. No deploy, no smoke test.
- **`local-dev` → STOP.** Do not deploy. The pipeline owns the deploy; watch `CI` then `Deploy`
  and report their result. Only on a host without CD, print the exact commands for the user to
  run **on the server**:

  ```bash
  git fetch origin && git checkout main && git pull --ff-only && docker compose -f docker-compose.yml up -d --build
  ```

  Follow with `docker compose -f docker-compose.yml ps` and smoke test against the
  Docker-resolved Nginx port (deploy skill §5 — never `${NGINX_PORT:-8080}`).

- **`server-staging` → deploy once.** Delegate to the `deploy` agent against
  `docker-compose.yml` on staging, from `main`. On PASS add the health output as a comment
  on **each** closed issue. On FAIL follow the deploy skill triage, but **do not auto-revert
  the batch**: reverting N merges unseen is riskier than one — report the triage row, the
  failing logs, and the exact `./scripts/rollback.sh prod <good-sha>` command, and leave the
  revert decision to the human. Issues stay closed; the code is on `main`.
- **`server-production` → STOP.** The `Deploy` workflow owns production. Never deploy it from
  this command; report the Actions run instead.

## Step 4 — Report

Close with the batch ledger first, then per-issue detail:

1. **Ledger** — one row per slot: `issue | area: / size: | LANDED <merge-sha> | SKIPPED <reason>
   | STOPPED <reason>`, plus final `status:` of each issue.
2. **What changed** — file paths per landed issue.
3. **What was verified** — the actual command output per landed issue (backend
   `npx eslint "{src,apps,libs,test}/**/*.ts"` + `npm test` + `npm run build`; frontend
   `npm run lint` + `npm run build`), not a claim.
4. **Deploy** — the single Step 3 outcome: PASS output, SKIP reason, or FAIL triage.
5. **What was left out** — deliberately, and why.
6. **What could not be verified, and why** — no PostgreSQL/Redis, no browser, etc.

---

## Non-negotiables

- Never more than **3 selections** in one run. A 4th ready issue waits for the next run.
- Never deploy per issue inside a batch — one deploy at the end, or none. Three rebuilds for
  three merges is the cost this command exists to remove.
- Never auto-revert a batch on deploy FAIL. Report triage + the rollback command; the human
  decides.
- Never `docker compose down -v` or `down --volumes`: it drops `postgres-data`, `redis-data` and
  `uploads-data`. No `docker system prune`, `docker volume prune`, `docker volume rm`.
- Never run the production and dev stacks at once — both bind the same published port. Stop
  one first.
- Never force-push `main`, never enable auto-merge, and merge only after both gates and the
  scenarios pass; `CI success` must be green before the push is considered done.
- Never deploy production from this command, ever. The `Deploy` workflow owns it.
- Never deploy with an unconfirmed environment profile.
- Never claim a gate passed without pasting the real command output.
- Never build the frontend image without re-checking `NEXT_PUBLIC_API_URL` — it is baked at
  build time, so a wrong value is invisible until a request fails.
- Never `git commit` a dirty tree you did not create, and never commit another session's
  uncommitted files.
- Never close an issue that was only partly implemented — split it (Step 2d).
- Never edit `AGENTS.md`, `frontend/AGENTS.md`, `nginx/nginx.conf`, a compose file, a
  Dockerfile or any `.env` to make a gate or a deploy pass. That is a separate, reviewed change.
