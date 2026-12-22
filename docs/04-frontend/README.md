# 04 — فرانت‌اند

<div dir="rtl">

`frontend/` — Next.js 16 (App Router) + Tailwind 4 + Redux Toolkit. مسیر نسبی
`@/*` → `src/*`.

| سند | چه چیزی را پوشش می‌دهد |
| --- | --- |
| [`routing-and-structure.md`](./routing-and-structure.md) | درخت مسیرها، محافظت، ساختار `src`، لایهٔ HTTP |
| [`state-management.md`](./state-management.md) | Redux Toolkit، thunkها، sliceها، persist |
| [`forms.md`](./forms.md) | react-hook-form + zod + فیلدها |
| [`i18n.md`](./i18n.md) | تصمیم i18n فرانت‌اند + فونداسیون (#129) |
| [`design-system.md`](./design-system.md) | خلاصهٔ سطوح وب A تا D + مرجع‌های DS v2 (جزئیات در §10 مرجع قطعی) |

---

## پیش از نوشتن هر UI جدید

1. [`../../frontend/AGENTS.md`](../../frontend/AGENTS.md) — **مرجع قطعی
   طراحی**: پالت، مقیاس تایپ، فاصله‌گذاری، مشخصات `Button`/`Card`/`Table`/`Modal`،
   قواعد responsive و state. این سند فقط خلاصهٔ آن است.
2. [`../../.opencode/docs/CONVENTIONS-frontend.md`](../../.opencode/docs/CONVENTIONS-frontend.md) — قواعد تأییدشده.
3. مرجع پیاده‌سازی: `src/features/inventory/` + `src/app/dashboard/inventory/page.tsx`.

> ⚠️ **تست فرانت‌اند: `vitest` فقط برای هلپرهای خالص** — هم‌مکان `*.spec.ts`
> (`npm test` یعنی `vitest run`). کامپوننت/DOM تست نمی‌شود. دروازه
> `npm run lint && npm run test && npm run build` است.

---

## چهار قاعده‌ای که بیشتر از همه شکسته می‌شود

| قاعده | چرا |
| --- | --- |
| **فقط `src/libs/axios.ts`** — هیچ کلاینت دیگری نسازید | refresh تک‌پروازه و `withCredentials` فقط اینجا هست |
| **وضعیت سرور در Redux، نه React Query** | `@tanstack/react-query` وابستگی نیست و نباید اضافه شود؛ `QueryClientProvider`ای وجود ندارد |
| **هر رنگ `dark:` دارد** | حالت تاریک اجباری است با `next-themes` `attribute="class"` |
| **RTL سراسری** | `<html lang="fa" dir="rtl">` — فاصلهٔ آیکون با `pl-`/`pr-` آینه‌ای است (آیکون جست‌وجو `right-3`، چشم پسورد `left-3`، سایدبار `right-0`)، نه `ps-`/`pe-` |

---

## نقشهٔ سریع فایل‌ها

| کار | فایل |
| --- | --- |
| کلاینت HTTP | `src/libs/axios.ts` |
| تایپ پوشش | `src/types/api.ts` (`ApiResponse<T>`) |
| محافظت مسیر | `src/hooks/Auth.ts` ← `src/app/dashboard/layout.tsx` |
| خطاها | `src/store/handleError.ts` |
| آداپتور صدا | `src/libs/toast.ts` |
| ساخت URL تصویر | `src/libs/menu-image.ts` |

</div>
