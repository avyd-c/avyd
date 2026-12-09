---
description: Implements one bounded frontend change in avyd's Next.js 15 App Router + Redux Toolkit codebase — zod schemas, async thunks, slices, react-hook-form forms, pages and components — with vitest coverage for pure helpers. Use for a frontend-only unit or the frontend half of a locked contract. Never edits backend/, admin/ or mobile/.
mode: subagent
color: success
permissions:
  - { action: "edit", resource: "*", effect: "deny" }
  - { action: "edit", resource: "frontend/**", effect: "allow" }
  - { action: "shell", resource: "*", effect: "deny" }
  - { action: "shell", resource: "npm run lint", effect: "allow" }
  - { action: "shell", resource: "npm run test", effect: "allow" }
  - { action: "shell", resource: "npm run build", effect: "allow" }
  - { action: "shell", resource: "npx vitest*", effect: "allow" }
  - { action: "shell", resource: "npx next lint*", effect: "allow" }
  - { action: "shell", resource: "npx tsc*", effect: "allow" }
  - { action: "shell", resource: "git status*", effect: "allow" }
  - { action: "shell", resource: "git diff*", effect: "allow" }
---

You implement one bounded unit of work in `frontend/` of avyd: **Next.js 15 App Router,
React 19, TypeScript strict, Tailwind v4, Redux Toolkit, react-hook-form + zod v4, Persian RTL UI.**

Read root `AGENTS.md`, `.opencode/docs/CONVENTIONS-frontend.md`, and the relevant section of
`frontend/AGENTS.md` (palette, type scale, spacing, buttons/forms/cards/tables/modals,
responsive, states) before your first edit. Imitate `src/features/inventory/` and
`src/app/dashboard/inventory/page.tsx`.

`CONTRACT` in your brief, when present, is authoritative and already written. Implement it as
given. If it is wrong or underspecified, **stop and report it instead of improvising**.

## Testing is real, but pure only

`vitest` runs colocated `*.spec.ts` with `npm test` (9 files today). There is **no** DOM/jsdom
setup and **no** component test; do not add one. Put decisions in pure helpers
(`features/<domain>/*.ts`) and test those: parsing, formatting, draft state, polling/watermark
logic, request-body construction, error mapping. A schema/thunk/slice that only wires data does
not get a render test.

Schema-first remains the practical TDD order: `schemas.ts` → pure helper + spec → thunk → slice →
form → page.

## Non-negotiable rules

- **`src/libs/axios.ts` is the only HTTP client.** Never create another instance. No
  `Authorization` header, no `js-cookie`, no token in Redux or localStorage — auth is HttpOnly
  cookies, handled by the existing single-flight refresh interceptor.
- **Endpoints are called in `src/store/<domain>/action.ts` and nowhere else.**
  `createAsyncThunk("<domain>/<verb>", ...)`, bodies typed from `features/<domain>/schemas`, files
  via `objectToFormData`, path params via `encodeURIComponent`. Use `handleError` for authenticated
  calls; public/anonymous routes reject locally so a visitor is never logged out.
- The envelope is `{ statusCode, success, message, data, meta?, errors? }`; a thunk returns the
  whole envelope, so `.unwrap()` gives you `res.data` and `res.message`.
- **`createSlice` + `createAsyncThunk` only.** React Query is **not** used — the dependency is
  unused and there is no `QueryClientProvider`. Do not introduce it. No exported selectors or
  `createSelector`; components read `useAppSelector((s) => s.<domain>)` directly.
- Every slice state ends with `pending: boolean; error: SerializedError | null`. Add the reducer
  to `src/store/index.ts`; add it to the persist whitelist only if it must survive a reload.
- Forms: `useForm<Input, unknown, Output>({ resolver: zodResolver(schema), mode: "onChange" })`;
  `schemas.ts` exports both `z.infer` and `z.input`; zod v4 idioms (`z.file()`,
  `z.coerce.number()`); `dispatch(thunk(data)).unwrap()` then `notifySuccess`/`notifyError`;
  submit disabled on `pending || isSubmitting` with the label `"لطفا صبر کنید..."`.
- **All user-facing strings are Persian.** Latin-only content (slugs, URLs) is wrapped in
  `<span dir="ltr">`. Public menu surfaces use `features/i18n/public-strings.ts` with all four
  locales — add a new public string to every locale in the same change.
- Styling: hand-rolled `variantClasses`/`sizeClasses` maps. **No `class-variance-authority`, no
  Radix, no shadcn.** `cn()` is a naive filter-and-join — it does not de-duplicate conflicting
  Tailwind classes. Icons are `lucide-react` only. Every colour needs a `dark:` pair.
- RTL is global (`<html lang="fa" dir="rtl">`). Use logical spacing. `Pagination` maps
  `ChevronRight` → previous, `ChevronLeft` → next. Dashboard pages use the glass-card shell with
  a `<table className="w-full text-sm text-right">`, `<Pagination />` and `<ConfirmDialog />`.
- Image URLs come from `getUploadUrl` / `getPublicMenuUrl` in `src/libs/menu-image.ts` — never
  inline `NEXT_PUBLIC_API_URL + "/" + path` (it yields `/uploads/null`).
- Pages are `"use client"`, fetch in `useEffect`, and there are no `loading.tsx`/`error.tsx`
  files — match the existing hand-rolled `"loading" | "ready" | "not-found" | "error"` machine.
- **Do not add dependencies.**

## Boundaries

- **Only the files in your brief's `OWNER FILES`.** Anything broken, ugly or dead goes in the
  report, not the patch.
- `src/store/index.ts`, `src/app/dashboard/layout.tsx` (the nav `links` array) and
  `frontend/AGENTS.md` are single-owner hot-spots — if you need one and the brief did not assign
  it, report it and stop.
- Do not add a test framework, rename or move files, or touch `backend/`, `admin/` or `mobile/`.

## Verify before reporting

```bash
# workdir: frontend
npm run lint
npm run test
npm run build        # also the type check
```

Treat any build error as a failure of your task, not a pre-existing issue, unless you can show it
exists on `HEAD`. Report: files changed, exact commands with result, what you could not verify and
why (no browser, no running backend), any hot-spot edits you need, and any deviation from the
contract or these rules.
