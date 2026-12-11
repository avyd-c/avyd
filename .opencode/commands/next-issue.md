---
description: Take the next ready GitHub issue end to end - branch off main, implement, gate, review, commit, merge into main, close the issue, then watch the CI/Deploy workflows.
agent: lead
---

Take the next **ready GitHub issue** for **avyd / آوید** and carry it from selection to a merged
commit on `main` with the issue closed — no PR in the current pipeline. The push triggers `CI`
and then `Deploy`; a laptop watches them and must not improvise an SSH deploy.

$ARGUMENTS, if given, acts as a filter or a hint for step 1 (an issue number like `#142`, a keyword, or a
label like `area:backend`). With no arguments, pick the next ready issue per the selection rule in
`.opencode/skills/issue-workflow/SKILL.md` §3 (`status:ready` first, then `priority:high` → `medium` →
`low`, then `size:S` → `size:M`, oldest first within a tier).

Work through `.opencode/docs/PLAYBOOK.md` for everything about decomposition, briefs, waves, gates and
cost. Work through `.opencode/skills/deploy/SKILL.md` for the topology, the profile detection, the deploy
procedure, the smoke test, the triage table and rollback. Work through `.opencode/skills/issue-workflow/SKILL.md`
for readiness, selection, claim and close rules. Work through `admin/AGENTS.md` for admin rules.
Steps below are sequenced; each one has a hard stop.

---

## Step 0 — Establish the environment and load the rules

1. Load the `deploy` skill. Read `.opencode/docs/PLAYBOOK.md`, `.opencode/skills/issue-workflow/SKILL.md`,
   `admin/AGENTS.md`.
2. Detect the environment profile with the read-only snippet from the deploy skill — `DEPLOY_PROFILE`, then
   `docker ps --filter label=com.docker.compose.project=avyd`, then the checkout path.
3. **Print the profile**, in one line, together with the evidence that produced it.
4. **Hard stop:** if the profile cannot be established with confidence, stop and ask. Do not proceed on an
   assumed profile, and never assume a deployment-capable one.

## Step 1 — Select the next ready issue

1. List open issues and apply the selection rule (skill §3). Respect the `$ARGUMENTS` filter if given.
2. State the choice before acting on it — issue number, title, `area:`, `size:`, `status:` — so a wrong
   pick costs one line of output to catch. If nothing is ready, say so and stop.
3. **Claim it before writing any code** (skill §4), so two sessions cannot implement the same issue:

   ```bash
   gh issue edit <n> --add-label status:in-progress --add-label in-progress --add-assignee @me
   gh issue comment <n> --body "Claimed by an opencode session. Branch: feat/<n>-<short-slug>. Base: main. Gate: backend npx eslint + npm test + npm run build; frontend/admin npm run lint + npm run test + npm run build; mobile flutter analyze + flutter test."
   ```

   If the issue already has another assignee or already carries `status:in-progress` from another
   session, it is claimed — pick a different one.

## Step 2 — Branch

1. Confirm the working tree is clean **before** branching:

   ```bash
   git status --porcelain
   ```

   **Hard stop** if it is not empty.

2. Create a branch from the issue, off an up-to-date `main`. Derive the slug from the issue title
   (short, kebab-case). Use `fix/` for `type:bug` / `type:security`, otherwise `feat/`:

   ```bash
   git fetch origin
   git checkout main && git pull --ff-only
   git checkout -b <type>/<n>-<short-slug>
   ```

## Step 3 — Read the issue and size-gate it

1. Read the full issue body plus every file it references. At most **one** tightly scoped `recon` task if truly unclear.
2. Apply the PLAYBOOK §2 size gate. **State the gate outcome in one line** — inline or delegate.
3. Produce the task table before writing anything: `owner` / `OWNER FILES` / `VERIFY`. For admin work, prefer staying in `admin/` per rules.
4. If the item is too large to do in reasonable scope, split it into subtasks and only implement the first logical piece, or stop and note split — do not ship multiple unreviewed waves.

## Step 4 — Contract if needed

1. If the issue requires backend changes (new endpoints/DTOs), follow `contract` protocol per PLAYBOOK §6: run **one** `contract` task first, paste `CONTRACT` block verbatim into backend/frontend briefs.
2. If it's admin-only UI/logic using existing APIs, skip `contract` and put shape directly in brief. Follow `admin/AGENTS.md` strictly.

## Step 5 — Implement

1. Each wave goes out as **parallel `subagent` calls in a single message**. Wait for the whole wave before starting the next.
2. Every brief uses the PLAYBOOK §4 format: `OBJECTIVE / OWNER FILES / READ FIRST / CONTRACT / RULES / VERIFY / DONE WHEN / OUT OF SCOPE`. Point at paths.
3. Follow `admin/AGENTS.md`: Persian RTL, design tokens from `frontend/AGENTS.md`, dark mode, use only `src/libs/api.ts`, no new axios instances, exact DTOs, route convention, Zustand only, RHF+zod, lucide-react, copy `UsersPage.tsx` pattern.
4. Backend work (if any) is test-first per conventions.
5. **Never add a dependency** without strong justification; **never edit** `../frontend/` or `../backend/` except via contract when required. **Never edit** `frontend/AGENTS.md`. No renames/unrelated cleanup.

## Step 6 — Gate 1 `verify`, then Gate 2 `review`

Sequential, never parallel.

1. **Gate 1** — one `verify` subagent for the whole change. Run the gates for every touched package: backend `npx eslint "{src,apps,libs,test}/**/*.ts"` (no `--fix`) + `npm test` + `npm run build`; frontend `npm run lint && npm run test && npm run build`; admin `npm run lint && npm run test && npm run build`; mobile `flutter analyze && flutter test`. Route every `real` failure back to its owner — **one** round-trip.
2. **Gate 2** — one `review` subagent over `git diff` against `admin/AGENTS.md`, root `AGENTS.md`, and relevant CONVENTIONS. Route each `must-fix` once. One round.
3. **Gate 3 — scenarios** — exercise the affected flow per `.opencode/skills/change-workflow/SKILL.md` Phase 5 (happy path, empty/boundary, validation, auth/ownership, failure, UI states). Record what passed and what could not run.
4. Paste the **real** command output into your own report. Never claim a gate passed without it.

## Step 7 — Integrate (you, in this context, never delegated)

```bash
git status
git diff --stat
```

1. Confirm the actual file set matches the planned `OWNER FILES`. A file nobody owned is a defect — inspect it and decide keep or revert.
2. For admin: verify routes/components follow `UsersPage.tsx` pattern, use only `src/libs/api.ts`, dark mode present, RTL preserved.
3. Diff wire seam against locked contract if any. Resolve conflicts yourself in favour of contract.
4. Check i18n parity if backend touched (`fa` and `en`).

## Step 8 — Commit, merge into `main`, close the issue

This command ships **without a PR** in the current direct-merge pipeline: the agent commits, merges
into `main`, and closes the issue by hand. The `main` push triggers `CI`, then `Deploy`. If the
repository later enables "Require a pull request before merging", open a PR instead and let
`CI success` gate it. Never force-push `main`, never auto-merge anything else.

```bash
git add <the exact paths from step 7>
git commit -m "<feat|fix>(<scope>): <imperative summary> (#<n>)"

git checkout main && git pull --ff-only
git merge --no-ff <type>/<n>-<short-slug> -m "Merge <type>/<n>-<short-slug> into main (#<n>)"
git push origin main

gh issue comment <n> --body "Landed on main as <short-sha>. Gates: <paste the real gate output>. Branch <type>/<n>-<short-slug> merged and deleted."
gh issue edit <n> --add-label status:done --remove-label status:in-progress --remove-label in-progress
gh issue close <n> --reason completed
git branch -d <type>/<n>-<short-slug>
```

Commit style follows `git log --oneline -10`: conventional prefix, optional scope in brackets,
imperative summary, the issue number at the end. One logical change per commit; never bundle a
drive-by cleanup, never amend a pushed commit, never commit a tree containing changes you did not
create.

## Step 9 — Deploy, branching on the profile from step 0

The merged work is on `main`; the `Deploy` workflow deploys it after `CI success`.

- **`local-dev` → STOP.** Do not deploy. The pipeline owns the deploy once the merge is pushed;
  watch `CI` then `Deploy` and report their result. Only on a host without CD, print the exact
  commands for the user to run **on the server**:

  ```bash
  git fetch origin && git checkout main && git pull --ff-only && docker compose -f docker-compose.yml up -d --build
  ```

  Follow with `docker compose -f docker-compose.yml ps` and smoke test against the Docker-resolved
  Nginx port (never `${NGINX_PORT:-8080}`).

- **`server-staging` → deploy.** Delegate to the `deploy` agent against `docker-compose.yml` on staging only, from `main`. On PASS add the health output as a comment on the closed issue. On FAIL follow deploy skill rollback rules narrowly (`git revert` the merge on `main`, push, comment the failure on the issue and reopen it with `status:in-progress` removed → `status:ready`).
- **`server-production` → STOP.** The `Deploy` workflow owns production. Never deploy it from this command; report the Actions run instead.

## Step 10 — Report

Close in this order, briefly:

1. **Issue** — number, title, `area:` / `size:` / `status:` (now `status:done`, closed).
2. **What changed** — file paths.
3. **What was verified** — the actual command output (backend `npx eslint "{src,apps,libs,test}/**/*.ts"` +
   `npm test` + `npm run build`; frontend/admin `npm run lint` + `npm run test` + `npm run build`;
   mobile `flutter analyze` + `flutter test`), plus the scenario table, not a claim.
4. **What was left out** — deliberately, and why.
5. **What could not be verified, and why** — no PostgreSQL/Redis, no browser, etc.
6. **Merge state** — merge commit SHA on `main`, CI/Deploy status, issue closed, feature branch deleted.

---

## Non-negotiables

- Never `docker compose down -v` or `down --volumes`: it drops `postgres-data`, `redis-data` and
  `uploads-data`. No `docker system prune`, `docker volume prune`, `docker volume rm`.
- Never run the production and dev stacks at once — both bind port 8080 by default (`NGINX_PORT` / `DEV_NGINX_PORT`). Stop one first.
- Never force-push `main`, never enable auto-merge, and merge only after both gates and the
  scenarios pass. `CI success` must be green before the push is considered done.
- Never deploy production from this command, ever. The `Deploy` workflow owns it.
- Never deploy with an unconfirmed environment profile, and never skip the profile check because it looks
  obvious.
- Never claim a gate passed without pasting the real command output.
- Never build the frontend image without re-checking `NEXT_PUBLIC_API_URL` — it is baked at build time, so
  a wrong value is invisible until a request fails.
- Never `git commit` a dirty tree you did not create, and never commit another session's uncommitted files.
- Never claim completion of an issue unless implemented and gates pass or explicitly noted as left out with reason.
- Never edit `AGENTS.md`, `frontend/AGENTS.md`, `nginx/nginx.conf`, a compose file, a Dockerfile or any
  `.env` to make a gate or a deploy pass. That is a separate, reviewed change.