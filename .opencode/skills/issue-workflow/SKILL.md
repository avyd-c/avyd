---
name: issue-workflow
description: How avyd issues are selected, claimed, branched, verified, reviewed and closed. Use when picking up a GitHub issue, starting work on one, deciding whether an issue is ready to implement, or closing one after a merge.
---

# Issue workflow — avyd

How an issue becomes a merged commit, and — once merged — a running stack. Read this before acting
on any issue. The selection rules exist because an agent works worst on issues that were never
automatable; the claim rules exist because two sessions on one repository will happily implement
the same issue.

**The live tracker is GitHub** (`github.com/avyd-c/avyd`). Verified 2026-12-10:
`git remote -v` points at GitHub, `gh` is installed, `glab` is **not** installed. Older notes and
some `docs/` pages mention GitLab — that is history, not the tracker. Issues and PRs are both
`#N`, so say "issue #50" / "PR #1" in prose.

---

## 1. Label vocabulary

Check what actually exists rather than trusting this list:

```bash
gh label list
```

| family | values | drives |
| --- | --- | --- |
| `type:` | `bug`, `security`, `feature`, `infra`, `tech-debt`, `ux`, `docs` | branch prefix and commit prefix |
| `area:` | `backend`, `frontend`, `infra`, `both` | which agents, and whether `contract` is mandatory |
| `priority:` | `high`, `medium`, `low` | selection order |
| `size:` | `S`, `M`, `L` | automation ceiling and selection order |
| `status:` | `backlog`, `ready`, `in-progress`, `done` | triage state — readiness, selection, claim |

Plus the bare `in-progress` workflow label, kept alongside `status:in-progress` for continuity.

- `status:backlog` — triaged but **not eligible**. Never pick it up, whatever its priority.
- `status:ready` — a human decided it is automatable. §2 still applies.
- `status:in-progress` — claimed by a session.
- `status:done` — landed; closed when the merge is pushed.

`area:both` means the issue changes the **HTTP wire** — request body, response body, status code,
or error key — and therefore needs one `contract` task before either side is written. `area:infra`
means Compose, `nginx/`, Dockerfiles or `.opencode/`: no backend spec, and the "test" is the deploy
skill's health + smoke checks. It needs a stated rollback story before it can ship.

---

## 2. Ready vs not ready

An issue is **ready** when all three hold:

1. It carries `status:ready` and its `size:` is `S` or `M`.
2. If `area:both`, a `contract` step is budgeted (wave 1), so the two implementation waves still
   fit.
3. The body contains no unresolved design choice. "Pick the best approach" or two contradictory
   sentences are a human decision, not an implementation detail.

Not ready, each for a reason:

- **`status:backlog` or no `status:`** — priority is a preference, not a grant.
- **`size:L`** — not automatable in one pass; comment with the proposed split and work the first
  slice.
- **`area:both` without a contract step** — if the contract cannot be locked without a decision,
  the issue is not ready.
- **An unresolved product/security decision** — plan limits, role policy, TLS/cookie policy.

Skip a blocked issue rather than forcing it: record it with the reason, move to the next
candidate, and comment on the issue only if the blocker is durable. Never silently drop it and
never partially implement it.

### A red baseline outranks feature work

Before picking anything, check the baseline. If the package gates are already failing on a clean
tree, the eligible work is the one that repairs the baseline. Every later run depends on it.

```bash
cd backend && npx eslint "{src,apps,libs,test}/**/*.ts" && npm test && npm run build
cd frontend && npm run lint && npm run test && npm run build
cd admin && npm run lint && npm run test && npm run build
```

A snapshot of "currently red" is not a rule; determine it yourself.

---

## 3. Selection

```bash
gh issue list --state open --limit 200 \
  --json number,title,labels,createdAt,assignees \
  --jq 'sort_by(.createdAt)'
```

Filter locally (or with `--label`) to the issues carrying `status:ready`. Order:

1. `status:ready` first, nothing else.
2. `priority:high` → `medium` → `low`.
3. Within a priority, `size:S` before `size:M`.
4. Within a tier, oldest first (`createdAt` ascending).

Print the choice before acting: number, title, `area:`, `size:`, `status:`. A wrong pick then
costs one line to catch.

---

## 4. Claim

Claim before writing code so two sessions cannot collide.

```bash
gh issue edit <n> --add-label status:in-progress --add-label in-progress --add-assignee @me
gh issue comment <n> --body "Claimed by an opencode session. Branch: <type>/<n>-<slug>. Gate: backend eslint+test+build; frontend/admin lint+test+build; mobile analyze+test."
```

If the issue already has another assignee or already carries `status:in-progress` from another
session, it is claimed — pick a different one.

---

## 5. Branch, implement, commit, merge

Branch from an up-to-date `main` — the only branch today — and only from a clean tree:

```bash
git fetch origin
git status --porcelain            # must be empty — stop and ask otherwise
git checkout main
git pull --ff-only
git checkout -b feat/<n>-<short-slug>
```

Use `fix/` for `type:bug` and `type:security`; `feat/` for the rest. The request itself runs the
**`change-workflow` skill** and `.opencode/docs/PLAYBOOK.md`, with `contract` first on
`area:both`.

Commit style follows the repo's history:

```
feat(scope): imperative summary (#<n>)
fix(scope): imperative summary (#<n>)
```

One logical change per commit. Never bundle drive-by cleanup, never amend a pushed commit, never
commit a tree containing changes you did not create.

**End-of-work sequence** — this session does it, the human does not, and only after both gates
and the scenarios pass:

```bash
git add <the exact reviewed paths>
git commit -m "<feat|fix>(<scope>): <imperative summary> (#<n>)"
git push -u origin feat/<n>-<short-slug>
git checkout main && git pull --ff-only
git merge --no-ff feat/<n>-<short-slug>
git push origin main
gh issue close <n> --reason completed
gh issue edit <n> --add-label status:done --remove-label status:in-progress --remove-label in-progress
```

The merge into `main` **is** the integration; no PR is required in the current direct-merge
pipeline. If the repository enables "Require a pull request before merging", open a PR from the
pushed branch instead and let `CI success` gate it. The agent never merges a PR, never force-pushes
a shared branch, and never auto-merges. `opencode.json` keeps `git commit*` / `git push*` /
`git merge*` at `ask`.

---

## 6. Definition of done

Every box must be ticked, with output pasted, before the merge is pushed:

- [ ] **Gates green.** backend `npx eslint "{src,apps,libs,test}/**/*.ts"` (**no `--fix`**) +
  `npm test` + `npm run build`; frontend and admin `npm run lint && npm run test && npm run build`;
  mobile `flutter analyze && flutter test` (+ `flutter build apk --release` when in scope).
- [ ] **Scenarios exercised.** Happy path, empty/boundary, validation, auth/ownership, failure,
  UI states, regression — from `change-workflow` Phase 5. Not just "unit tests pass".
- [ ] **i18n parity.** Every new backend key exists in `fa` **and** `en`, flat snake_case.
- [ ] **No new dependency.** No `package.json`/lockfile edit unless the issue explicitly asks.
- [ ] **No wire drift.** Backend response and every client's `ApiResponse`/envelope agree on field
  names, casing, optionality, `meta` and error keys. On `area:both`, checked against the locked
  `CONTRACT` block, not from memory.
- [ ] **No force-push; merge into `main` only after both gates and the scenarios pass.**
- [ ] **Issue closed by the session**, only after the merge is pushed and both gates are green.
- [ ] **Rollback story for `area:infra`:** what redeploying the previous commit restores, and what
  it does not undo. Data volumes survive; Prisma migrations are forward-only, so a code rollback
  does not revert schema/data changes. Restore a backup for those.
- [ ] **CI and Deploy were watched, or the deploy was explicitly skipped with the reason.** A
  `main` push triggers `CI` and then `Deploy`; report the Actions result. A laptop has nothing to
  deploy to, and must not improvise one over SSH.

---

## 7. Closing

- **Full implementation:** merge into `main`, push, close the issue, move it to `status:done`.
  Done in the same session, right after the merge and the green CI/Deploy result.
- **Partial:** do not close and do not set `status:done`. Leave it `status:in-progress`, comment
  exactly what landed, and open a follow-up issue for the remainder with the same
  `type:`/`area:`/`priority:`/`size:` and `status:ready`.
- **Blocked:** comment the decision or split it needs, leave it open with its current `status:`.
- **Split:** each slice carries its own `status:`; only the slice that merged gets `status:done`.

Never close an issue that was only partly implemented. Split it.

---

## 8. Deploy after merge

The `main` push triggers `CI`, then `Deploy` (`.github/workflows/deploy.yml`) once `CI success`
is green. The environment profile only gates a *manual* fallback:

- `local-dev` → **stop** after the merge and watch the two Actions runs; report their result.
  Only on a host without CD, print the command for the user to run on the server. Never improvise
  an SSH deploy from a laptop.
- `server-staging` → the workflow runs `scripts/deploy.sh` on that host. Only when CD is not
  configured there, use the `deploy` agent and report health + smoke (including `/admin/`).
- `server-production` → **owned by the `Deploy` workflow**; never deploy it manually. A manual
  recovery needs explicit in-session confirmation.

Full rules: `.opencode/skills/deploy/SKILL.md`.
