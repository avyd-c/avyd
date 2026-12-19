# مسیرها و ساختار فرانت‌اند

<div dir="rtl">

## درخت مسیرها (`frontend/src/app/`)

| مسیر | توضیح |
| --- | --- |
| `/` | صفحهٔ اصلی (بازاریابی) |
| `/login`, `/register` | احراز هویت — ثبت‌نام همان مسیر ورود است (شماره + کد پیامکی؛ شمارهٔ جدید در `POST /auth/login-with-otp` ساخته می‌شود) و `/register` به `/login` redirect می‌شود |
| `/menu/[slug]` | منوی عمومی |
| `/menu/[slug]/checkout` | تسویه حساب |
| `/order/track/[id]` | پیگیری سفارش |
| `/order/payment/callback` | بازگشت از درگاه پرداخت سفارش (تأیید verify) |
| `/order/payment/result` | نتیجهٔ پرداخت آنلاین سفارش |
| `/complaint/[token]` | مشاهدهٔ عمومی وضعیت و پاسخ شکایت |
| `/orders` | تاریخچهٔ سفارش‌های مشتری |
| `/dashboard` | داشبورد owner |
| `/dashboard/menus`, `/dashboard/menus/[id]`, `/dashboard/menu/create` | مدیریت منو |
| `/dashboard/orders` | مدیریت سفارش |
| `/dashboard/inventory`, `/dashboard/inventory/[id]` | انبار |
| `/dashboard/recipes` | رسپه |
| `/dashboard/reports` | گزارش‌ها و تحلیل بازه‌ای |
| `/dashboard/analytics` | redirect سروری به `/dashboard/reports` |
| `/dashboard/assistant` | دستیار |
| `/dashboard/cash-registers` | صندوق |
| `/dashboard/employees` | کارکنان |
| `/dashboard/shifts`, `/dashboard/my-shift` | شیفت |
| `/dashboard/media` | کتابخانهٔ رسانه (issue #120) |
| `/dashboard/settings/*` | تنظیمات (profile, security, appearance, language, notifications, billing) |
| `/dashboard/admin/*` (حذف‌شده در `8ca92f7`) | پنل پلتفرم فقط در `admin/` است (مرجع: `admin/AGENTS.md`) — بازسازی نکنید |
| `/employee/login` | ورود کارمند |
| `/about`, `/features`, `/pricing`, `/demo`, `/terms`, `/contact` | صفحات بازاریابی |

## محافظت مسیر

- `src/hooks/Auth.ts` ← `src/app/dashboard/layout.tsx` (client-side).
- Authorization سمت سرور انجام می‌شود (بدون middleware.ts).

## ساختار `src/`

```
src/
├── app/          # صفحات (App Router)
├── components/   # کامپوننت‌های مشترک
├── features/     # منطق دامنه‌ای (order, inventory, ...)
├── store/        # Redux slices + actions
├── libs/         # axios, toast, price, ...
├── types/        # ApiResponse<T>, ...
└── hooks/
```

## لایهٔ HTTP

- فقط `src/libs/axios.ts` — `baseURL = NEXT_PUBLIC_API_URL`, `withCredentials: true`.
- refresh تک‌پروازه روی 401.

## سطوح مشتری (C) — تم و ترجمه (خلاصه؛ جزئیات در `frontend/AGENTS.md` §8.15 و §10)

| موضوع | فایل‌ها |
| --- | --- |
| شش تم (`classic`/`midnight`/`garden`/`ocean`/`blossom`/`sunset`) + رنگ و سبک کارت | `src/features/menu/themes.ts`، `src/features/menu/appearance.ts` + `src/components/menus/themes/PublicMenuRenderer.tsx` (رندر یکپارچه: `MenuThemeView.tsx` + `theme-specs.ts`) |
| سبد و سفارش مشتری | `src/components/orders/CartBar.tsx`، `src/app/menu/[slug]/checkout`، `src/app/orders/page.tsx`، `src/app/order/track/[id]/page.tsx` |
| رشته‌ها و جهت | `usePublicStrings()` در `src/features/i18n/public-strings-context.tsx`، دیکشنری `src/features/i18n/public-strings.ts` (`formatString`)، جهت از `languageDir()` در `src/features/menu/languages.ts` |
| مبلغ/تاریخ/وضعیت | `formatPriceFor`/`formatNumberFor` در `src/libs/price.ts` + `orderStatusLabelFor`/`orderTypeLabelFor`/`formatDateTimeFor`/`formatRelativeFor` در `src/features/order/constants.ts` |

داشبورد فارسی-only است: `PublicStringsProvider` هرگز در داشبورد مانت نمی‌شود.

## وب موبایل (D) و ادمین (B) — فقط ارجاع

- وب موبایل کدبیس جدا ندارد؛ spec همان §5 مرجع قطعی است (`md:` سوییچ اصلی، بدون ۲ستونه زیر `sm`، `flex-wrap`، دراور `md:hidden` با اوِرلی و بستن خودکار، لمس `w-9 h-9` به بالا، `h-dvh`، کف `300px`). پیاده‌سازی: `src/components/dashboard/Sidebar.tsx` + `src/app/dashboard/layout.tsx`.
- ادمین پلتفرم فقط در `admin/` است (مرجع: `admin/AGENTS.md`)؛ ردیف حذف‌شدهٔ جدول بالا را بازسازی نکنید.

## به‌روزرسانی

- صفحهٔ جدید → این جدول + `state-management.md`

</div>
