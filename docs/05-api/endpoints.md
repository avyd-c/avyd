# Endpointها

<div dir="rtl">

جدول کامل مسیرها، استخراج‌شده از **۱۸ کنترلر** در `backend/src/**/*.controller.ts`.
آخرین بازبینی: **۲۰۲۶-۱۰-۲۷**.

> ⚠️ **این جدول عقب است.** کد امروز **۱۳۸ مسیر در ۲۴ کنترلر** دارد و مسیرهای
> `audit`, `complaint`, `ratings`, `recommendations` در این سند نیستند.
> `reports` در بازطراحی داشبورد (۲۰۲۶-۱۲) اضافه شد، ولی جدول همچنان کامل نیست.
> مرجع نهایی خود کنترلرهاست؛ پیش از اتکا، جدول را بازسازی کنید
> ([`../08-reference/known-gaps.md`](../08-reference/known-gaps.md)).

> بخش `subscription` در ۲۰۲۶-۱۲-۰۱ با کنترلر همگام شد (تاریخچه/لغو/تمدید و
> دوره‌های ۱/۶/۱۲ ماهه).

> این فایل پیش از این بازبینی چند مسیر را اشتباه می‌آورد — بلوک `inventory`/`recipe` مسیرهایی
> داشت که هرگز وجود نداشته‌اند، و `admin` فقط ۱ مسیر از ۱۷ مسیر را می‌آورد. اکنون از خود
> کنترلرها بازسازی شده است. مرجع نهایی همیشه کد است.

## نکاتی که پیش از استفاده باید بدانید

- **هیچ پیشوند سراسری وجود ندارد** — `grep -rn setGlobalPrefix backend/src` صفر نتیجه دارد.
  مسیرهای این جدول دقیقاً همان‌هایی هستند که Fastify می‌بیند. از بیرون، Nginx پیشوند `/api` را
  حذف می‌کند: `/api/menu` → `/menu` (`nginx/nginx.conf`).
- **هر پاسخ پوشیده است** — `{ success, data, message, statusCode }`، بدون استثنا.
  جزئیات در [`response-contract.md`](./response-contract.md).
- **محدودیت نرخ opt-in است.** گارد سراسری `ThrottlerSkipGuard` هر مسیری را که `@Throttle` **یا**
  `@UseGuards(ThrottlerGuard)` نداشته باشد نادیده می‌گیرد (`backend/src/app.module.ts:94`).
  ستون «محدودیت» فقط جایی پر شده که واقعاً فعال است؛ «—» یعنی عملاً بی‌محدودیت.
- **ستون گارد:** `JWT` = `JwtAuthGuard` + `RolesGuard`. اگر `@Roles(...)` وجود داشته باشد،
  نقش‌ها ذکر شده‌اند. **عمومی** = هیچ گارد احراز هویتی ندارد.
- تنها مسیر غیر-۲۰۰: `POST /push/subscribe` → **۲۰۱** (`push/controller/push.controller.ts:43`).

---

## `app` — healthcheck

| مسیر | متد | گارد | یادداشت |
| --- | --- | --- | --- |
| `/` | GET | عمومی | healthcheck استک؛ پاسخ پوشیده، بدون گارد و بدون throttle (`app.controller.ts:8`) |

## `auth` — `/auth`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/auth/login-with-password` | POST | عمومی | پیش‌فرض ۵/دقیقه |
| `/auth/employee-login` | POST | عمومی | ۵/دقیقه |
| `/auth/send-otp` | POST | عمومی | ۶/۳دقیقه |
| `/auth/login-with-otp` | POST | عمومی | ۶/۳دقیقه |
| `/auth/refresh` | POST | عمومی (کوکی) | ۲۰/دقیقه |
| `/auth/me` | GET | JWT | — |
| `/auth/set-password` | POST | JWT | — |
| `/auth/forgot-password` | POST | عمومی | ۶/۳دقیقه |
| `/auth/logout` | POST | JWT | — |
| `/auth/sessions` | GET | JWT | — |
| `/auth/logout-all` | POST | JWT | — |

> `login`، `verify-otp` و `resend-otp` **وجود ندارند**. ورود دو مسیر جداست
> (`login-with-password` / `login-with-otp`) و OTP همان‌جا بررسی می‌شود؛ ارسال دوباره با
> `POST /auth/send-otp` است. ورود کارمند هم از `auth` است، نه `employee`.

## `user` — `/user`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/user/check-phone` | POST | عمومی | ۳/دقیقه |
| `/user/me` | GET | JWT | — |
| `/user/update` | POST | JWT | ۲۰/دقیقه |
| `/user/verify-email` | POST | JWT | ۲۰/دقیقه |
| `/user/verify-phonenumber` | POST | JWT | ۲۰/دقیقه |

> نام‌ها دقیقاً همین‌اند: `verify-phonenumber` (بدون خط تیره) و `update` (نه `profile`).

## `menu` — `/menu`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/menu/public/:slug` | GET | عمومی | ۶۰/دقیقه |
| `/menu` | GET | JWT | — |
| `/menu/:id` | GET | JWT | — |
| `/menu/create` | POST | JWT | ۳۰/دقیقه |
| `/menu/update` | POST | JWT | ۳۰/دقیقه |
| `/menu/:id` | DELETE | JWT | ۳۰/دقیقه |
| `/menu/translate` | POST | JWT | ۲۰/دقیقه |
| `/menu/translate-menu` | POST | JWT | ۴/دقیقه |

## `category` — `/category`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/category/create` | POST | JWT | ۳۰/دقیقه |
| `/category/update` | POST | JWT | ۳۰/دقیقه |
| `/category/:id` | DELETE | JWT | ۳۰/دقیقه |

## `item` — `/item`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/item/create` | POST | JWT | ۳۰/دقیقه |
| `/item/update` | POST | JWT | ۳۰/دقیقه |
| `/item/:id` | DELETE | JWT | ۳۰/دقیقه |

> در `menu`/`category`/`item` هیچ `@Roles` وجود ندارد؛ محدوده‌سازی مالکیت در سرویس انجام
> می‌شود، نه با نقش. یک توکن معتبرِ هر نقشی از گارد رد می‌شود.

## `order` — `/order` (سفارش تک)

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/order/public/:slug` | POST | عمومی | ۶۰/دقیقه |
| `/order/public/cancel` | POST | عمومی | ۶۰/دقیقه |
| `/order/public/track/:id` | GET | عمومی | ۶۰/دقیقه |
| `/order/create` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/order/:id` | GET | JWT | — |
| `/order/status` | POST | JWT | ۳۰/دقیقه |

## `orders` — `/orders` (مجموعه)

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/orders` | GET | JWT | — |
| `/orders/summary` | GET | JWT | — |
| `/orders/trend` | GET | JWT | — |
| `/orders/feed` | GET | JWT | ۶۰/دقیقه |

> ⚠️ **دو کنترلر جدا هستند:** خواندن یک سفارش `GET /order/:id` است (مفرد) و
> `/orders/:id` **وجود ندارد** — درخواست به آن ۴۰۴ می‌دهد. مجموعه `/orders`، و
> فید اپ همان `GET /orders/feed` است.
> قرارداد کامل فید (کِرسر ادامه، `hasMore`، قانون watermark): [`contract.md`](./contract.md).

## `inventory` — `/inventory`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/inventory/items` | GET | JWT | — |
| `/inventory/item/:id` | GET | JWT | — |
| `/inventory/item/create` | POST | JWT | ۶۰/دقیقه |
| `/inventory/item/update` | POST | JWT | ۶۰/دقیقه |
| `/inventory/item/:id` | DELETE | JWT | ۶۰/دقیقه |
| `/inventory/stock-in` | POST | JWT | ۶۰/دقیقه |
| `/inventory/consume` | POST | JWT | ۶۰/دقیقه |
| `/inventory/adjust` | POST | JWT | ۶۰/دقیقه |
| `/inventory/transactions` | GET | JWT | — |
| `/inventory/valuation` | GET | JWT | — |
| `/inventory/low-stock` | GET | JWT | — |
| `/inventory/expiring` | GET | JWT | — |

> `GET/POST /inventory` و `POST/DELETE /inventory/:id` **وجود ندارند**؛ همهٔ مسیرها زیر
> `item(s)` یا فعل‌های صریح (`stock-in`, `consume`, `adjust`) هستند.
> **ورود/خروج CSV هم پیاده نشده** — `/inventory/import` و `/inventory/export` وجود ندارند
> (issue #32).

## `recipe` — `/recipe`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/recipe/upsert` | POST | JWT | ۶۰/دقیقه |
| `/recipe/menu-item/:menuItemId` | GET | JWT | — |
| `/recipe/menu-item/:menuItemId/cost` | GET | JWT | — |
| `/recipe/menu-item/:menuItemId/versions` | GET | JWT | — |
| `/recipe/sale-consume` | POST | JWT | ۶۰/دقیقه |
| `/recipe/menu-item/:menuItemId` | DELETE | JWT | ۶۰/دقیقه |

> کلید رسپه **`menuItemId`** است، نه id رسپه. نوشتن یک مسیر است (`upsert`)، نه create/update جدا.

## `media` — `/media`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/media` | GET | JWT | — |
| `/media/stats` | GET | JWT | — |
| `/media/:id` | GET | JWT | — |
| `/media/create` | POST | JWT | ۳۰/دقیقه |
| `/media/update` | POST | JWT | ۳۰/دقیقه |
| `/media/:id` | DELETE | JWT | ۳۰/دقیقه |
| `/media/delete-many` | POST | JWT | ۱۰/دقیقه |

> آپلود سقف واقعی ۵ مگابایت دارد (`MAX_UPLOAD_BYTES` + `limits.fileSize`) و
> بیشتر از آن ۴۱۳ با کلید `upload.too_large` است. سهمیهٔ فضا از پلن
> (`storageBytes`: رایگان ۱۰۰MB، پلاس ۱GB، پرو نامحدود) با fallback به
> `MEDIA_MAX_BYTES_PER_OWNER` اعمال می‌شود. `GET /media/stats` علاوه بر
> `count` و `bytes`، همین سقف را در `limitBytes` برمی‌گرداند (`null` یعنی
> نامحدود و `0` یعنی فضا در پلن نیست) تا نوار مصرف کتابخانه همان عددی را
> نشان دهد که گیت آپلود اعمال می‌کند. حذف دسته‌جمعی `POST /media/delete-many`
> بدنهٔ `{ ids }` با ۱ تا ۵۰ شناسه می‌گیرد و «همه یا هیچ» است: شناسهٔ
> ناشناخته یا متعلق به کسب‌وکار دیگر پیش از هر چیز ۴۰۴ می‌دهد (نه ۴۰۳، تا
> وجود شناسه لو نرود) و اگر یکی از فایل‌ها در منو/آیتم/دسته/لوگو استفاده
> شده باشد ۴۰۹ می‌دهد؛ در هر دو حالت هیچ‌کدام حذف نمی‌شود. خواندن فایل‌ها با
> `Cache-Control: public, max-age=31536000, immutable` کش می‌شود.

## `assistant` — `/assistant`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/assistant/message` | POST | JWT · owner/admin | ۲۰/دقیقه |
| `/assistant/execute` | POST | JWT · owner/admin | ۱۰/دقیقه |
| `/assistant/conversations` | GET | JWT · owner/admin | — |
| `/assistant/conversations` | POST | JWT · owner/admin | ۲۰/دقیقه |
| `/assistant/conversations/:id` | GET | JWT · owner/admin | — |
| `/assistant/conversations/:id` | DELETE | JWT · owner/admin | ۲۰/دقیقه |

## `employee` — `/employee`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/employee` | GET | JWT — `user`, `admin` | — |
| `/employee/:id` | GET | JWT — `user`, `admin` | — |
| `/employee/create` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/employee/update` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/employee/:id` | DELETE | JWT — `user`, `admin` | ۶۰/دقیقه |

## `cash-register` — `/cash-register`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/cash-register` | GET | JWT — `user`, `admin` | — |
| `/cash-register/create` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/cash-register/update` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/cash-register/:id` | DELETE | JWT — `user`, `admin` | ۶۰/دقیقه |

## `shift` — `/shift`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/shift/clock-in` | POST | JWT | ۶۰/دقیقه |
| `/shift/clock-out` | POST | JWT | ۶۰/دقیقه |
| `/shift/open` | GET | JWT | — |
| `/shift` | GET | JWT — `user`, `admin` | — |
| `/shift/performance` | GET | JWT — `user`, `admin` | — |
| `/shift/report` | GET | JWT — `user`, `admin` | — |
| `/shift/:id` | GET | JWT — `user`, `admin` | — |

> شیفت create/update جدا ندارد: شیفت با `clock-in` باز و با `clock-out` بسته می‌شود.

> ⚠️ خانوادهٔ `employee`/`cash-register`/`shift` (به‌جز `clock-in`/`clock-out`/`open`) با
> `@Roles('user', 'admin')` محافظت می‌شود — توکن یک **کارمند** ۴۰۳ می‌گیرد.

## `push` — `/push`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/push/vapid-key` | GET | عمومی | ۶۰/دقیقه |
| `/push/subscribe` | POST | JWT | ۳۰/دقیقه — پاسخ **۲۰۱** |
| `/push/subscription/:id` | DELETE | JWT | ۳۰/دقیقه |

## `subscription` — `/subscription`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/subscription/plans` | GET | عمومی | ۶۰/دقیقه |
| `/subscription/me` | GET | JWT | — |
| `/subscription/purchase` | POST | JWT | ۲۰/دقیقه |
| `/subscription/verify` | POST | JWT | ۲۰/دقیقه |
| `/subscription/discount/validate` | POST | JWT | ۳۰/دقیقه |
| `/subscription/history` | GET | JWT | ۶۰/دقیقه |
| `/subscription/cancel` | POST | JWT | ۲۰/دقیقه |
| `/subscription/renew` | POST | JWT | ۲۰/دقیقه |

## `admin` — `/admin`

همه با `@Roles('admin')` و `JwtAuthGuard + RolesGuard`. «۲۰/دقیقه» یعنی آن مسیر
`ThrottlerGuard` هم دارد.

| مسیر | متد | محدودیت |
| --- | --- | --- |
| `/admin/users` | GET | — |
| `/admin/user/:id` | GET | — |
| `/admin/user/:id` | POST | ۲۰/دقیقه |
| `/admin/user/:id` | DELETE | ۲۰/دقیقه |
| `/admin/plans` | GET | — |
| `/admin/plans/update` | POST | ۲۰/دقیقه |
| `/admin/orders` | GET | — |
| `/admin/order/:id` | GET | — |
| `/admin/analytics` | GET | — |
| `/admin/discounts` | GET | — |
| `/admin/discount/:id` | GET | — |
| `/admin/discount/create` | POST | ۲۰/دقیقه |
| `/admin/discount/update` | POST | ۲۰/دقیقه |
| `/admin/discount/:id` | DELETE | ۲۰/دقیقه |
| `/admin/subscriptions` | GET | — |
| `/admin/subscription/update` | POST | ۲۰/دقیقه |
| `/admin/subscription/:id` | DELETE | ۲۰/دقیقه |

> ⚠️ فهرست کاربران **جمع** است (`/admin/users`) ولی دسترسی به یک کاربر **مفرد**
> (`/admin/user/:id`). `/admin/users/:id` وجود ندارد.

## `upload`

مسیر مستقل ندارد: توسط دکوراتور `@UploadForm` روی همان endpointهای مربوطه مدیریت می‌شود
(مثلاً `POST /user/update` و `POST /media/create`). فایل‌ها از `/uploads/` سرو می‌شوند.

## `reports` — `/reports`

| مسیر | متد | گارد | یادداشت |
| --- | --- | --- | --- |
| `/reports/overview` | GET | JWT | فقط‌خواندنی؛ `from`/`to` اختیاری (ISO)، `include` اختیاری با مقادیر `sales,inventory,shifts,ratings,breakdowns,ratingsSummary` (با کاما). بدون `include` همهٔ بخش‌ها برمی‌گردند. `range` همیشه هست؛ بخش‌های انتخاب‌نشده در پاسخ **غایب‌اند**، نه `null`. `from > to` → 400 `reports.invalid_range`. |

> `breakdowns` شامل `daily` (حداکثر ۳۰ روز، صفر‌پر)، `hourly` (۲۴ ساعته)،
> `categories`، `topItems`/`bottomItems`، `payments`، `orderTypes` و `totals` است.
> `daily` مرجع نمودار بازه‌های گذشته است؛ `sales.trend` هنوز «N روز اخیر تا امروز»
> است و برای بازهٔ دلخواه استفاده نمی‌شود.

---

## شمارش

| گروه | تعداد مسیر |
| --- | --- |
| `auth` | ۱۱ |
| `user` | ۵ |
| `menu` + `category` + `item` | ۱۴ |
| `order` + `orders` | ۱۰ |
| `inventory` + `recipe` | ۱۸ |
| `media` | ۷ |
| `assistant` | ۶ |
| `employee` + `cash-register` + `shift` | ۱۶ |
| `push` | ۳ |
| `subscription` | ۸ |
| `admin` | ۱۷ |
| healthcheck | ۱ |
| **جمع** | **۱۱۲** |

## به‌روزرسانی

- endpoint جدید یا تغییر مسیر → این فایل، همراه با ماژول مربوطه.
- مرجع: `backend/src/**/*.controller.ts` — اگر این جدول با کنترلر ناسازگار شد، **کنترلر درست است**.

</div>
