# Frontend conventions — `frontend/` (Next.js 16 App Router + Redux Toolkit)

Delta layer. Root `AGENTS.md` holds the cross-cutting project facts; this file holds the
source-verified rules it omits or states imprecisely. Source wins on conflict.

For anything visual, `frontend/AGENTS.md` is authoritative and detailed (palette, type scale, spacing,
button/card/table/modal specs, responsive rules, states). Read the relevant section before writing UI.
Do not edit it except through the lead. `admin/` inherits the same visual rules but has its own
`admin/AGENTS.md` and `admin/docs/TODO.md`.

Reference implementation: **`src/features/inventory/`** (slice + action + schema + form) and
`src/app/dashboard/inventory/page.tsx` (list page shell).

> **Testing.** `vitest` (node environment, pure helpers only, colocated `*.spec.ts`) landed with the
> response-contract migration — see [`docs/05-api/response-contract.md`](../../docs/05-api/response-contract.md)
> §7–8. `npm test` runs it. No component is tested and no DOM/jsdom is installed: a component test is
> still an application-code change the user must ask for. The gate is
> `npm run lint && npm run test && npm run build` (type errors surface in the build).

## The add-a-feature checklist

A new vertical slice touches, in order:

1. `src/features/<domain>/schemas.ts` — zod schemas + exported `XValues` (`z.infer`) **and** `XInput`
   (`z.input`) types, plus any option arrays and Persian label helpers.
2. `src/store/<domain>/action.ts` — `createAsyncThunk("<domain>/<verb>", ...)`. **The only place an
   endpoint is called.**
3. `src/store/<domain>/<domain>Slice.ts` — exported domain types + state + `createSlice`.
4. `src/store/rootReducer.ts` — add the reducer to `combineReducers` (and to the persist
   `whitelist` in `src/store/index.ts` only if the slice must survive a reload).
5. `src/features/<domain>/forms/*.tsx` — react-hook-form components.
6. `src/app/dashboard/<segment>/page.tsx` — `"use client"` list/detail page.
7. `src/app/dashboard/layout.tsx` — add the nav entry to the `links` array (`role: ["admin"]` if
   admin-only). Orchestrator-owned hot-spot file.

## API layer

- **`src/libs/axios.ts` is the only client.** Never create another axios instance. It sets
  `baseURL = NEXT_PUBLIC_API_URL`, `withCredentials: true`, pins `Accept-Language: fa`, and does a
  single-flight `POST /auth/refresh` retry on 401.
- **No `Authorization` header, no `js-cookie`, no token in Redux or localStorage.** Auth is
  HttpOnly cookies only; JavaScript never touches a token. `Authorization: Bearer` is only a backend
  fallback path for non-browser clients.
- Only `GET`, `POST`, `DELETE` are ever called — matching backend routes.
- Envelope: `ApiResponse<T> = { statusCode, success, message, data? }` in `src/types/api.ts`. Thunks
  return `response.data` (the envelope), so a fulfilled result has `.data` and `.message`.
- Thunk pattern — `handleError` for authenticated calls, a local reject for public ones so a visitor
  is never logged out:
  ```ts
  export const createMenu = createAsyncThunk("menu/createMenu", async (body: Values, ThunkAPI) => {
    try { const res = await api.post("/menu/create", objectToFormData(body)); return res.data; }
    catch (error) { return handleError(error as ErrorResponse, ThunkAPI); }
  });
  // Public route: never log the visitor out on auth errors.
  //   return ThunkAPI.rejectWithValue(err.response?.data || "خطای ناشناخته رخ داد.");
  ```
- Thunk body types are imported from `features/<domain>/schemas` — the store depends on features,
  never the reverse.
- Files go up as `FormData` via `objectToFormData` (`src/libs/utils.ts`). Path params are always
  `encodeURIComponent(...)`.
- Image URLs are built with `getUploadUrl(path)` / `getPublicMenuUrl(slug)` from
  `src/libs/menu-image.ts`. Never inline `NEXT_PUBLIC_API_URL + "/" + path` — it produces
  `/uploads/null` when the value is absent.

## State

- `createSlice` + `createAsyncThunk` only. No plain thunks, no `createAction`-only slices.
- **React Query is not used.** `@tanstack/react-query` is not a dependency and there is no
  `QueryClientProvider`. Do not introduce it — server state lives in Redux thunks.
- State shape always ends with `pending: boolean; error: SerializedError | null`. Reuse
  `action.error`, not `rejectWithValue` payloads.
- Newer slices hoist shared helpers above `createSlice` and loop the thunks:
  ```ts
  const setPending = (s: XState) => { s.pending = true; s.error = null; };
  for (const thunk of all) {
    builder.addCase(thunk.pending, setPending);
    builder.addCase(thunk.rejected, (s, a) => { s.pending = false; s.error = a.error; });
  }
  ```
- Mutations that return the whole entity collapse into one reducer (`setFullMenu`) so no refetch is
  needed. Otherwise the page re-dispatches its list thunk after `.unwrap()`.
- Add `clear*` reducers for state that must not leak when leaving a page.
- No exported selectors or `createSelector` — components read `state.<domain>` directly:
  `const { orders, pending } = useAppSelector((s) => s.order);`
- Only `ui`, `auth`, the `menu` slice's `menuCache` subset and the `push` slice's
  `{ subscriptionId, subscribed }` subset are persisted
  (issue #66 exception: a `menu`-whitelisted transform persists only
  `{ menuCache }` so once-seen public menus survive a reload; #220: the push
  sanitizer keeps only the subscription id and flag so a disable can reach
  `DELETE /push/subscription/:id` after a reload; `pending` / `error` never persist). Pages fetch in `useEffect` on mount; "live" data goes through
  a poller hook, not a bare `setInterval` — `features/order/live-feed.ts` (pure helpers, spec'd) plus
  `features/order/use-orders-live.ts` for the owner board. The board polls `GET /orders/feed`
  (`/orders/feed`, 30 s) and only re-dispatches the list thunk when `hasChanges` is true; the public
  tracking page polls until the status is `completed`/`cancelled`, pauses while the tab is hidden or
  the browser is offline, and stretches the wait after a failure/429. Any new poller reuses those
  helpers rather than starting its own timer.
- **There is one `pending` flag per slice, shared by all its thunks** — parallel dispatches in one
  page will flip it against each other. Do not refactor this piecemeal; if a page needs per-request
  loading, use local `useState`.

## Forms

- `react-hook-form` + `zodResolver`, three generics when the schema uses `z.coerce`/`.default()`:
  ```ts
  const form = useForm<Values, unknown, Values>({ resolver: zodResolver(schema), mode: "onChange" });
  ```
  (user forms use one generic — match the file you are editing.)
- `schemas.ts` exports **both** shapes with the usage comment:
  ```ts
  export type cerateItemValues = z.infer<typeof cerateItemSchema>;
  export type cerateItemInput = z.input<typeof cerateItemSchema>;
  // Use as: useForm<cerateItemInput, unknown, cerateItemValues>
  ```
- zod v4 idioms: `z.file()` (not `z.instanceof(File)`), `z.coerce.number()`,
  `z.enum(CODES as [string, ...])`, `.refine(msg, { message, path })`.
- **All user-facing strings are Persian**: labels, placeholders, buttons, validation messages, empty
  states. Latin-only content (slugs, URLs) is wrapped in `<span dir="ltr">`.
- Submit handling:
  ```ts
  try { const res = await dispatch(createItem(data)).unwrap(); notifySuccess(res.message, "آیتم اضافه شد"); onClose(); }
  catch (err) { notifyError(err); }
  ```
- Disable the submit on `pending || form.formState.isSubmitting` with the label `"لطفا صبر کنید..."`.
- Reuse the field vocabulary in `src/components/forms/fields/` — `InputField`, `SelectInput`,
  `CheckBoxField`, `FileUploadField`, `MultiSelectInput`, `ThemeSelectField`,
  `JalaliDateField`, `LocationInput`, `TranslationsEditor`. (`MultiFileUploadField` and
  `ExistingImagesField` were removed when menu items went from a gallery to one image.)
  Add a field component only for a genuinely new control, and follow the
  shared anatomy (label `text-sm font-medium`, control `w-full py-2 rounded-lg border`, lucide icon
  `absolute right-3 top-1/2 -translate-y-1/2`, error `<p className="text-red-500 text-sm">`).
- Toasts: prefer `notifySuccess` / `notifyError` from `@/libs/toast`. Raw `toast.success` still exists
  in older `user`/`login` code — do not copy it into new work.
- Wizard pages keep their own local step schema rather than importing the full feature schema.

## Components & styling

- No `class-variance-authority`, no Radix, no shadcn — hand-rolled `variantClasses` / `sizeClasses`
  maps (`src/components/Button.tsx`). Do not add those libraries.
- `cn()` in `src/libs/utils.ts` is a naive filter-and-join: **no `clsx`, no `twMerge`**. Do not assume
  it de-duplicates conflicting Tailwind classes.
- Icons: `lucide-react` only, sized with `size={18}` in dashboards or `w-5 h-5` in fields. Icon-only
  buttons get `aria-label` and `title` in Persian.
- Every colour needs a `dark:` pair — dark mode is `next-themes` with `attribute="class"` and
  `@custom-variant dark`. Espresso is the brand in both themes; cream/beige are the light
  surfaces and dark roast (`night-*`) the dark ones. Caramel is the data/highlight accent.
- RTL is global (`<html lang="fa" dir="rtl">`). Use logical spacing (`ps-`/`pe-`, `start-`/`end-`)
  and remember `Pagination` maps `ChevronRight` → **previous** and `ChevronLeft` → **next**.
- The dashboard page shell is a matte card:
  `rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6`,
  with a `<table className="w-full text-sm text-right">`, `<Pagination />` and `<ConfirmDialog />`.
  No glass/blur on cards; blur belongs to modal/drawer scrims only.
- `tailwind.config.js` is dead config under Tailwind v4 — do not add tokens there. Only stock colours
  plus a few inline hexes are in use.
- Auth guard is layout-level only (`<Auth>` in `src/app/dashboard/layout.tsx`). Nested layouts do not
  re-check roles, so an admin page is reachable by any logged-in user — **backend authorization is the
  real gate**, and `@Roles('admin')` must be on every admin backend route.
- There are no `loading.tsx` / `error.tsx` / `not-found.tsx` files; pages hand-roll a
  `"loading" | "ready" | "not-found" | "error"` state machine. Match the existing pattern.

## Dependencies

Several installed packages are unused (`class-variance-authority`, `classnames`,
`@radix-ui/react-tabs`, `next-redux-wrapper`). `@tanstack/react-query`, `next-auth` and
`js-cookie` were removed from `package.json` and must not be re-added.
**Do not use the unused packages and do not add new dependencies** without asking. Check
`package.json` and a neighbouring file before reaching for a library.

## Customer-facing i18n

Every string a *visitor* sees lives in `src/features/i18n/public-strings.ts`
(`PublicStrings`, 4 locales, `fa` verbatim from the former hardcoded text) and is
reached through `usePublicStrings()` (`public-strings-context.tsx`, which also
carries `lang` + `dir`). The affected surfaces are `/menu/[slug]` and the three
themes, `components/orders/CartBar.tsx`, `/menu/[slug]/checkout`, `/orders`,
`/order/track/[id]`, and `/complaint/[token]` (the public complaint reply view).

- Money, dates, numbers, order status and type labels go through the language-aware
  helpers — `formatNumberFor` / `formatPriceFor` (`src/libs/price.ts`) and
  `orderStatusLabelFor` / `orderTypeLabelFor` / `formatDateTimeFor` /
  `formatRelativeFor` / `formatRecordedAtFor` (`src/features/order/constants.ts`).
  The fa-pinned originals stay untouched: the dashboard is Persian by design.
- `dir` comes from `languageDir(lang)`; no public component hardcodes `rtl`, and the
  six menu themes inherit it from the page root instead of setting their own.
- Interpolate with `formatString(template, {name, count})`, never string concatenation.
- Validation messages on the public forms come from the schema factories
  (`createCheckoutSchema(s)` / `createCancelOrderSchema(s)`); the default fa exports stay
  for compatibility.
- Never mount the provider in the dashboard and never import from `features/i18n/` there.
- A new public string is added to **all four** locales in the same change; the interface
  makes a missing locale a compile error.

## Verify

```bash
cd frontend && npm run lint     # next lint — no --fix, safe
cd frontend && npm run test     # vitest, pure helpers only
cd frontend && npm run build    # also the type check
```

Always pass the directory as `workdir` rather than `cd backend && …` so the command is unambiguous.