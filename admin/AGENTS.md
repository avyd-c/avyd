# AGENTS.md — admin

Scope: everything under `admin/`. Stack: Vite 6 + React 19 SPA + Tailwind v4
(`@import "tailwindcss"`) + Zustand (+persist) + react-router-dom v7 +
react-hook-form + zod + axios + lucide-react. Path alias `@/*` → `src/*`.
Only HTTP client is `src/libs/api.ts`.

## Rules

1. **Persian-first RTL.** `index.html` is `<html lang="fa" dir="rtl">`. Keep it.
2. **Design tokens are DS v4 — locked, not invented.** Single source
   is `../frontend/AGENTS.md` (§1-4); `../docs/04-frontend/design-system.md`
   is overview only, not authority. Do not add palette/radius/shadow/type tokens
   here. New admin UI matches the shared shell: flat Cards
   `rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6`,
   Ember brand actions (`bg-ember-500 hover:bg-ember-600 text-white`), stone neutrals,
   status `Badge` tones via `libs/ds.ts`.
   Tokens are shared but scope is not: this panel is platform-admin for operators
   (`src/App.tsx` — dashboard/users/plans/subscriptions/coupons/analytics/content/settings/audit),
   distinct from the owner dashboard for sellers (`frontend/src/app/dashboard/*` —
   orders/menu/inventory/...). Do not port owner flows here (e.g. no order creation).
3. **Dark mode mandatory.** Every color utility gets a `dark:` counterpart.
4. **No new axios instances.** Extend `src/libs/api.ts` (`withCredentials`,
   `Accept-Language: fa`, refresh-on-401, envelope unwrap). Auth is HttpOnly
   cookies — JS never reads a token.
5. **No unknown DTO fields.** Backend `ValidationPipe` is
   `whitelist + forbidNonWhitelisted` — keep request bodies exact.
6. **Route convention:** `GET /`, `GET /:id`, `POST /create`, `POST /update`,
   `DELETE /:id`. No `PUT/PATCH` (backend CORS allows only
   `GET, POST, PUT, PATCH, DELETE` on paper, de-facto no `PUT/PATCH` routes).
7. **Zustand for client and server state.** Do not add TanStack Query or Redux.
   If cache invalidation hurts, add an explicit refetch action to the store —
   keep one state model, not two.
8. **Forms:** react-hook-form + zod via `@hookform/resolvers`, error style
   `text-red-500 text-sm` below the field.
9. **Icons:** lucide-react only. Reuse the icon already used for a concept
   in this panel (Users, CreditCard, Layers, Ticket, BarChart3, FileText, Settings,
   LayoutDashboard, LogOut, Menu, X, Search, Edit, Trash2, ChevronRight, ChevronLeft).
   Text on Ember is white; icon accents `text-ember-500/600`, neutrals `text-stone-400/500`.
10. **Reference pattern + DS v4 tables.** `src/pages/UsersPage.tsx` is the pattern
    all other pages copy: fetch in `useEffect`, store holds
    list + `pending`, search/filter + `Pagination` prev/next,
    Persian empty-state row, 403/404/429 states via `src/libs/api.ts`.
    Tables (`rounded-2xl` Card shell, stone thead/rows, status `Badge` via
    `roleTone/activeTone/subscriptionStatusTone` in `libs/page-state.ts`),
    filters (`flex flex-wrap gap-2`), and empty states follow that file, not a new variant.
    Forms use the DS v4 shared fields (`forms/fields/*`, ember focus ring,
    `aria-required` only — never native `required`).
    Quality bar lives in `docs/TODO.md` (phase 4) — link, don't copy.
    Untitled UI (settings/tables/modals) and shadcn patterns are external visual
    references only (outside repo, unverified here); on conflict the in-repo
    pattern + `../frontend/AGENTS.md` §4 wins.
11. Verify with `cd admin && npm run lint && npm run test && npm run build`.

Do NOT touch `../frontend/` or `../backend/` from this folder's tasks —
migration is one-way (frontend → admin), cleanup of
`frontend/src/app/dashboard/admin/*` happens last (TODO phase 5).
