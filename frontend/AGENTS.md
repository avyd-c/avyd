# AGENTS.md — frontend (آوید / Avid)

Scope: everything under `frontend/src/`. Stack: Next.js 16 App Router + Tailwind CSS v4
(`@import "tailwindcss"`) + `next-themes` + Vazirmatn + Redux Toolkit + `react-hook-form` +
`zod` + `lucide-react` + `framer-motion` (micro-interactions only) + `react-toastify` +
`nextjs-toploader`. (`@tanstack/react-query` is not a dependency and must not be added —
there is no `QueryClientProvider`; see §4.)
Path alias `@/*` → `src/*`. API client is `src/libs/axios.ts` only.

Do not change application code to "fix" design drift. Follow this file for all new UI.
Shell components documented here (`Sidebar`, `DashboardHeader`, `StatCard`,
`QuickLink`, the dashboard `layout.tsx`) were redesigned together with the AI
assistant in §9 — the specs below match that rewrite.

## 0. Visual principles

1. **Persian-first RTL.** `<html lang="fa" dir="rtl">` (`src/app/layout.tsx:30-33`).
   Every new page/component is RTL-aware by default. `dir="ltr"` is only for OTP /
   numeric codes. Digits follow the same split: every display number (counts,
   badges, page numbers, quantities) goes through `formatNumber` in
   `src/libs/price.ts` and renders in Persian digits, while codes, ids, phone
   numbers and chart axes stay Latin (wrapped in `dir="ltr"` where bidi needs it).
2. **Espresso brand, cream dashboard.** Primary CTA / active nav =
   Espresso (`#6f4a32`, `ember-*` / `espresso-*`). The page is warm Beige
   (`#f6efe4`, `sand-50`), cards are Cream (`#fbf7f1`, `cream-50`), and
   Caramel (`#b98045`, `caramel-*`) is the data/highlight accent. The sidebar
   is a dark espresso panel in both themes; Stone (warm taupe, `#7a6350`
   muted) owns text and borders. Never mix them for the same action.
3. **Matte solid surfaces, no decoration.** Cards, tables, headers, modals all use
   `bg-cream-50 dark:bg-night-800 + border-stone-200 dark:border-white/10 + rounded-2xl + shadow-sm`.
   No `backdrop-blur` on cards, no decorative orbs or gradients — blur lives
   only on modal overlays. An operator scanning at a glance needs contrast,
   not glass.
4. **Dark mode is mandatory, not optional.** Every color utility must have a `dark:`
   counterpart. Theme is `next-themes` `attribute="class" defaultTheme="system"`
   (`src/app/layout.tsx:37`).
5. **Reuse, don't reinvent.** Use `Button`, `Card`/`CardContent`, `ConfirmDialog`,
   `src/components/forms/fields/*`, `src/components/dashboard/*` before writing new
   markup. Use `cn()` from `src/libs/utils.ts` for conditional classes.

## 1. Color palette and usage

Tailwind v4 with DS v4 `@theme` tokens in `src/app/globals.css` (single source of
truth — Espresso/Cream/Caramel/Latte/Warm stone/Dark roast; the legacy
Ember/Ink/Sand/Night names are kept as aliases so no utility churns; the values
live only in this file). No `tailwind.config.*` exists in `frontend/` (only
`postcss.config.mjs`). New code uses `bg-ember-*` / `text-ember-*` (brand),
`bg-espresso-*` / `bg-cream-*` / `bg-caramel-*` (the named palette), plus
`bg-stone-*` (warm muted) and `bg-sand-50` (light page). `bg-brand-*`,
`bg-dashboard-*`, `bg-sage-*` are DS v2 and gone (see DO NOT USE).
`bg-primary` et al. are still undefined and banned (see DO NOT USE).

### Primary — Espresso (`ember-*` / `espresso-*`) (brand / CTA / active nav)

- `text-ember-500/600/700`, `bg-ember-500/600`, `hover:bg-ember-600`,
  `from-ember-500 to-ember-600`, `border-ember-500`, `focus:ring-ember-500`,
  `focus:ring-ember-500/50` (`#6f4a32` / `#5c3d29` / `#4a3020`,
  see `src/components/Button.tsx`, `src/app/globals.css`).
- Usage: hero accent span, landing CTA pills, `Button variant="default"`,
  `.btn-primary`, active sidebar link + active pill, OTP progress bar.
  Text on the espresso fill is white/cream at **7.77:1** (AA for normal text).
  Accent text on the beige page uses `text-ember-700` (10.6:1);
  `text-ember-600` is for cream/white cards (8.4:1), never `text-ember-500`
  for small body text.
- Landing CTA pattern (copy verbatim):
  `px-6 py-2.5 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:bg-ember-600 transition`.
- Tone helper: `src/libs/ds.ts` (`DsTone`, `badgeToneClasses`,
  `dsToneFromStatus`) is the single source for status tones; `Badge` renders
  from it. Domain maps with their own vocabularies live at the call site
  (`board.ts:orderStatusToTone`, `shift/summary.ts`, `page-state.ts`) and
  never inside `ds.ts`.

### Secondary — Ink / Night / Cream (dashboard / trust)

- `dark:bg-night-800` (dark surfaces), `text-ink-500 dark:text-ember-100`
  (sidebar collapse icon), `focus:ring-ember-500` (all form fields),
  `bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100`
  (chips), `accent-ember-500` (checkboxes/radios/toggles).
- Sidebar panel: `bg-espresso-800 dark:bg-espresso-900` with cream text and a
  caramel active pill. It is intentionally dark in **both** themes.
- Fixed hexes: top loader `color="#6f4a32"` with a matching espresso glow;
  appearance default accent `"#6f4a32"`; chart colors come from
  `src/features/reports/chart-theme.ts` (espresso line, caramel bars), never a
  literal in a component; PWA `theme_color` `#6f4a32`,
  `background_color` `#f6efe4`.
- Muted/border tone: Stone `border-stone-200 dark:border-white/10`
  (`#e9ddcd` scale); soft surfaces: `bg-ember-50` (`#faf3e9`), cards
  `bg-cream-50` (`#fbf7f1`), light page `bg-sand-50` (`#f6efe4`);
  dark page/cards `bg-night-900` (`#1a110c`) / `bg-night-800` (`#241811`).

### Neutrals — surfaces / text / borders

- Surfaces: `bg-white`, `bg-sand-50`, `dark:bg-night-800`, `dark:bg-night-900`,
  `bg-stone-100`, `dark:bg-white/5`, `dark:bg-white/10`, overlays `bg-black/50`, `bg-black/30`.
- Dashboard shell (`src/app/dashboard/layout.tsx`):
  `relative flex h-dvh overflow-hidden bg-sand-50 dark:bg-night-900`
  with no decorative orbs.
- Text: `text-stone-900/800/700/600/500/400` with `dark:text-stone-100/200/300/400`,
  plus `text-ember-700 dark:text-ember-100` for accent text and
  `text-white` for text on the brand fill.
  Headings `text-stone-900 dark:text-white` or `text-stone-900 dark:text-stone-100`;
  sub/body `text-stone-500 dark:text-stone-400` and `text-stone-600 dark:text-stone-300`.
- Borders: `border-stone-200 dark:border-white/10`, glass variant only for
  overlays (`backdrop-blur-sm` on modal scrims). Sidebar uses `border-l` (RTL side).
- Contrast: `text-stone-400` is for decorative icons and disabled states only
  (3.26:1 on white, below WCAG AA for text). Meaningful muted text uses
  `text-stone-500 dark:text-stone-400` (4.93:1 on `sand-50`, 5.31:1 on
  `night-800`); `src/libs/contrast.spec.ts` pins these ratios.

### Status / feedback

- Danger: `bg-red-600 hover:bg-red-700 text-white`, `hover:bg-red-500/10 text-red-600`,
  `border-red-500`, `text-red-500 text-sm` (field errors).
- Success: `text-green-600 dark:text-green-400 text-sm`, `bg-ember-100 text-ember-700 dark:bg-ember-500/15 dark:text-ember-100`,
  icon `text-green-500` (pricing check list).
- Warning: `bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300`.
- Info/error badges: `Badge tone="info/danger"` (`bg-sky/red-100 … dark:…/15`).
- Upload accent: `text-ember-600, hover:border-ember-500`.
- Toasts: `ToastContainer rtl={true} position="top-left" theme="colored"`
  (`src/app/layout.tsx`); call `toast.success(res.message)` /
  `toast.error(err.message)` — do not invent new positions/themes.

### DO NOT USE — undefined or retired tokens

`bg-primary / text-primary / hover:bg-primary / focus:ring-primary / border-primary`,
`bg-bg-light / dark:bg-bg-dark`, `text-text-light / dark:text-text-dark` have **no
Tailwind definition** and render as no-ops. The DS v2 tokens
`bg-brand-* / text-brand-* / bg-dashboard-* / text-dashboard-* / bg-sage-*`
were removed from `globals.css` (see `docs/04-frontend/ds-v3.md`) and are
equally dead — grep proves no OWNER file uses them. `bg-cream-*` is **not**
retired: it is a first-class DS v4 surface. For new code use the concrete
equivalents: `bg-ember-500 / text-ember-700 / focus:ring-ember-500` (brand) or
`bg-ink-* / text-ink-*` (dashboard). Text on the brand fill is white/cream,
never dark. No `backdrop-blur` on cards, no decorative orbs.

## 2. Typography and hierarchy

- Font: Vazirmatn via `next/font/google`, `subsets:["arabic"]`, applied as
  `className={vazirmatn.className}` on `<html>` (`src/app/layout.tsx:8,11,33`).
  Do not add another body font. No `Geist` in use despite boilerplate README.
- Scale (copy these, don't invent new sizes):
  - Hero H1: `text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-tight`
    + accent `span.text-ember-700 dark:text-ember-500`.
  - Section H2: `text-3xl font-bold text-stone-900 dark:text-white mb-10 text-center`.
  - Dashboard shell title (`DashboardHeader.tsx`, a `<p>`, not a heading):
    `text-base sm:text-lg md:text-2xl lg:text-3xl font-bold text-stone-900 dark:text-white` + sub
    `hidden md:block text-stone-500 dark:text-stone-400 mt-1`.
  - Card title: `text-lg font-semibold` or `text-xl font-bold`.
  - Body: `text-stone-600 dark:text-stone-300 text-lg leading-relaxed` (landing),
    `text-sm` (dashboard/table/testimonial).
  - Label: `text-sm font-medium text-stone-700 dark:text-stone-300` (all form fields).
  - Table head: `text-xs uppercase text-stone-500 dark:text-stone-400`.
  - Badge/meta/footer: `text-xs text-stone-500 dark:text-stone-400`.
  - OTP digit: `w-12 h-12 text-center text-xl font-semibold`.
  - Stat value: `text-2xl font-bold`; price:
    `text-ember-600 text-2xl font-bold`.
- Weights in use only: `font-extrabold` (hero/brand), `font-bold`
  (headings/prices), `font-semibold` (buttons/cards), `font-medium`
  (nav/links/labels). Do not use `font-light/thin/black` without a design reason.

## 3. Spacing, sizing, layout patterns

- Containers: `max-w-7xl mx-auto` (landing `page.tsx:26`, `MainHeader.tsx:23`,
  dashboard content column `layout.tsx:132`); `max-w-5xl mx-auto` (multi-step create);
  `max-w-4xl mx-auto` (testimonials); `max-w-md mx-auto` (login card, category
  modal); `max-w-lg` (item modal). Page gutters: `px-4 md:px-10 py-8`,
  `p-4 md:p-8`, cards/tables `p-6`, menu cards `p-5`, login `px-8 py-12`.
- Gaps: `gap-12` (hero), `gap-6` (grids `grid-cols-1 sm:2 lg:4 gap-6 mb-12`,
  `md:3 gap-6`), `gap-4/3/2` (controls/actions), `space-y-24/10/8/6/4/3/2`.
- Radius (do not mix arbitrarily):
  - `rounded-2xl` — cards, modals, tables, header pill, footer.
  - `rounded-xl` — `Button`, inputs' search variant, modal footers, feature tiles.
  - `rounded-lg` — text inputs/selects/OTP/previews (`w-20 h-20 rounded-lg`),
    pagination, dialog buttons.
  - `rounded-full` — pills, header actions, chips, toggles, progress bars.
- Shadows/borders:
  - `shadow-2xl` login card; `shadow-xl` header pill + modals; `shadow-lg` tables,
    chart wrapper, footer; `shadow-md/sm` cards/tiles.
  - Standard card/table/chart shell — reuse verbatim:
    `rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6`.
  - Settings section alt: `bg-cream-50 dark:bg-night-800 rounded-2xl border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-4|6`.
  - Overlays: `bg-black/50 backdrop-blur-sm` (modal), `bg-black/30 backdrop-blur-sm` (mobile sidebar).

## 4. Buttons, forms, cards, tables, modals, common components

### Buttons

- Use `src/components/Button.tsx` (`default | outline | destructive`,
  `sm | md | lg`). Base is
  `inline-flex items-center justify-center rounded-xl font-medium transition-all motion-reduce:transition-none active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 disabled:opacity-50 cursor-pointer`.
  Sizes: `sm:px-4 py-1.5 text-sm`, `md:px-5 py-2 text-base`, `lg:px-6 py-3 text-lg`.
- Full-width form submit: `.btn-primary` from `globals.css`
  (`w-full bg-ember-500 hover:bg-ember-600 text-white rounded-lg py-3 mt-2 transition motion-reduce:transition-none disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer`).
- Modal footer pair: save
  `px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50`;
  cancel `px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 hover:border-ember-500 transition motion-reduce:transition-none`;
  delete `px-4 py-2 text-sm rounded-xl bg-red-600 hover:bg-red-700 text-white transition motion-reduce:transition-none`.
- Landing pill CTA: see §1. Header outline pill:
  `px-3 py-1.5 rounded-full text-ember-600 border border-ember-500 hover:bg-ember-500 hover:text-white`.
- Always pass `type="submit"` + `disabled={isSubmitting || pending}` on submits;
  keep `cursor-pointer` and `disabled:opacity-*`.

### Forms / inputs

- Single source of truth: `src/components/forms/fields/` —
  `InputField`, `SelectField`, `CheckBoxField`, `FileUploadField`,
  `MultiSelectInput`, `LocationInput`. (`MultiFileUploadField` and
  `ExistingImagesField` were removed with the item gallery: a menu item now
  carries a single image.) Do not hand-roll `<input>` styling; extend these.
- Text pattern (`InputField.tsx`):
  `w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500`
  + `dir="rtl"`, icon `absolute start-3 … text-stone-400 dark:text-stone-500`,
  password eye `absolute end-3`. Error ring `border-red-500`.
  Validation messages come from zod (Persian) — never rely on native
  browser validation: inputs use `aria-required`, never the native
  `required` attribute (native would preempt zod's Persian message).
- Select: same as input + `appearance-none cursor-pointer pe-8` + lucide
  chevron `absolute end-3` (RTL mirror).
- Search (menus): wrapper relative; input
  `w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm`
  + icon `absolute right-3 top-1/2 -translate-y-1/2 text-stone-400`; filter select
  `w-full sm:w-40 py-2 px-3 rounded-xl` with same border/bg.
- OTP: container `dir="ltr" flex justify-center gap-2 mb-4`, digit as above +
  `border-stone-300 dark:border-white/10 focus:ring-2 focus:ring-ember-500`.
- Labels + validation: label `text-sm font-medium …` above input;
  `react-hook-form` + `zod` via `@hookform/resolvers`; field error
  `text-red-500 text-sm`, success `text-green-600 text-sm` below input;
  error ring via `outline outline-red-500 / border-red-500` (`login/page.tsx:282,325`).
- Check `src/features/*/` (schemas + `forms/`) before adding fetch/submit logic;
  server state lives in a Redux `createAsyncThunk` in `src/store/<domain>/action.ts`
  (`@tanstack/react-query` is not a dependency and must not be added — there is no
  `QueryClientProvider`; the root `AGENTS.md` is explicit about this).

### Cards

- Base `Card` (`Card.tsx`): `rounded-2xl shadow-sm border border-stone-200 dark:border-white/10 bg-cream-50 dark:bg-night-800` (no `overflow-hidden` — a sticky child such as the POS search bar must be able to stick inside it),
  default `p-6`; pass `padded={false}` when the caller supplies its own padding
  (e.g. `KpiCard`'s `p-4 md:p-5`) — `cn()` is a plain join, so two same-property
  utilities would otherwise fight in the stylesheet. Content `CardContent p-4`.
- `KpiCard` (`dashboard/KpiCard.tsx`): the Daily Pulse tile — icon, label,
  value, optional trend `Badge`, optional `Sparkline`, `min-w-0` + truncation
  for the 2-column phone grid.
- `StatCard`: shell `Card` + `hover:border-ember-500/30`
  + `CardContent` as `flex flex-col gap-3`; icon in a
  `w-10 h-10 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700
  dark:text-ember-100` tile; optional `trend` + `trendTone="up|down|neutral"`
  badge (rendered as `Badge`, green/red/stone).
- `QuickLink`: `block p-4 md:p-5 rounded-2xl bg-cream-50 dark:bg-night-800
  border border-stone-200 dark:border-white/10 shadow-sm hover:shadow-md hover:border-caramel-500/40 hover:scale-[1.01] active:scale-[0.99] motion-reduce:transform-none
  transition-all`, optional leading `icon` in a
  `bg-espresso-50 dark:bg-caramel-500/15 text-espresso-700 dark:text-caramel-300` tile,
  and a trailing `ArrowLeft` (the RTL "forward" direction). `featured: true`
  adds a `Sparkles` marker, never a gradient tile.
- Landing feature tile:
  `bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 rounded-xl p-6 shadow-sm hover:shadow-md`;
  icon `text-ember-500 mb-3`, title `font-semibold text-lg`, desc `text-sm`.
- Pricing: `rounded-2xl border … p-6 shadow-sm bg-white dark:bg-night-800`.
- Chart wrapper: `Card` from §3 + a fixed-height box
  (`h-[220px] md:h-[300px]` for the trend; 220/260 for the smaller charts), so a
  state change never makes the page jump. Colors come from
  `features/reports/chart-theme.ts`; the axis keeps Latin digits, tooltips use
  Persian formatting.

### Tables

- Wrapper: shell from §3 (`rounded-2xl … shadow-sm p-6`).
- `table.w-full text-sm text-right` + `thead.text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10`
  + `th.px-4 py-3` + row
  `border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none`.
- Status cells render `Badge` via an explicit domain tone map
  (`orderStatusToTone`, `stockTone`/`expiryTone`, `roleTone`/`activeTone`,
  never the generic `dsToneFromStatus` alone — it maps unknown words to `info`).
- Row actions: edit `p-2 rounded-lg hover:bg-ember-500/10 text-ember-600`,
  delete `hover:bg-red-500/10 text-red-600`, icons `Edit/Trash2 size={18}`.
- Empty state: single row `colSpan={…} text-center py-6 text-stone-500 dark:text-stone-400`
  with Persian copy ("سفارشی پیدا نشد"، "منویی پیدا نشد").
- Destructive confirms go through `ConfirmDialog`; native `confirm()` is banned.

### Modals / dialogs

- Use `ConfirmDialog` for deletes/confirms: overlay
  `fixed inset-0 z-50 flex items-center justify-center` +
  `absolute inset-0 bg-black/50 backdrop-blur-sm` (click = cancel) + box
  `relative z-10 w-full max-w-md rounded-2xl shadow-xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 p-6`
  + close `absolute end-3 top-3 p-1 rounded-lg hover:bg-stone-100 …` (`X size={18}`)
  (logical `end-3`, never physical `left-3`) + title `text-lg font-semibold` + desc `text-sm … mb-6` + actions
  `flex justify-end gap-3 flex-wrap` (Button default/outline, never hand-rolled).
- Add/Edit modals (`AddEditCategoryModal max-w-md`, `AddEditItemModal max-w-lg`):
  `fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4` + box
  `bg-white dark:bg-night-800 rounded-2xl border border-stone-200 dark:border-white/10 shadow-xl w-full … overflow-hidden`
  (+ `overflow-y-auto` for tall forms) + header
  `flex items-center justify-between p-4 border-b border-stone-200 dark:border-white/10`.
- Add/Edit modals (`AddEditCategoryModal max-w-md`, `AddEditItemModal max-w-lg`):
  `fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4` + box
  `bg-white dark:bg-neutral-900 rounded-2xl shadow-xl w-full … overflow-hidden`
  (+ `overflow-y-auto` for tall forms) + header
  `flex items-center justify-between p-4 border-b border-gray-200 dark:border-neutral-800`.

### Pagination / sidebar / headers / footer

- `Pagination`: `nav[aria-label]` with `flex items-center justify-center gap-2 mt-6`; nav buttons
  `p-2 rounded-lg border border-stone-200 dark:border-white/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0`;
  page buttons `min-w-9 min-h-9 … rounded-lg text-sm`, active `bg-ember-500 text-white`, else `text-stone-700 dark:text-stone-300 hover:bg-stone-100`;
  `aria-current="page"` on the active page; RTL: `ChevronRight` = previous, `ChevronLeft` = next; `if (totalPages<=1) return null`.
- `Sidebar` (`dashboard/Sidebar.tsx`): desktop-only (the layout column is
  `hidden md:block`, so below `md` there is no overlay, no scrim, no close
  button and no mobile footer); `aside`
  `relative h-full border-l border-stone-200 dark:border-white/10 transition-all duration-200 motion-reduce:transition-none`
  + widths `w-64` expanded, `lg:w-72` expanded, `w-20` collapsed. Body is a dark
  espresso card `rounded-2xl bg-espresso-800 dark:bg-espresso-900 border border-espresso-700/60 dark:border-white/10 shadow-sm`
  with a caramel brand tile and cream text, a `flex-1 min-h-0 overflow-y-auto` nav
  and grouped sections.
  Links are `rounded-xl p-2` with a `w-9 h-9 rounded-xl` icon tile; active
  `text-cream-50` + shared `motion.span` pill
  (`layoutId="sidebar-nav-active"`, `bg-caramel-500/20 border-caramel-400/30`, spring `{stiffness:420, damping:34}`),
  inactive `text-espresso-100/80 hover:text-cream-50 hover:bg-white/5`; `featured: true` adds a
  `Sparkles` marker, never a gradient tile. Nav roles filter links
  (`role?: UserType["role"][]`); unread badge `bg-red-600 text-white`.
  The phone navigates from the fixed bottom bar plus the `/dashboard/more`
  page, which carries the profile link, `ThemeToggle` and the destructive
  logout the old drawer footer held.
  Collapse toggle `hidden md:flex absolute -left-4 top-16 rounded-full … min-w-9 h-9` with
  `ArrowRightFromLine` (`rotate-180` when collapsed), icon
  `text-ink-500 dark:text-ember-100`. State lives in
  `src/store/ui/uiSlice.ts` (`isSidebarFull` defaults to `true` and is
  persisted) — do not local-state the sidebar.
- `SettingMenu` (`settings/components/SettingMenu.tsx`) — the section nav of
  `settings/`, so it has to work in a column that already has
  the dashboard sidebar in it. Below `lg` it is a **horizontally scrolling pill
  row** (`flex gap-2 overflow-x-auto snap-x`, items `shrink-0 snap-start
  whitespace-nowrap`, scrollbar hidden), from `lg` the vertical rail
  (`lg:w-52 lg:shrink-0 lg:flex-col lg:overflow-visible`). Its sticky wrapper
  borrows the flat shell surface (`bg-white/95
  dark:bg-night-900/95 backdrop-blur`) because a translucent bar over a
  solid page needs its own surface, and goes `lg:static lg:bg-transparent` once
  it is a rail. Below `lg` the sticky wrapper bleeds past the content column
  with **matched** negative-margin/padding pairs — `-mx-3 px-3 sm:-mx-4 sm:px-4
  md:-mx-6 md:px-6` — so the pills sit on the same edge line as `main`'s
  `p-3 sm:p-4 md:p-6` gutter at every width; the pairs must stay equal or the
  bar stops short of the content edge. At `lg` there is nothing to bleed into
  (the wrapper is `static` + transparent), so the rail takes honest padding
  instead (`lg:px-4`) and its `lg:w-52` column is never flush to the edge. The
  bar is `z-20`, above the content column (`z-10`) and equal to `DashboardHeader`,
  so an open `MultiSelectInput` dropdown cannot paint over it; modals stay
  `z-50`. The two section layouts are
  `h-full min-h-0 flex flex-col lg:flex-row` + content `flex-1 min-w-0 min-h-0
  overflow-auto` — stacked below `lg` so the two menus never compete for one
  phone-width column. That `h-full` chain only resolves because
  `dashboard/template.tsx`'s `motion.div` carries `h-full`: without it the
  percentage computes to `auto`, the content column never clips, and `main`
  ends up scrolling instead.
- `MainHeader` (marketing shell, reskinned with the panels): fixed pill
  `fixed top-4 right-0 left-0 w-full flex justify-center z-50` + inner
  `w-full max-w-7xl mx-5 bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm rounded-2xl px-5 py-3 md:py-4 flex items-center justify-between`;
  nav links stone with ember underline hover; auth outline pill + demo CTA
  Button-default visuals on `Link` (a real `<button>` cannot nest inside a link);
  mobile menu Card shell + auto-close on `pathname`. When
  `state.auth.isAuthenticated` is true the header shows a single
  «داشبورد من» filled pill linking to `/dashboard` instead of the
  auth/start pills (desktop and mobile alike), and `MainFooter` collapses its
  login/register entries into the same «داشبورد من» link in «خدمات». The nav
  also carries a plain «راهنما» link to the public help center (`/help`,
  desktop and mobile alike, plus «راهنمای استفاده» in `MainFooter`'s quick
  links); it is neither role- nor plan-gated because the help center is public
  and its content/routes live in `src/features/help/registry.ts`.
- `DashboardHeader`: a desktop-only (`hidden md:block`) sticky-look bar outside
  the scrolling column —
  `<header class="mx-3 mt-3 hidden md:block">` wrapping
  `rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm px-3 py-2.5
  flex items-center justify-between gap-3 min-h-14`. Title resolves to
  the nav link whose `href` equals the pathname, or the longest matching parent
  route. The title is
  `text-base sm:text-lg md:text-2xl lg:text-3xl … truncate` with `min-w-0` on the parent and
  `hidden md:block line-clamp-2` on the description. Start cluster: a small
  espresso «پ» tile. End cluster: messages bell with unread badge, `ThemeToggle`
  (`hidden sm:block`), a `hidden lg:flex` profile chip (`truncate max-w-40`)
  linking to `/dashboard/settings/profile`, assistant shortcut (`hidden lg:flex`),
  a contextual help icon-button (`BookOpen`, first in the end cluster, new tab
  + `rel="noreferrer"`) whose target resolves from the current route via
  `helpArticleForDashboardPath` in `src/features/help/registry.ts` — used only
  when the resolved nav entry is visible to this session (`canSeeLink` +
  `navEntryVisible`), otherwise the public `/help` — and
  `Button variant="destructive" size="sm"` with `LogOut w-4 h-4` (logical `ms-1`)
  whose «خروج» label is `hidden md:inline`. There is **no hamburger** below `md`:
  the bottom tab bar links to the «بیشتر» page. The dashboard shell is
  `h-dvh overflow-hidden` with `main` as `flex-1 min-h-0 overflow-y-auto`.
- `MobileTabBar` (`dashboard/MobileTabBar.tsx`): fixed bottom, `md:hidden`,
  `z-30`, solid `bg-cream-50 dark:bg-night-800` + top border +
  `pb-[env(safe-area-inset-bottom)]`; five entries (خانه/صندوق/منو/گزارش‌ها/بیشتر),
  each `flex-1 min-h-14` with a 20px icon, 10px label, `aria-current="page"`, and a
  4px active indicator. «صندوق» is `/dashboard/pos` (ثبت سفارش) — سفارش‌ها moved to
  the «بیشتر» page, so no tab carries an orders bubble any more.
  «بیشتر» is a `Link` to `/dashboard/more` (`aria-current="page"`, staying lit
  on every non-primary route via `moreTabActive`) with the unread-messages
  bubble from `messaging.unreadTotal`, so notifications stay reachable without
  the header bell. Entries are plan-filtered by
  `features/subscription/nav-gate.ts` (`navEntryVisible`) — the same
  hide-when-not-in-plan policy as the sidebar, the home quick links/spotlight
  and this page; while the plan is unknown nothing is hidden.
  `/dashboard/more` (`dashboard/more/page.tsx`) is the phone's
  drawer as a page: profile card → settings/profile, prominent messages entry
  with the unread badge, an unconditional «راهنما» card to the public `/help`
  (new tab), role-filtered nav grouped by section (everything the
  tab bar does not own), theme row with `ThemeToggle`, and a full-width
  destructive logout — one column, everything truncates, holds at 300px.
  `main` keeps `pb-0 md:pb-6` on purpose: the tab-bar reserve is an in-flow
  spacer after the page content in `dashboard/template.tsx`
  (`h-[calc(5rem_+_env(safe-area-inset-bottom))] md:hidden`), and
  sticky/fixed bottom elements inside dashboard pages (e.g. the assistant
  composer footer) float above the tab bar on mobile via
  `bottom-[calc(3.5rem_+_env(safe-area-inset-bottom))] md:bottom-0`. The spacer
  must stay in-flow: browsers drop a scroll container's `padding-bottom`
  from the scrollable overflow once content overflows, so a `pb-*` reserve
  alone parks the page end under the tab bar. Scroll ownership lives in
  `dashboard/template.tsx` + `features/dashboard/scroll-restoration.ts`: the
  scrollers are `main` (`data-shell-main`) and named columns
  (`data-shell-scroll`, e.g. settings content), never the window, so every
  forward navigation resets them to the top while Back/Forward restores the
  offset saved when the page was left (hash targets are never moved).
  On `/dashboard/pos` below `lg` a floating cart bar (above the tab bar, `bottom-[calc(4.25rem_+_env(safe-area-inset-bottom))]`) mounts only while the basket has items or a created order awaits payment — never for an empty cart — and opens the one cart node as a portal full-page view (`بررسی سفارش` → footer CTA `ثبت سفارش و ادامه به پرداخت` → `ثبت پرداخت` in the same shell: header, one scroll body, sticky footer, safe-area padding, focus trapped inside and returned to its trigger where it stays mounted); from `lg` the same node is the sticky desktop column beside the catalog. Its badge counts total quantity (`features/order/pos-cart-summary.ts`); the count label (`pos-review.ts` `posCartCountLabel`) shows عدد+قلم only when they differ.
- `MainFooter`: `py-10 px-6 md:px-12`, brand `font-extrabold`, copyright
  `text-xs text-center text-gray-500 dark:text-gray-400`.

## 5. Responsive / mobile behavior

- Breakpoints: `md:` is the primary switch (layout, sidebar, nav, grids);
  `sm:` for 2-col grids / row wrapping / `sm:w-40|1/2`; `lg:` for 4-col grids and
  for the dashboard top bar to go horizontal; `xl:` in dashboard quicklinks
  (`xl:grid-cols-3`) and to reveal the assistant button label.
- **The dashboard content column is not the viewport.** At `md` (768px) the
  sidebar takes 256px and `main` gutters 48px, leaving ~464px. Size anything that
  has to sit next to the sidebar against that number, not against 768. Budgets:
  expanded `md:w-64 lg:w-72` / collapsed `md:w-20`; `main`
  `px-3 pt-3 sm:px-4 sm:pt-4 md:px-6 md:pt-6` plus an in-flow tab-bar spacer
  after the page content in `dashboard/template.tsx`
  (`h-[calc(5rem_+_env(safe-area-inset-bottom))] md:hidden`; `pb-0 md:pb-6`
  on `main`). A spacer after the `h-full` wrapper or a `pb-*` on the scroll
  container both fail once content overflows (container padding is dropped
  from the scrollable overflow; a post-wrapper sibling lands above the
  overflow bottom). Gutters stay per-side
  on purpose: a `p-*` shorthand in a later breakpoint would override the base
  reserve in stylesheet order and park the page end under the tab bar.
- **The floor is 300px.** Design the narrowest case first, not the widest: a
  phone in a cramped browser window is a real width, and it is the one layout with
  no room to hide anything. Consequences: never a second vertical menu next to the
  dashboard sidebar, and any row of controls gets `flex-wrap`.
- **One documented two-column exception:** the dashboard KPI strip is
  `grid grid-cols-2 gap-3 md:grid-cols-4` so four numbers stay above the fold on
  a phone. Every cell carries `min-w-0`, labels truncate and values wrap; the
  same pattern is not a licence for content grids. All other grids start
  `grid-cols-1 sm:grid-cols-2`.
- **Bottom navigation is the mobile primary.** `MobileTabBar` is the only
  always-visible nav below `md`; «بیشتر» is a link to the `/dashboard/more`
  page (no drawer, no overlay). Never add a second fixed bottom bar, and keep modals above it
  (`z-50`).
- **Container queries, not viewport queries, inside the assistant.** The chat
  column is `@container`, so its cards use `@md:` (28rem) variants — at a 1024px
  window the column is ~330px wide even though every viewport breakpoint has
  passed. Anything rendered inside `.@container` must size with `@sm:`/`@md:`
  (`@md:grid-cols-3` on the report metrics, `@md:max-w-[85%]` on bubbles), never
  `sm:`/`md:`.
- **`cn()` and `clsx` are plain joins — never emit two conflicting utilities for
  one property without a breakpoint.** `clsx(a ? "md:w-64" : "md:w-20")` is safe;
  `"md:w-64" + "md:w-20"` is resolved by stylesheet order, not by intent. Breakpoint
  prefixes are safe to layer (`p-4` + `md:p-1.5`), same-property siblings are not.
- Stacking instead of squeezing: the top bar is `flex-col lg:flex-row`, and the
  assistant send button and the logout label drop to icon-only below `sm`. Wrap
  anything else that could push a control off-screen in `flex-wrap`.
- Anything with a truncating string needs `min-w-0` on the flex parent and
  `truncate` on the text; `whitespace-nowrap` on a long business name overflows
  the 256px sidebar.
- Height: the shell is `h-dvh`, never `h-screen` — 100vh exceeds the mobile
  visual viewport and parks the bottom of `main` under the browser chrome.
- Mobile nav/sidebar must include overlay + close (`X`) + auto-close on route
  change (`useEffect` on `pathname` in `Sidebar.tsx`). Touch targets ≥
  `w-9 h-9` / `p-2`.
- Images: `next/image` with explicit `width/height` + responsive
  `w-full max-w-md mx-auto`. Uploads: `NEXT_PUBLIC_API_URL + "/" + path`
  (`CategoryItem.tsx:86`, `CreateMenuForm.tsx:80`) → becomes `/api/uploads/…`
  behind Nginx; keep relative-path construction, no hardcoded host.

## 6. Icons and visual elements

- Icons: `lucide-react` only, no emoji/SVG one-offs. Sizes `12|14|15|16|18|24`
  (`w-4 h-4 / w-5 h-5 / w-6 h-6`); field icons `absolute … text-stone-400 w-5 h-5`;
  accent colors `text-ember-500 / text-ember-600 / text-green-500 / text-stone-400`.
  Common names: `CheckCircle, Smartphone, Clock, Palette, Sparkles, Star, Search,
  Plus, Pencil, Edit, Trash2, Trash, X, Menu, LogOut, Moon, Sun, ChevronRight,
  ChevronLeft, ArrowRight, ArrowLeft, ArrowRightFromLine, ArrowUpRight, Home,
  PlusCircle, MenuSquare, ShoppingCart, BarChart(3), LayoutDashboard, Settings,
  User(s), Users, Activity, ClipboardList, Shield(Check), Bell, Globe, Lock,
  CreditCard, Layers, ShoppingBag, Ticket, FileText, ImagePlus, Crosshair,
  Building2, Type, Map(Pin), Send, Instagram, MessageSquare, List, Monitor,
  Calendar, CheckCircle2, XCircle, Eye, EyeOff`. Reuse the existing icon for a
  concept; don't introduce a second icon for the same meaning.
- Images: `public/` holds `logo.png` (1536w master), `logo-128.png`
  (128w UI derivative used by header/footer/sidebar/login) and `icons/`
  (PWA + Apple touch icons regenerated from the logo). Reference the smallest
  file that covers the display size — never raw `logo.png` in UI.
  Missing assets referenced in code are a known gap class — don't add new
  references without adding the file.
- Motion: `framer-motion` micro-interactions only — login `fadeAnim`
  `{opacity:0 y:20 → 1,0 / exit 0,-20 duration:0.28}` + `AnimatePresence mode="wait"`;
  create-wizard `stepVariants {x:±40 scale:0.98 duration:0.35}`;
  list items `opacity/y 0.25/0.2`; upload previews `opacity/scale 0.2`;
  `ThemeToggle` `motion rotate -90→0→90 duration:0.2` (binary
  `light ↔ dark` flip, `Sun`/`Moon` for the effective mode).
- **Motion rules for the dashboard.** Motion that runs on every navigation gets
  tiring fast, so: durations ≤ 0.25s, offsets ≤ 8px, and **no entrance
  animation on the page *and* on its cards** — pick one. The dashboard uses
  `dashboard/template.tsx` for the route transition (it remounts per navigation,
  which a layout would not), and leaves individual cards unanimated.
- **Shared-element highlights** — `Sidebar` (`layoutId="sidebar-nav-active"`) and
  `SettingMenu` (`layoutId="section-nav-active"`) each render **one**
  `motion.span` for the active entry, spring `{stiffness:420, damping:34}`, so
  the highlight slides. Ids must stay unique per tree: two navs sharing an id
  make one pill jump between them.
- **Reduced motion is mandatory.** Guard JS motion with `useReducedMotion()`
  (`transition={{duration:0}}`, or render the children bare) and CSS motion with
  `motion-reduce:` (`motion-reduce:animate-none`,
  `motion-reduce:active:scale-100`, `motion-reduce:transform-none`).
- Touch feedback: `active:scale-[0.97]` is on the `Button` base class, so new
  buttons inherit it; give links and cards `active:scale-[0.98|0.99]` with
  `motion-reduce:` to match.
- Map: `react-leaflet` + OSM `TileLayer https://{s}.tile.openstreetmap.org/…`,
  default `[35.6892,51.389]` (Tehran); marker icons from unpkg.
  (`LocationInput` — reuse it, don't re-init Leaflet elsewhere.)

## 7. States: hover, focus, loading, error, disabled

- Hover: always paired with `transition` / `transition-all` / `transition-colors`.
  Cards `hover:shadow-lg`, quick links `hover:scale-[1.01]`, nav underline expand,
  table rows highlight, icon buttons `hover:bg-*/10`. Never add hover without a
  transition class.
- Focus: text inputs/selects `focus:ring-2 focus:ring-ember-500 focus:outline-none`
  (shared fields and `.input-style`); `Button`
  `focus:ring-2 focus:ring-ember-500/50`; search
  `focus:ring-2 focus:ring-ember-500 focus:outline-none`. Keep one ring system
  per component; don't stack `outline-*` + `ring-*` on the same element.
- Loading: gate submit buttons on `isSubmitting` / `s.user.pending` with Persian
  labels ("لطفا صبر کنید..."، "در حال ورود..."، "در حال بررسی..."، "در حال دریافت...");
  route progress via `NextTopLoader` (already global — don't add spinners for
  route changes). OTP timer: `180s mm:ss` + track
  `w-full h-2 bg-neutral-200 dark:bg-neutral-700 rounded-full` + fill
  `h-full bg-ember-500 transition-all duration-1000` width%.
- Error: field `text-red-500 text-sm`; form-level via `toast.error`;
  `401` handling dispatches `logout()` + `setUser(null)` (`src/store/handleError.ts`)
  — don't swallow auth errors locally. Tables show empty-state rows, not error
  toasts, for zero results.
- Disabled: `disabled:opacity-50` (`Button`) / `disabled:opacity-60
  disabled:cursor-not-allowed` (`.btn-primary`) / pagination
  `disabled:opacity-40 disabled:cursor-not-allowed`. Always set `disabled`
  attribute alongside the classes.
- Theme toggle: `ThemeToggle` pattern
  `w-11 h-11 rounded-full … bg-white/20 dark:bg-white/10 backdrop-blur-md border border-white/30 hover:ring-1 hover:ring-ember-500 hover:scale-105 motion-reduce:hover:scale-100 active:scale-95 motion-reduce:active:scale-100`
  flipping `light ↔ dark` (provider default stays `system` so first paint
  follows the OS; the button reads the *effective* `resolvedTheme`, so it
  only ever shows `Sun w-5 h-5 text-yellow-300 / Moon w-5 h-5
  text-yellow-500 drop-shadow` for the current mode, and one tap pins the
  opposite explicit mode) with a Persian `aria-label`.

## 8. General consistency rules — things to avoid

1. No new axios instances, no hardcoded `Accept-Language`, no manual
   `Authorization` headers — extend `src/libs/axios.ts` (`baseURL =
   NEXT_PUBLIC_API_URL`, `withCredentials`, auto `POST /auth/refresh` on 401).
   Both tokens are HttpOnly cookies: JS never reads a token.
2. No ad-hoc auth state — use Redux `src/store/auth/` + `src/store/user/`.
3. No `PUT/PATCH` from the browser without checking backend CORS
   (allows `GET, POST, PUT, PATCH, DELETE` — `backend/src/main.ts:36-40`; de-facto
   routes use only `GET/POST/DELETE`, so check the route before adding `PUT/PATCH`).
4. No unknown DTO fields — backend `ValidationPipe` is `whitelist +
   forbidNonWhitelisted`; keep request bodies exact.
5. No hardcoded user-facing Persian/English strings outside forms — backend
   messages come from `nestjs-i18n`; frontend axios sends `Accept-Language: fa`.
6. No `bg-primary / text-primary / bg-bg-light / text-text-light` (undefined —
   see §1), no `bg-brand-* / bg-dashboard-* / bg-sage-*` (retired DS v2 — see §1 and
   `docs/04-frontend/ds-v3.md`; `bg-cream-*` is first-class). No `hover:bg-orato-*`
   typos. Grep before reusing a `text-*`/`bg-*` token you haven't seen defined.
7. No new radius/shadow vocab: `rounded-2xl / rounded-xl / rounded-lg /
   rounded-full` and `shadow-sm|md|lg|xl|2xl` only. No `rounded-3xl`, no raw
   `box-shadow`, no hex backgrounds outside the palette in §1. No `backdrop-blur`
   on cards (overlay scrims only).
8. No LTR-isms: search padding is `pl-4 pr-10` with icon `right-3` (physical
   `right-3` is the established search pattern; new absolute icons prefer logical
   `start-3/end-3`); password eye is `end-3`; sidebar is `right-0` + `border-l` +
   `translate-x-full`; close buttons `absolute end-3 top-3`. Mirror any new
   absolute icon with logical properties accordingly.
9. No missing `dark:` variant. If you write `bg-white`, `text-stone-*`, or
   `border-stone-*`, the `dark:` pair goes on the same line.
10. No new form-field styling — extend `forms/fields/*` + `features/*/schemas.ts`
    (`react-hook-form` + `zod`, `aria-required` only — never native `required`,
    so zod's Persian message is never preempted by the browser). No new
    data-fetching helpers — check `src/features/` + the Redux thunks in
    `src/store/<domain>/action.ts` first.
11. No new icon set, no emoji icons, no second icon for an existing concept.
12. No `clsx`/`classnames` for new code unless editing a file that already uses
    it — prefer existing `cn()` (`src/libs/utils.ts`), noting it is a plain
    join (no `twMerge`), so avoid conflicting utilities in one call.
13. Keep `ToastContainer rtl top-left colored`, `NextTopLoader #6f4a32`,
    `ThemeProvider attribute="class" system` exactly as in `src/app/layout.tsx`.
    Keep `<html lang="fa" dir="rtl">` + Vazirmatn + `suppressHydrationWarning`.
14. Verify with `cd frontend && npm run lint && npm run test && npm run build` (the same
    gate CI runs — see root `AGENTS.md`).
15. **Customer-facing surfaces are translated, the dashboard is not.** Everything a
    *visitor* sees — `/menu/[slug]` and its six themes, `components/orders/CartBar.tsx`,
    `/menu/[slug]/checkout`, `/orders`, `/order/track/[id]` — takes every visible string
    from `usePublicStrings()` (`src/features/i18n/public-strings-context.tsx`, dictionary in
    `src/features/i18n/public-strings.ts`, all four menu locales, `fa` is the verbatim source
    of truth), formats money/dates/numbers/statuses through the `*For` helpers
    (`formatPriceFor`, `formatNumberFor` in `src/libs/price.ts`; `orderStatusLabelFor`,
    `orderTypeLabelFor`, `formatDateTimeFor`, `formatRelativeFor` in
    `src/features/order/constants.ts`), never hardcodes `dir` (it comes from
    `languageDir(lang)`), and interpolates through `formatString`. The fa-pinned
    originals (`formatPrice`, `orderStatusLabel`, `formatFaDateTime`, …) stay exactly as
    they are because the dashboard is Persian by design — do not "unify" them. The
    language-switcher pills keep their native `languageLabel` on purpose. Never mount
    `PublicStringsProvider` inside the dashboard, and never let a dashboard page import
    from `src/features/i18n/`.

## 9. AI assistant (`/dashboard/assistant`)

Backend-landed: `POST /assistant/message` + `POST /assistant/execute`
(`backend/src/assistant/`), OpenAI-compatible proxy with 58 tools — 28 reads
and 30 writes (the full registry is `ASSISTANT_TOOL_IDS` /
`ASSISTANT_EXECUTABLE_TOOL_IDS` in `features/assistant/wire.ts`, mirroring
`ASSISTANT_TOOLS` in `backend/src/assistant/dto/execute-assistant.dto.ts`).
Clarification picks round-trip structured (`{ id, optionId }`), and stored
turns hydrate clarification/evidence/grounding/truncated on reload.
Wire types live in `features/assistant/wire.ts`; domain types in
`features/assistant/types.ts`. Read this before touching it — there is one assistant path, not two.

- `features/assistant/types.ts` — `AssistantMessage`, `AssistantReply`,
  `AssistantReport`, `ReportMetric`, `ReportRow`, `ProposedAction`,
  `AssistantTool`, `RecentReport`, `AssistantClarification`, `AssistantEvidence`,
  `AssistantGrounding`; pure view helpers live in `features/assistant/grounding.ts`
  (chips, evidence summaries, truncation classification). `ReportRow.share` is a bar width 0-100 and is
  always relative to the largest row of the same list, so the rows of one report
  share a unit. `ProposedAction` is what the owner confirms; the assistant never
  edits anything silently. It carries the server's `actionId`, `risk`,
  `expiresAt`, optional `confirmationText` (risk 3) and a `failed` status;
  `AssistantTurn.actionStatus` makes a reloaded applied/dismissed turn decided.
  `AssistantReport` carries `generatedAt` / `truncated` / `totalRows`.
  `AssistantMessage.demo` marks only opt-in offline replies (fabricated
  figures) with a «نسخه نمایشی» badge — never a default-build reply.
- `features/assistant/catalog.ts` — the tools rail, the empty-state chips and the
  recent reports. Every entry carries the `prompt` that routes back to it, so a
  click can never land on a different answer than the label promises.
- `features/assistant/engine.ts` — the offline fallback reply builder, gated by
  the build-time `NEXT_PUBLIC_ASSISTANT_DEMO` flag (off by default) and imported
  dynamically from the thunk only on that branch. Only 502/504 and a network
  failure can reach it, and only in a demo build — 404 and 503 never show fake
  figures (503 rejects with «دستیار روی این سرور فعال نیست»). Order of its
  branches matters: read-only intents (`کمفروش`, `موجودی`, خرید) are matched
  before the edit intents, because they also contain آیتم/سفارش.
- `store/assistant/action.ts` — `askAssistant` posts `{ prompt, history }`
  (history = prior turns as `{ role, text }`, never the in-flight turn). The
  failure decision is the pure `features/assistant/demo.ts`
  `classifyAssistantFailure`: only the opt-in flag falls back to the engine;
  503 rejects with «دستیار روی این سرور فعال نیست», and 404/502/504 stay
  retryable errors with a default build. `executeAssistant` builds its body
  with the pure `wire.ts` `buildExecuteBody` — `{ tool, args,
  confirmation: true, conversationId?, actionId, confirmationText? }` — and
  has no fallback. `risk` is client-only and never enters the body.
- `store/assistant/assistantSlice.ts` — conversation lives here and is **not** in
  the redux-persist whitelist (it resets on reload). Ids come from a state counter,
  not `Math.random()`, so the greeting renders identically on server and client.
  The greeting is `initialAssistantMessages()` from `demo.ts` (prose only — no
  fake report, no demo badge), not `engine.ts`. `actionFailed` keeps a transient
  execute failure on the card for a retry with the same `actionId`; a replayed
  response does not raise a second toast.
- `components/assistant/*` — chat column (a `@container`; see §5), tools rail/sheet,
  report card, action card, composer, clarification chips, grounded-source expanders,
  the truncation notice, and the dashboard spotlight. Below `lg` the
  tools surface is a horizontal chip row plus `AssistantToolsSheet` (bottom sheet);
  from `lg` the rail is `lg:w-80` (`hidden lg:block`, no `max-h` cap). Bubbles use `justify-start` / `justify-end` and
  rely on RTL rather than hard-coded left/right; they need `min-w-0` plus
  `break-words` or a long word widens the column. The report and action cards use
  `<h2>` because the page's single `<h1>` is the chat header.
- **Focused mobile chat (redesign §2–§4).** On `/dashboard/assistant` the shell
  hides the mobile tab bar (`shouldHideMobileTabBar` in `libs/shell.ts`) and its
  in-flow reserve (`dashboard/template.tsx`); the page is a
  `grid-rows-[auto_minmax(0,1fr)_auto]` shell bleeding past the mobile gutters
  (a card again from `md`). History is a `Modal` bottom sheet
  (`AssistantConversationList` is sheet content, fetched on mount), delete lives
  in the header options menu with the conversation name in the confirm, and
  Back closes sheet → menu → page (`features/assistant/mobile-chat.ts`, pure and
  spec'd). Only the transcript scrolls: it follows the tail only while near it
  (`isNearBottom`), else «رفتن به آخر گفتگو» appears; starters render inside an
  untouched transcript and follow-ups under the answer they came from
  (`followUpPrompts`: sales/stock business reports only — guide and unknown
  reports deliberately get none, never a generic detail prompt), merged into
  — never replacing — a draft. Assistant turns
  are full-width with no avatar/bubble; the report card
  (`features/assistant/report-view.ts`) owns Jalali period, money suffix
  (تومان, money labels only), zero/no-data/truncated states and the low-stock
  weekend caveat behind «جزئیات گزارش». A guide card (help/capability titles,
  or a message whose evidence is only help tools/documents) is the exception:
  single-column and compact, with no period line, no «جزئیات گزارش» expander
  and no real-data badge — the «مستند به دادهٔ واقعی» badge shows only for a
  business report/action with `verified` grounding backed by business
  evidence (`grounding.ts`). A late ask attaches only to its origin
  conversation (`pendingConversationId` in the slice); a network-quiet execute
  is «نامشخص» (`classifyExecuteFailure`, recover then retry same `actionId`).
- Accent: the assistant surface is **espresso-tinted stone** (dashboard neutral,
  §0.2), with espresso reserved for the send/confirm CTA and caramel for report
  highlights. The dashboard home hero is a flat `Card` and deliberately does
  *not* CTA the assistant, so no single action appears in two colours.

## 10. Web levels (A–D) + external references

The tokens in §§1–8 are shared, but levels A–D have different homes.
Do not merge them into one spec.

The tokens in §§1–8 are shared, but levels A–D have different homes.
Do not merge them into one spec.

- **(A) Owner dashboard (`src/app/dashboard/*`).** The default surface. Shell, nav,
  tables, forms, modals, charts and the assistant in §§3–9 are written against it
  (`src/app/dashboard/layout.tsx:140`, `src/app/dashboard/template.tsx`,
  `src/components/dashboard/*`, `src/store/ui/uiSlice.ts`). Persian-only; never mount
  `PublicStringsProvider` here and never import from `src/features/i18n/` (§8.15).
- **(B) Platform admin (reference only).** Lives in `admin/` per `admin/AGENTS.md`
  (Vite SPA, `src/libs/api.ts`). `frontend/src/app/dashboard/admin/*` was removed in
  `8ca92f7` and must not be recreated; the admin row in
  `docs/04-frontend/routing-and-structure.md` points at `admin/` for this reason.
- **(C) Customer surfaces (translated).** Same routes as ever (`src/app/menu/[slug]`
  SSR six themes, `CartBar`, checkout, `/orders`, `/order/track/[id]`,
  `/complaint/[token]`), but their
  dead DS v2 utilities were migrated to DS v3 in the close-out (`brand-*→ember-*`,
  `dashboard-800→ink/night/white`, `cream-50→sand-50`, `sage-300→stone-200`):
  the storefront now shares the espresso/caramel palette instead of rendering
  unstyled fallbacks. A full storefront re-art-direction is a separate product
  decision — this was a token migration, not a redesign. i18n rules unchanged:
  every visible string from `usePublicStrings()` (`fa` verbatim source), direction from
  `languageDir()`, money/numbers/statuses through the `*For` helpers,
  interpolation via `formatString`. Full rules stay in §8.15.
- **(D) Responsive mobile-web.** No separate mobile-web codebase — §5 is the spec:
  `md:` primary switch, no 2-col below `sm`, `flex-wrap` on control rows, sidebar
  desktop-only (`hidden md:block`, no overlay — the phone uses the bottom bar
  plus `/dashboard/more`), touch targets `≥ w-9 h-9`,
  shell `h-dvh` (`src/app/dashboard/layout.tsx:140,149`), 300px floor, `@container`/`@md:`
  inside the assistant, mandatory `motion-reduce:`.

### External references (inspiration only — not vendored, no new dependencies)

These kits validate the tokens above; they add no code. When a pattern is missing here,
copy this file's utilities (§§1–4), not the kit's CSS.

- **Untitled UI (Figma/React, RTL page + Next.js integration).** Reference for sidebar /
  table / modal / settings / login composition. Map to
  `src/components/dashboard/Sidebar.tsx`, tables §4, `ConfirmDialog` §4,
  `src/app/dashboard/settings/*` + `SettingMenu`, login `.input-style`.
- **Matte operational SaaS (Venu / BillQode Owner App / KwickView 8-layouts).**
  Reference for the flat shell itself (`src/app/dashboard/layout.tsx`, standard shell §3
  `rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6`):
  decision hierarchy over data completeness, 30-second Daily Pulse scan, one-scroll
  pulse, insights that act. See `docs/04-frontend/ds-v3.md` for the locked rationale.
- **shadcn/ui free kits (Obra / daisybee / Ultimate kit).** Reference for accessible
  table / form / dialog structure. Map to `src/components/forms/fields/*`, tables §4,
  `ConfirmDialog` §4; keep `react-hook-form` + `zod` wrappers, do not import kit components.
- **DineDesk POS.** Pattern reference for order-feed / cashier flows. Map to
  `src/app/dashboard/orders/page.tsx`, `src/app/dashboard/cash-registers/page.tsx`,
  `src/components/orders/*`; feed polling and `*For` formatting stay as in §8.15.
- **Cafe/espresso validation.** Espresso + cream + caramel confirms §0.2:
  espresso CTA (`src/components/Button.tsx`), cream/beige surfaces, dark-roast
  dashboard neutrals (`#241811 / #1a110c`) and caramel data accents.

## 11. Menu editor (`/dashboard/menus/[id]`) — mobile redesign

The edit page is a tabbed shell, not one long form: **محتوا** (default),
**ظاهر**, **زبان‌ها**, **تنظیمات** (`?tab=` on the same route, Back/Forward
restores the tab). There is no global save: each section saves only its own
fields (`POST /menu/update` partial bodies), the content tab writes
categories/items immediately through their own thunks, and the item/recipe
editors are full-page portal overlays (`MenuEditorShell`, focus-trapped,
footer as a layout member) whose back action is dirty-guarded. The wizard
(`/dashboard/menu/create`) keeps its modal + draft flow untouched and shares
only the field components.

- Dirty math per section lives in `features/menu/menu-editor-dirty.ts`
  (normalized comparisons: language order is meaningless, blank translation
  rows are not a change, an empty slug box means "keep"); the page seeds
  each form once per menu and re-seeds only when clean or exactly submitted.
- Content list (`components/menus/MenuContentList.tsx`): categories start
  collapsed, search (`libs/search-text.ts`: ي/ك, ZWNJ, digit scripts,
  tatweel) auto-opens matches, row body edits, «رسپی» is a text button,
  deletes live in ops menus and apply only after the server confirms.
- Item editor (`features/menu/forms/ItemEditor.tsx`): name → price
  (تومان) → موجود در منو → description → image (current vs replacement is
  stated, never an implicit delete — the wire has no remove-image action) →
  translations accordion → station under «تنظیمات بیشتر».
- Recipe (`features/inventory/forms/RecipeForm.tsx` + `recipe-units.ts`):
  only same-family units are selectable (backend rejects cross-family with
  `inventory.unit_mismatch`); a legacy incompatible row keeps its quantity,
  shows the row error, and blocks the save; an unchanged recipe cannot be
  re-saved (no duplicate version); a network-quiet save is «نامشخص» and
  re-reads instead of retrying. Registered cost is the versions snapshot
  (`totalCostAtSave`), never the live FIFO estimate.
- Appearance preview is the dashboard-side `MenuAppearancePreview` with
  `showOrderAction={false}` and a «پیش‌نمایش تغییرات ثبت‌نشده» badge while
  dirty; the header «منوی عمومی» always opens the server slug. Bulk
  translation (`TranslateMenuCard`) is a direct write of empty fields on
  the server, so it confirms before run and is disabled while the
  languages/settings sections hold unsaved edits.
