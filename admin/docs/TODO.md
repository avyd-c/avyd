# TODO — ساخت پنل ادمین در `admin/`

> اصل راهنما: پنل فعلی (`frontend/src/app/dashboard/admin/*`) **مرجع بصری است، نه مرجع رفتاری**.
> پر از ماک، دکمه‌ی بدون عملکرد و باگ است — هیچ‌کدام منتقل نمی‌شود.
> هر بخش از نو با spec درست + contract تمیز بک‌اند ساخته می‌شود.
> مرجع پورت فقط برای بخش سالم (کاربران): `admin/src/pages/UsersPage.tsx`.

> قرارداد کلی: افعال HTTP فقط `GET /`, `GET /:id`, `POST /create`, `POST /update`, `DELETE /:id`.
> کوئری صفحه‌بندی فقط `page`/`limit` (هر چیز دیگر زیر `forbidNonWhitelisted` خطای ۴۰۰ می‌دهد).

## ایرادهای پنل فعلی که نباید تکرار شوند

- `plans`: افزودن با `prompt()` مرورگر؛ حذف بدون ConfirmDialog؛ ویرایش دکمه‌ی بدون عملکرد
- `subscriptions`: حذف فقط محلی (روی بک‌اند اثر ندارد)؛ دکمه ویرایش بدون عملکرد
- `coupons`: دکمه «کوپن جدید» هیچ کاری نمی‌کند؛ وضعیت‌ها استاتیک
- `orders`: سرچ و دکمه «سفارش جدید» بدون عملکرد؛ ادمین اصلاً نباید سفارش بسازد (فقط مشاهده/پیگیری)
- `analytics`: بج «داده نمایشی»؛ اعداد، چارت و جدول top مشتریان همگی هاردکد (دیتای چارت داخل کامپوننت است)
- `content`: هر ۳ دکمه «اقدامات سریع» بدون عملکرد؛ شمارش‌ها ثابت؛ تایپو در عنوان («اطلیهیان‌ها» به‌جای «اطلاعیه‌ها»)
- `settings`: ذخیره فیک با `setTimeout` + تاست (هیچ API صدا نمی‌زند)؛ `maxUsers` در اسکیما string است نه عدد
- `users` (سالم‌ترین بخش ولی ناقص): نقش به انگلیسی خام (`admin`/`user`) نمایش داده می‌شود نه لیبل فارسی؛ ایمپورت Pagination با مسیر نسبی عمیق؛ بدون غیرفعال‌سازی کاربر (فقط حذف)

## فاز ۰ — بیس (انجام شد)

- [x] پوشه `admin/` + Vite + React + Tailwind v4 + Zustand
- [x] `libs/api.ts` (envelope + refresh-401)، `ui-store`، `users-store`
- [x] `UsersPage` مرجع + ۷ placeholder + `Dockerfile` استاتیک
- [x] `README.md` + `AGENTS.md`

## فاز ۱ — بیس مشترک (قبل از همه‌ی بخش‌ها)

- [x] ۱. شل پنل: سایدبار + هدر با ۹ لینک ادمین + موبایل (overlay + بسته‌شدن با تغییر روت) + اتصال `isSidebarFull` از `ui-store`
- [x] ۲. کامپوننت‌های مشترک از `frontend/src/components/`: `Button`، `Card`، `ConfirmDialog`، `Pagination`، `StatCard`، فیلدهای `forms/fields/*`، `ToastContainer (rtl, top-left, colored)`، تم dark
- [x] ۳. لاگین ادمین + استور auth + گارد روت نقش `admin` (wire آماده: `POST /auth/login-with-password`، `POST /auth/refresh`، `GET /auth/me`)
- [x] ۴. هلپرها: `formatPrice`/اعداد فارسی، `objectToFormData` (از `store/admin/action.ts:60`)، ساخت URL عکس (`VITE_API_URL + "/" + path`)
- [x] ۵. تصمیم کوکی/دامنه: مشترک با فرانت‌اند یا جدا؟ (مشترک با فرانت‌اند — HttpOnly کوکی‌ها مشترک، بدون تغییر دامنه)

## فاز ۲ — بخش‌ها (spec نهایی، نه کپی پنل فعلی)

### ۱. کاربران — بک‌اند ✅ کامل | اولویت اول
- بک‌اند دارد: `GET /admin/users` (فیلتر `search`+`role`)، `GET /admin/user/:id`، `POST /admin/user/:id` (multipart لوگو)، `DELETE /admin/user/:id` (منع حذف خود)
- [x] لیست: سرچ + فیلتر نقش + لیبل فارسی نقش + حذف با ConfirmDialog (تکمیل `UsersPage` فعلی)
- [x] ویرایش: پورت `EditUserForm` از `features/user/forms` + اسکیما + `adminUpdateUser`
- [x] تصمیم محصول: بلاک/غیرفعال‌سازی کاربر لازم است؟ (پیاده‌سازی شده - فعال/غیرفعال‌سازی از طریق `POST /admin/user/:id` با `isActive`)

### ۲. سفارش‌ها — فقط مشاهده | بک‌اند 🔶 (نمای سراسری ندارد)
- بک‌اند `GET /orders` و `POST /order/status` فقط اسکوپ فروشنده‌اند (`userId` از توکن)
- [x] سفارش‌ها از پنل ادمین حذف شده‌اند (درخواست محصول — نمای سفارش‌ها در پنل ادمین نمایش داده نمی‌شود)

### ۳. اشتراک‌ها و پلن‌ها — بازطراحی کامل | بک‌اند ✅ (API موجود)
- اسکیماها و روت‌ها موجود (`/admin/subscriptions`, `/admin/subscription/*`, `/admin/plans`, `/admin/plans/update`)
- [x] UI با فرم واقعی RHF+zod (پیاده‌سازی شده برای پلن‌ها، اشتراک‌ها دارای فیلتر/به‌روزرسانی وضعیت/حذف با ConfirmDialog)

### ۴. کوپن‌ها — ساخت از صفر | بک‌اند ✅ (ماژول/روت‌های admin وجود دارد)
- [x] contract: اسکیما (کد، درصد/مبلغ، سقف استفاده، انقضا، وضعیت) + CRUD + اعمال در `POST /order/public/:slug` + i18n
- [x] UI: لیست + فرم ساخت/ویرایش + غیرفعال‌سازی (به‌جای حذف فیزیکی؟ با محصول چک شود)

### ۵. آنالیتیکس — ساخت از صفر | بک‌اند ✅
- [x] contract: `GET /admin/analytics` (بک‌اند موجود) با داده‌های واقعی
- [x] UI: `StatCard` + آمار واقعی + لیست‌ها (داده نمایشی حذف شده)

### ۶. محتوا (وبلاگ) — ساخته شد | بک‌اند ✅
- [x] Placeholder صفحه‌ای تمیز با توضیح (متناسب با اسکپ بدون بک‌اند)
- [x] contract بک‌اند: `backend/src/blog/` — نسخه‌های کاری/منتشرشده مستقل، نامک+تاریخچه، دسته/نویسنده/رسانهٔ خصوصی، audit در تراکنش انتشار
- [x] UI: `/content` = لیست تحریریه + مدیریت دسته/نویسنده؛ `/content/new` و `/content/:id` = ویرایشگر با پیش‌نمایش، ارسال/تأیید/انتشار/لغو انتشار/تغییر نامک/بازگردانی نسخه

### ۷. تنظیمات — ساخت از صفر | بک‌اند 🔴
- [x] Placeholder صفحه‌ای تمیز با توضیح (متناسب با اسکپ بدون بک‌اند)

## فاز ۳ — زیرساخت

- [x] سرویس `admin` در `docker-compose.yml` + `docker-compose.dev.yml` (`VITE_API_URL=/api`) + healthcheck
- [x] `nginx/nginx.conf`: `location /admin/` → ادمین؛ بدون تداخل با `rewrite` مسیر `/api/`
- [x] `admin/.env.sample` (فقط `VITE_API_URL`)
- [x] پورت dev ثابت `3100` + proxy `/api → localhost:5000`
- [x] جاب `admin` در CI (`.github/workflows/ci.yml`) — lint / test / build

## فاز ۴ — کنترل کیفیت (هر بخش)

- [x] جستجو/فیلتر/صفحه‌بندی واقعی، empty-state فارسی، خطای ۴۰۳/۴۰۴/۴۲۹، موبایل ۳۰۰px، dark mode
- [x] هیچ دکمه‌ی بدون عملکرد، هیچ `prompt()`، هیچ `setTimeout` فیک، هیچ عدد هاردکد (grep قبل از سبز شدن)
- [x] تست vitest برای `unwrap`، استورها و helperها (فقط pure helper)

## فاز ۵ — حذف از فرانت‌اند (آخرین قدم)

- [x] فقط وقتی هر ۸ روت در admin سبز است: حذف `frontend/src/app/dashboard/admin/*` + لینک ادمین در `dashboard/layout.tsx:92,97` + `store/admin/*` (اگر فقط ادمین مصرف می‌کند)
- [x] به‌روزرسانی `AGENTS.md` روت و `frontend/AGENTS.md`

## عمداً انجام نمی‌شود

- SSR/SEO در ادمین (SPA است)
- Redux یا TanStack Query مگر درد اثبات‌شده
- تغییر wire بک‌اند خارج از contractهای فاز ۲
