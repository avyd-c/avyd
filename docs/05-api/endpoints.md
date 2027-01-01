# Endpointها

<div dir="rtl">

جدول کامل مسیرها، استخراج‌شده از **۴۱ کنترلر** در `backend/src/**/*.controller.ts`.
آخرین بازبینی: **۲۰۲۷-۰۱-۰۱** — **۲۵۴ مسیر** (۲۲۹ مسیر پیشین + ۲۵ مسیر `blog`).

> این جدول از خود کنترلرها بازسازی شده است و بخش‌های `audit`, `complaint`, `ratings`,
> `recommendations`, `reports` و `messaging` را هم دارد. مرجع نهایی خود کنترلرهاست؛
> اگر جایی اختلاف دیدید، کنترلر درست است. برای بازشماری:
> `grep -rnoE '@(Get|Post|Put|Patch|Delete)\(' backend/src --include='*.controller.ts' | wc -l`
> (خروجی امروز: ۲۵۴).

> بخش `subscription` با کنترلر همگام است (تاریخچه، خرید/تأیید و اعتبارسنجی تخفیف؛
> دوره‌های ۱/۶/۱۲ ماهه). مسیرهای `cancel` و `renew` طبق تصمیم محصول (2026-12-12) حذف
> شدند: لغو اشتراک وجود ندارد و تمدید از همان مسیر خرید انجام می‌شود.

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
- تنها مسیرهای غیر-۲۰۰: `POST /push/subscribe` و `POST /devices` → **۲۰۱** (`push/controller/push.controller.ts:43`، `push/controller/device.controller.ts`).

---

## `app` — healthcheck

| مسیر | متد | گارد | یادداشت |
| --- | --- | --- | --- |
| `/` | GET | عمومی | healthcheck استک؛ پاسخ پوشیده، بدون گارد و بدون throttle (`app.controller.ts:8`) |
| `/health/ready` | GET | عمومی | آمادگی واقعی: Prisma (`SELECT 1`) و Redis (write/read/delete)؛ ۲۰۰ یا ۵۰۳ (`app.controller.ts:19`) |
| `/health/metrics` | GET | عمومی (فقط داخلی) | رجیستری Prometheus (#210)؛ از لبهٔ عمومی با ۴۰۴ بسته است (`nginx/snippets/proxy-locations.conf`) |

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
| `/auth/sessions/:id` | DELETE | JWT | — |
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
> `POST /user/update` (و `POST /admin/user/:id`) فیلدهای `serviceChargeRate` و `taxRate` را هم
> می‌پذیرند (basis point، ۰ تا ۱۰۰۰۰؛ ۱۰۰۰۰ = ۱۰۰٪) که با `GET /user/me` خوانده می‌شوند. کنترل خالی
> multipart را حذف کنید، نه `""` (به صفر تبدیل و نرخ را پاک می‌کند).

## `menu` — `/menu`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/menu/public/:slug` | GET | عمومی | ۶۰/دقیقه |
| `/menu` | GET | JWT | — |
| `/menu/:id` | GET | JWT | — |
| `/menu/create` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/menu/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/menu/:id` | DELETE | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/menu/translate` | POST | JWT — `user`, `admin` | ۲۰/دقیقه |
| `/menu/translate-menu` | POST | JWT — `user`, `admin` | ۴/دقیقه |

## `category` — `/category`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/category/create` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/category/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/category/:id` | DELETE | JWT — `user`, `admin` | ۳۰/دقیقه |

## `item` — `/item`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/item/create` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/item/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/item/:id` | DELETE | JWT — `user`, `admin` | ۳۰/دقیقه |

> در `menu`/`category`/`item` مسیرهای نوشتن `@Roles('user', 'admin')` دارند و مسیرهای خواندن
> بدون `@Roles`؛ محدوده‌سازی مالکیت در سرویس انجام می‌شود، نه با نقش.

## `order` — `/order` (سفارش تک)

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/order/public/:slug` | POST | عمومی | ۶۰/دقیقه |
| `/order/public/cancel` | POST | عمومی | ۶۰/دقیقه |
| `/order/public/track/:id` | GET | عمومی | ۶۰/دقیقه |
| `/order/create` | POST | JWT — `user`, `admin`, `employee` | ۳۰/دقیقه |
| `/order/debt` | GET | JWT | — |
| `/order/debt/:orderId` | GET | JWT | — |
| `/order/customer-lookup` | GET | JWT (کارمند: `orders:write`) | — |
| `/order/:id` | GET | JWT | — |
| `/order/:id/token` | GET | JWT | ۳۰/دقیقه |
| `/order/status` | POST | JWT | ۳۰/دقیقه |
| `/order/debt/settle` | POST | JWT — `user`, `admin`, `employee` | ۳۰/دقیقه |
| `/order/refund` | POST | JWT — `user`, `admin`, `employee` (کارمند: `orders:write`) | ۳۰/دقیقه |
| `/order/tender` | POST | JWT — `user`, `admin`, `employee` (کارمند: `orders:write`) | ۳۰/دقیقه |

## `orders` — `/orders` (مجموعه)

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/orders` | GET | JWT | — |
| `/orders/summary` | GET | JWT | — |
| `/orders/trend` | GET | JWT | — |
| `/orders/feed` | GET | JWT | ۶۰/دقیقه |

> `POST /order/create` فیلد اختیاری `customerId` (UUID) هم می‌پذیرد؛ اگر شمارهٔ مشتری
> داده شود، مشتری همان کسب‌وکار داخل همان تراکنش resolve یا ساخته می‌شود و سفارش/ردیف
> بدهی به آن وصل می‌شود (شناسهٔ مشتری دیگران → ۴۰۴).
> هر دو مسیر ساخت سفارش (`POST /order/public/:slug` و `POST /order/create`) فیلد اختیاری
> `discountCode` را هم می‌پذیرند؛ جزئیات قرارداد: [`contract.md`](./contract.md).
> فقط `POST /order/create` فیلد اختیاری `pointsToRedeem` (امتیاز باشگاه مشتریان، عدد صحیح ≥ ۱) را
> می‌پذیرد؛ کلاینت فقط امتیاز می‌فرستد و سرور آن را با ارزش تنظیم‌شدهٔ کسب‌وکار به تخفیف تبدیل و
> هم‌زمان با سفارش از ماندهٔ مشتری کم می‌کند. مسیر عمومی `POST /order/public/:slug` در این برش
> امتیاز نمی‌پذیرد (هویت مشتری تأیید نمی‌شود؛ #324) و فیلد را مثل هر فیلد ناشناخته ۴۰۰ می‌کند.
> جزئیات: [`contract.md`](./contract.md).
> `POST /order/create` فیلد اختیاری `idempotencyKey` (۱ تا ۱۰۰ کاراکتر بعد از trim) را هم
> می‌پذیرد: درخواست تکراری با همان کلید همان سفارش قبلی را برمی‌گرداند، همان کلید با بدنهٔ
> متفاوت ۴۰۹ است و کلید به ازای هر کسب‌وکار جداست. بدون کلید، رفتار قبلی است. جزئیات:
> [`contract.md`](./contract.md).
> `POST /order/debt/settle` فیلدهای اختیاری `method` (`cash|card`) و `idempotencyKey`
> (حداکثر ۸۰ کاراکتر بعد از trim) را هم می‌پذیرد و پاسخش `paymentId` و `method` را هم دارد:
> درخواست تکراری با همان کلید و مبلغ، همان پرداخت قبلی را برمی‌گرداند و با مبلغ متفاوت ۴۰۹
> است؛ بدون این دو فیلد رفتار قبلی (موبایل: فقط `orderId`/`amount`) بدون تغییر است.
> `GET /order/debt/:orderId` حالا `payments` (دفتر پرداخت‌ها، از قدیمی‌ترین) را هم دارد و
> `totals` در `GET /order/debt` شامل `unlinkedOpenCount`/`unlinkedDebtorsCount` است؛ فیلتر
> `customerId` فقط با شناسه تطبیق می‌دهد و در این صورت مجموع‌ها هم روی بدهی‌های همان مشتری
> حساب می‌شوند. بایگانی مشتری دارای بدهی باز با `DELETE /customer/:id` خطای ۴۰۹
> (`customer.customer_has_open_debt`) می‌دهد و `GET /customer?archived=true` مشتریان
> بایگانی‌شده را فهرست می‌کند.
> پاسخ‌های ساخت/جزئیات سفارش حالا `serviceCharge`، `tax` و `tip` را هم دارند (ریال صحیح، صفر برای
> سفارش قدیمی)؛ `tip` تنها فیلد پولی است که کلاینت می‌فرستد و حق سرویس/مالیات سمت سرور از نرخ‌های
> کسب‌وکار حساب می‌شوند. جزئیات: [`contract.md`](./contract.md).
> ⚠️ **دو کنترلر جدا هستند:** خواندن یک سفارش `GET /order/:id` است (مفرد) و
> `/orders/:id` **وجود ندارد** — درخواست به آن ۴۰۴ می‌دهد. مجموعه `/orders`، و
> فید اپ همان `GET /orders/feed` است.
> قرارداد کامل فید (کِرسر ادامه، `hasMore`، قانون watermark): [`contract.md`](./contract.md).

## `station` — `/station`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/station` | GET | JWT (کارمند: `kitchen:read`) | — |
| `/station/:id` | GET | JWT (کارمند: `kitchen:read`) | — |
| `/station/create` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/station/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/station/assign` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/station/:id` | DELETE | JWT — `user`, `admin` | ۳۰/دقیقه |

> ایستگاه آشپزخانه (#203) متعلق به یک کسب‌وکار است (`ownerId`) و نام آن در هر کسب‌وکار یکتاست.
> هر آیتم منو حداکثر به یک ایستگاه وصل می‌شود: `Item.stationId` یک ستون است، پس تخصیص دوم
> اولی را جایگزین می‌کند. `POST /station/assign` بدنهٔ `{ itemId, stationId? }` دارد؛ حذف
> `stationId` یا `null` یعنی جدا کردن آیتم از ایستگاه. حذف ایستگاه آیتم‌ها را حذف نمی‌کند
> (FK با `SetNull`). شناسهٔ متعلق به کسب‌وکار دیگر ۴۰۴ است، هرگز ۴۰۳.

## `kitchen` — `/kitchen`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/kitchen/orders` | GET | JWT (کارمند: `kitchen:read`) | ۶۰/دقیقه |
| `/kitchen/status` | POST | JWT — `user`, `admin`, `employee` (کارمند: `kitchen:write`) | ۳۰/دقیقه |

> نمایش آشپزخانه (#203) فقط سفارش‌های `confirmed`، `preparing` و `ready` را برمی‌گرداند و
> پاسخ مثل سایر فهرست‌ها صفحه‌بندی‌شده است (تیکت‌ها در `data`، صفحه/محدودیت/تعداد کل در `meta`).
> `GET /kitchen/orders?stationId=` فقط سفارش‌هایی را می‌آورد که حداقل یک ردیف در آن ایستگاه
> دارند و از هر سفارش هم فقط ردیف‌های همان ایستگاه را نشان می‌دهد؛ بدون فیلتر، همهٔ ردیف‌ها
> (حتی ردیف بدون ایستگاه) می‌آیند. زمان سپری‌شده سمت سرور و بر پایهٔ `OrderStatusEntry.at`
> (اولین ورود به وضعیت‌های آشپزخانه) با ساعت سرور حساب می‌شود، نه ساعت کلاینت؛ هر سفارش
> `kitchenEnteredAt` و `elapsedSeconds` دارد.
> `POST /kitchen/status` تنها حرکت `preparing → ready` است (`to` فقط `ready` پذیرفته
> می‌شود) و همان اعلان «سفارش آماده شد» را دقیقاً یک بار می‌فرستد؛ تلاش دوباره رد می‌شود و
> اعلان دوم نمی‌سازد. توکن آشپزخانه `orders:write` ندارد، پس مسیرهای لغو/پرداخت/صدور
> (`/order/status`، `/order/tender`، `/order/refund`) برای آن ۴۰۳
> است. مالک و ادمین مانند قبل از `/order/status` همهٔ قدرت‌ها را دارند.

## `customer` — `/customer`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/customer` | GET | JWT | — |
| `/customer/:id` | GET | JWT | — |
| `/customer/:id/points` | GET | JWT | — |
| `/customer/create` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/customer/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/customer/:id` | DELETE | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/customer/data/export` | GET | JWT — `user`, `admin` | ۵/دقیقه |
| `/customer/data/retention` | GET | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/customer/data/retention/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/customer/data/erase` | POST | JWT — `user`, `admin` | ۵/دقیقه |

> مشتری با جفت `[کسب‌وکار، شماره تلفن]` یکتاست و هر درخواست فقط به مشتریان همان
> کسب‌وکار دسترسی دارد (شناسهٔ مشتری دیگران → ۴۰۴). `DELETE` حذف نرم است:
> همان شماره دوباره ثبت شود، رکورد قبلی بازیابی می‌شود نه اینکه ردیف تکراری بسازد.
> `GET /customer/:id/points` ماندهٔ امتیاز باشگاه مشتریان، امتیازهای نزدیک انقضا (۳۰ روز) و
> دفتر امتیازها را صفحه‌بندی می‌کند؛ پلن بدون قابلیت loyalty → ۴۰۳ و مشتری دیگران → ۴۰۴.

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
| `/inventory/import` | POST | JWT | ۶۰/دقیقه |
| `/inventory/proposal/create` | POST | JWT | ۶۰/دقیقه |
| `/inventory/proposal/approve` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/inventory/proposal/reject` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/inventory/proposals` | GET | JWT | — |
| `/inventory/proposal/:id` | GET | JWT | — |
| `/inventory/transactions` | GET | JWT | — |
| `/inventory/valuation` | GET | JWT | — |
| `/inventory/low-stock` | GET | JWT | — |
| `/inventory/expiring` | GET | JWT | — |
| `/inventory/export` | GET | JWT | ۶۰/دقیقه |

> `GET/POST /inventory` و `POST/DELETE /inventory/:id` **وجود ندارند**؛ همهٔ مسیرها زیر
> `item(s)` یا فعل‌های صریح (`stock-in`, `consume`, `adjust`) هستند.
> **ورود/خروج CSV پیاده شده است** — `POST /inventory/import` و `GET /inventory/export`.

## `supplier` — `/supplier`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/supplier` | GET | JWT | — |
| `/supplier/:id` | GET | JWT | — |
| `/supplier/create` | POST | JWT | ۶۰/دقیقه |
| `/supplier/update` | POST | JWT | ۶۰/دقیقه |
| `/supplier/:id` | DELETE | JWT | ۶۰/دقیقه |

> هر تأمین‌کننده به یک کسب‌وکار تعلق دارد؛ شناسهٔ تأمین‌کنندهٔ کسب‌وکار دیگر ۴۰۴ است، نه ۴۰۳.
> نام تأمین‌کننده در هر کسب‌وکار یکتاست (تکرار → ۴۰۹ `inventory.supplier_name_exists`).
> حذف تأمین‌کننده سابقهٔ سفارش‌های خرید را حذف نمی‌کند: `supplierId` خالی می‌شود و نام
> ذخیره‌شده در سفارش باقی می‌ماند.

## `purchase-order` — `/purchase-order`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/purchase-order` | GET | JWT | — |
| `/purchase-order/:id` | GET | JWT | — |
| `/purchase-order/create` | POST | JWT | ۶۰/دقیقه |
| `/purchase-order/update` | POST | JWT | ۶۰/دقیقه |
| `/purchase-order/approve` | POST | JWT | ۶۰/دقیقه |
| `/purchase-order/receive` | POST | JWT | ۶۰/دقیقه |
| `/purchase-order/cancel` | POST | JWT | ۶۰/دقیقه |
| `/purchase-order/:id` | DELETE | JWT | ۶۰/دقیقه |

> چرخهٔ عمر: `draft` → `approved` → `partially_received`/`received`. لغو (`cancelled`) فقط پیش
> از نخستین دریافت کالا و از وضعیت `draft` یا `approved` ممکن است؛ پس از هر دریافت، سفارش را
> دیگر نمی‌توان لغو کرد.
> فقط پیش‌نویس قابل ویرایش یا حذف است؛ سفارش تأییدشده لغو می‌شود، نه حذف.
> `receive` برای هر ردیف تحویل، یک تراکنش `STOCK_IN` و یک `StockBatch` با بهای همان ردیف
> می‌سازد و batch را به ردیف سفارش خرید پیوند می‌دهد. دریافت جزئی مجاز است و تکرار
> `idempotencyKey` همان تحویل، موجودی را دوباره اضافه نمی‌کند. مثال پذیرش: سفارش ۱۰ واحدی با
> دریافت ۶ → موجودی ۶ واحد و سفارش برای ۴ واحد باز می‌ماند. دریافت بیشتر از باقی‌مانده → ۴۰۰.

## `inventory-count` — `/inventory-count`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/inventory-count` | GET | JWT | — |
| `/inventory-count/:id` | GET | JWT | — |
| `/inventory-count/create` | POST | JWT | ۶۰/دقیقه |
| `/inventory-count/update` | POST | JWT | ۶۰/دقیقه |
| `/inventory-count/submit` | POST | JWT | ۶۰/دقیقه |
| `/inventory-count/approve` | POST | JWT | ۶۰/دقیقه |
| `/inventory-count/cancel` | POST | JWT | ۶۰/دقیقه |
| `/inventory-count/:id` | DELETE | JWT | ۶۰/دقیقه |

> چرخهٔ عمر شمارش فیزیکی انبار: `draft` → `counted` → `approved` (و `cancelled` از
> `draft`/`counted`). هنگام ساخت شمارش، موجودی سیستمی هر ردیف ثبت (snapshot) می‌شود؛ مقدار
> شمارش‌شده به واحد پایه ذخیره و واریانس = شمارش‌شده − سیستمی محاسبه می‌شود.
> **تنها `approve` موجودی را تغییر می‌دهد**: به ازای هر ردیف با واریانس غیرصفر، دقیقاً یک تراکنش
> `ADJUSTMENT` در یک `prisma.$transaction` نوشته می‌شود و هرگز پیش از تأیید یا دو بار نوشته
> نمی‌شود (تأیید دوم → ۴۰۹ `inventory.count_not_approvable`). لغو هیچ نوشتنی در انبار ندارد.
> `submit` همهٔ ردیف‌ها را شمارش‌شده می‌خواهد؛ فقط پیش‌نویس قابل ویرایش یا حذف است.
> شناسهٔ شمارشِ کسب‌وکار دیگر ۴۰۴ است، نه ۴۰۳.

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
| `/assistant/admin/metrics` | GET | JWT (`admin`) | — |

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
| `/cash-register` | GET | JWT — `user`, `admin`, `employee` | — |
| `/cash-register/:id/report` | GET | JWT — `user`, `admin` | — |
| `/cash-register/create` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/cash-register/update` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/cash-register/:id` | DELETE | JWT — `user`, `admin` | ۶۰/دقیقه |

## `shift` — `/shift`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/shift/clock-in` | POST | JWT | ۶۰/دقیقه |
| `/shift/clock-out` | POST | JWT | ۶۰/دقیقه |
| `/shift/open` | GET | JWT | — |
| `/shift` | GET | JWT — `user`, `admin`, `employee` | — |
| `/shift/performance` | GET | JWT — `user`, `admin`, `employee` | — |
| `/shift/report` | GET | JWT — `user`, `admin`, `employee` | — |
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

## `devices` — `/devices`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/devices` | POST | JWT — `user`, `admin` | ۳۰/دقیقه — پاسخ **۲۰۱** |
| `/devices/:id` | DELETE | JWT — `user`, `admin` | ۳۰/دقیقه |

## `subscription` — `/subscription`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/subscription/plans` | GET | عمومی | ۶۰/دقیقه |
| `/subscription/me` | GET | JWT | — |
| `/subscription/purchase` | POST | JWT | ۲۰/دقیقه |
| `/subscription/verify` | POST | JWT | ۲۰/دقیقه |
| `/subscription/discount/validate` | POST | JWT | ۳۰/دقیقه |
| `/subscription/history` | GET | JWT | ۶۰/دقیقه |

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
| `/reports/profit-loss` | GET | JWT (`reports:read` برای کارمند) | `from`/`to` الزامی (ISO، حداکثر ۳۶۶ روز)؛ سود ناخالص/خالص و گردش نقدی (#272) |
| `/reports/profit-loss/export` | GET | JWT (`reports:read`) | CSV با BOM و هدر `section,metric,value`؛ ۳۰/دقیقه |

> `breakdowns` شامل `daily` (حداکثر ۳۰ روز، صفر‌پر)، `hourly` (۲۴ ساعته)،
> `categories`، `topItems`/`bottomItems`، `payments`، `orderTypes` و `totals` است.
> `daily` مرجع نمودار بازه‌های گذشته است؛ `sales.trend` هنوز «N روز اخیر تا امروز»
> است و برای بازهٔ دلخواه استفاده نمی‌شود.

---

## `table` — `/table` و `/table/floor-section`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/table` | GET | JWT (`tables:read` برای کارمند) | — |
| `/table/:id` | GET | JWT (`tables:read`) | — |
| `/table/create` | POST | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/table/update` | POST | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/table/:id` | DELETE | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/table/floor-section` | GET | JWT (`tables:read`) | — |
| `/table/floor-section/:id` | GET | JWT (`tables:read`) | — |
| `/table/floor-section/create` | POST | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/table/floor-section/update` | POST | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/table/floor-section/:id` | DELETE | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |

> میز و بخش سالن per-tenant؛ برچسب میز یکتاست (کلید نرمال‌شده)، اشغال از سفارش‌های باز مشتق
> می‌شود و میز در حال استفاده قابل تغییر/حذف نیست (۴۰۹). سفارش dine_in وقتی میز تعریف شده
> باشد فقط برچسب/شناسهٔ میز فعال را می‌پذیرد.

## `reservation` / `waitlist` — `/reservation`، `/waitlist`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/reservation` | GET | JWT (`tables:read`) | — |
| `/reservation/:id` | GET | JWT (`tables:read`) | — |
| `/reservation/create` | POST | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/reservation/update` | POST | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/reservation/:id` | DELETE | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/waitlist` | GET | JWT (`tables:read`) | — |
| `/waitlist/create` | POST | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/waitlist/update` | POST | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |
| `/waitlist/:id` | DELETE | JWT — `user`, `admin`, `employee` (`tables:write`) | ۳۰/دقیقه |

> رزرو میز با بازهٔ `[startsAt, endsAt)`؛ هم‌پوشانی همان میز ۴۰۹ و ظرفیت بیش از میز ۴۰۰ بدون نوشتن.
> لیست انتظار ساده؛ وضعیت‌ها ماشین حالت دارند.

## `expense` — `/expense`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/expense` | GET | JWT (`expenses:read` برای کارمند) | — |
| `/expense/:id` | GET | JWT (`expenses:read` برای کارمند) | — |
| `/expense/create` | POST | JWT — `user`, `admin`, `employee` (`expenses:write`) | ۳۰/دقیقه |
| `/expense/update` | POST | JWT — `user`, `admin`, `employee` (`expenses:write`) | ۳۰/دقیقه |
| `/expense/:id` | DELETE | JWT — `user`, `admin`, `employee` (`expenses:write`) | ۳۰/دقیقه |

> دفتر هزینهٔ per-tenant (دسته، مبلغ، تاریخ UTC، یادداشت، رسید اختیاری از کتابخانهٔ رسانه)؛
> فیلتر بازهٔ تاریخ/دسته/جستجو و صفحه‌بندی. مالکیت در سرویس است (۴۰۴).

## `audit` — `/audit`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/audit` | GET | JWT — `admin` | — |
| `/audit/tenant` | GET | JWT — `user`, `admin` | — |

> فقط‌خواندنی؛ log حسابرسی را صفحه‌بندی می‌کند و throttle ندارد. `GET /audit` ادمین‌محور است
> و فیلتر `ownerId` دارد؛ `GET /audit/tenant` فقط ردیف‌های همان کسب‌وکار توکن را برمی‌گرداند.

## `complaint` — `/complaint`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/complaint/public/create` | POST | عمومی | ۶۰/دقیقه |
| `/complaint/public/:token` | GET | عمومی | ۶۰/دقیقه |
| `/complaint` | GET | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/complaint/:id` | GET | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/complaint/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/complaint/notify` | POST | JWT — `user`, `admin` | ۱۰/دقیقه |

> `POST /complaint/public/create` یک `lookupToken` یک‌بارمصرف برمی‌گرداند (فقط همان یک بار؛ در پایگاه داده فقط sha256 آن ذخیره می‌شود) و `GET /complaint/public/:token` با همان توکن، وضعیت و پاسخ شکایت را عمومی نشان می‌دهد؛ توکن نامعتبر یا متعلق به کسب‌وکار دیگر ۴۰۴ است. `POST /complaint/notify` پاسخ ذخیره‌شده را از کانال مخاطب ثبت‌شده (ایمیل یا پیامک) به مشتری اطلاع می‌دهد؛ شکست ارسال هم ۲۰۰ با `notified: false` است و پاسخ ذخیره‌شده را از بین نمی‌برد.

## `ratings` — `/ratings`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/ratings/create` | POST | عمومی | ۶۰/دقیقه |
| `/ratings` | GET | عمومی (JWT اختیاری) | ۶۰/دقیقه |
| `/ratings/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |

> `GET /ratings` با `OptionalJwtAuthGuard` است: بدون توکن هم پاسخ می‌دهد.

## `recommendations` — `/recommendations`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/recommendations` | GET | عمومی | ۶۰/دقیقه |

## `messaging` — `/messages`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/messages` | GET | JWT | — |
| `/messages/:id` | GET | JWT | — |
| `/messages/create` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/messages/update` | POST | JWT — `user`, `admin` | ۶۰/دقیقه |
| `/messages/:id` | DELETE | JWT — `user`, `admin` | ۶۰/دقیقه |

> پیشوند مسیرها `/messages` است (نه `/messaging`).

## `campaign` — `/campaign`

| مسیر | متد | گارد | محدودیت |
| --- | --- | --- | --- |
| `/campaign` | GET | JWT — `user`, `admin` | — |
| `/campaign/:id` | GET | JWT — `user`, `admin` | — |
| `/campaign/:id/dispatches` | GET | JWT — `user`, `admin` | — |
| `/campaign/create` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/campaign/update` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/campaign/preview` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/campaign/test-send` | POST | JWT — `user`, `admin` | ۱۰/دقیقه |
| `/campaign/schedule` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/campaign/send` | POST | JWT — `user`, `admin` | ۱۰/دقیقه |
| `/campaign/consent` | POST | JWT — `user`, `admin` | ۳۰/دقیقه |
| `/campaign/:id` | DELETE | JWT — `user`, `admin` | ۳۰/دقیقه |

> کمپین بازاریابی per-tenant (#209): پیام + تعریف بخش مشتریان (`all`، `loyal`، `inactive`، `debtors`؛
> بخش یک کوئری است، نه لیست ذخیره‌شده)، پیش‌نمایش تعداد/نمونه، ارسال آزمایشی، زمان‌بندی با همان الگوی
> تایمر یادآوری، و ارسال از آداپترهای موجود `messaging`. مشتری opt-out‌شده پیامی نمی‌گیرد؛ هر گیرنده
> یک ردیف یکتا در `campaign_dispatches` دارد و retry پس از موفقیت دوباره ارسال نمی‌کند. ارسال فقط
> برای مالک است (نه کارمند) و یک ردیف audit با شمارش‌ها ثبت می‌کند.

---

## `blog` — وبلاگ عمومی `/blog` روی فرانت + تحریریه در `/admin/blog`

> وبلاگِ محتوای رسمی پلتفرم است (نه ابزار انتشار فروشندگان). نسخهٔ کاری و منتشرشده
> مستقل‌اند: هر ذخیره یک `BlogRevision` تازه می‌سازد و فقط نسخهٔ تأییدشده
> (`approved`) با انتشار عمومی می‌شود. خواندن عمومی فقط از نسخهٔ منتشرشده است؛
> پیش‌نویس و آرشیو ۴۰۴ می‌گیرند. همهٔ مسیرهای ادمین `admin` پلتفرم می‌خواهند؛
> عملیات publish-class (تأیید/انتشار/لغو انتشار/تغییر نامک/تغییر وضعیت دسته)
> در صورت تنظیم `BLOG_PUBLISHER_USER_IDS` فقط برای شناسه‌های فهرست‌شده مجاز است
> (پیش‌فرض خالی = هر ادمین پلتفرم، با ثبت audit). رسانهٔ تحریریه در مسیر خصوصی
> جدا از `/uploads` ذخیره می‌شود و فقط‌وقتی عمومی است که در نسخهٔ منتشرشده
> ارجاع شده باشد؛ از بیرون با `/blog-media/:id` (Nginx) سرو می‌شود.
> فرانت این API را فقط سمت سرور (بدون کوکی) می‌خواند: `/blog`،
> `/blog/articles/:slug` و `/blog/category/:slug`. با `BLOG_PUBLIC_ENABLED=false`
> مسیرهای عمومی ۴۰۴ می‌دهند ولی API ادمین کار می‌کند.

### عمومی — `/blog/public` (بدون گارد احراز؛ throttle فعال ۳۰۰/دقیقه)

| مسیر | متد | گارد | یادداشت |
| --- | --- | --- | --- |
| `/blog/public/articles` | GET | عمومی | فهرست منتشرشده؛ صفحه‌بندی ثابت ۱۲تایی (`page`)؛ صفحهٔ خارج از بازه (غیر از صفحهٔ اول خالی) ۴۰۴ |
| `/blog/public/articles/:slug` | GET | عمومی | `{kind:'article',...}` یا برای نامک تاریخی `{kind:'redirect',target}` (فرانت ۳۰۸ می‌سازد)؛ پیش‌نویس/ناموجود ۴۰۴ |
| `/blog/public/categories` | GET | عمومی | فقط دسته‌های آماده: منتشرشده + دست‌کم ۳ مقالهٔ منتشرشده |
| `/blog/public/categories/:slug` | GET | عمومی | جزئیات دسته + فهرست صفحه‌بندی‌شده + پرچم `indexable`؛ دستهٔ منتشرشدهٔ کم‌محتوا ۲۰۰ با `indexable:false`؛ دستهٔ پیش‌نویس/نامک تاریخی |
| `/blog/public/sitemap` | GET | عمومی | projection سبک URLهای canonical قابل ایندکس (مقاله‌های index + دسته‌های آماده) با `lastmod` تغییر عمومی واقعی |
| `/blog/public/media/:assetId` | GET | عمومی | استریم تصویر فقط اگر در نسخهٔ منتشرشده ارجاع شده باشد؛ وگرنه ۴۰۴ |

### ادمین — `/admin/blog` (JWT + نقش `admin` + throttle در همهٔ مسیرها)

| مسیر | متد | گارد | یادداشت |
| --- | --- | --- | --- |
| `/admin/blog/articles` | GET | JWT (`admin`) | فهرست تحریریه با جست‌وجو/فیلتر وضعیت؛ نسخهٔ کاری و عمومی جدا |
| `/admin/blog/articles/:id` | GET | JWT (`admin`) | جزئیات کامل + تاریخچهٔ نسخه‌ها + وضعیت بازبینی هر نسخه |
| `/admin/blog/articles/create` | POST | JWT (`admin`) | ساخت مقاله + نسخهٔ اول + نامک فعال (یکتایی فعال+تاریخی) |
| `/admin/blog/articles/:id/update` | POST | JWT (`admin`) | ذخیرهٔ نسخهٔ کاری تازه با `expectedVersion` (تعارض → ۴۰۹)؛ نسخهٔ منتشرشده دست نمی‌خورد |
| `/admin/blog/articles/:id/submit` | POST | JWT (`admin`) | `draft → in_review` برای یک `revisionId` مشخص |
| `/admin/blog/articles/:id/approve` | POST | JWT (`admin`) + publish-class | `in_review → approved` |
| `/admin/blog/articles/:id/publish` | POST | JWT (`admin`) + publish-class | انتشار نسخهٔ تأییدشده در تراکنش + audit؛ `idempotencyKey` اختیاری (تکرار همان کلید = پاسخ قبلی) |
| `/admin/blog/articles/:id/unpublish` | POST | JWT (`admin`) + publish-class | خروج از انتشار با دلیل؛ وضعیت `draft` و pointers دسته/ایندکس پاک می‌شوند (خواندن عمومی state-gated است)، تاریخچهٔ نسخه‌ها و نامک‌ها می‌مانند |
| `/admin/blog/articles/:id/change-slug` | POST | JWT (`admin`) + publish-class | نامک قبلی تاریخی می‌شود و به مقصد نهایی هدایت می‌شود (بدون زنجیره)؛ بازگشت به نامک تاریخیِ خود مقاله مجاز است |
| `/admin/blog/articles/:id/restore` | POST | JWT (`admin`) | کپی یک نسخهٔ قدیمی به نسخهٔ کاری تازه (بازبینی/انتشار صریح لازم است) |
| `/admin/blog/assets/upload` | POST | JWT (`admin`) | آپلود multipart محدود (JPEG/PNG/WebP، ≤۵MB، ≤۲۰MP، بازکدگذاری WebP و حذف EXIF) به فضای خصوصی |
| `/admin/blog/assets/:id/preview` | GET | JWT (`admin`) | پیش‌نمایش خصوصی رسانهٔ staged با `Cache-Control: private, no-store` |
| `/admin/blog/authors` | GET | JWT (`admin`) | نام‌های نمایشی نویسندگان (بدون هویت حساب) |
| `/admin/blog/authors/create` | POST | JWT (`admin`) | ساخت نویسندهٔ نمایشی |
| `/admin/blog/authors/:id/update` | POST | JWT (`admin`) | تغییر اطلاعات مؤثر روی مقالهٔ زنده publish-class است |
| `/admin/blog/categories` | GET | JWT (`admin`) | دسته‌ها با وضعیت داخلی |
| `/admin/blog/categories/create` | POST | JWT (`admin`) | ساخت دسته + نامک فعال |
| `/admin/blog/categories/:id/update` | POST | JWT (`admin`) | تغییر نام/توضیح؛ انتشار دسته publish-class است |
| `/admin/blog/categories/:id/change-slug` | POST | JWT (`admin`) + publish-class | همان قواعد نامک مقاله |

---

## دسترسی کارمند بر پایهٔ Capability (#258)

برای توکن کارمند، مسیرهای زیر capability می‌خواهند (مالک/ادمین همیشه مجاز است؛ scope صندوق هم
چنان اعمال می‌شود). بدون capability → ۴۰۳ با `employee.capability_denied`.

| گروه | مسیرها | capability |
| --- | --- | --- |
| گزارش‌ها | `/reports/overview`، `/shift/performance`، `/shift/report` | `reports:read` |
| انبار | GETهای `/inventory/*`، `/supplier`، `/purchase-order`، `/inventory-count` | `inventory:read` |
| انبار | `POST /inventory/proposal/create`، نوشتن‌های `/supplier`، `/purchase-order` و `/inventory-count` | `inventory:write` |
| سفارش | `/order/create`، `/order/status`، `/order/tender`، `/order/customer-lookup` | `orders:write` |
| سفارش | `/order/:id`، `/order/:id/token`، `/orders`، `/orders/summary`، `/orders/trend`، `/orders/feed` | `orders:read` |
| بدهی | `/order/debt`، `/order/debt/:orderId` | `debts:read` |
| بدهی | `POST /order/debt/settle` | `debts:write` |
| شیفت | `POST /shift/clock-in`، `POST /shift/clock-out` | `shifts:write` |
| شیفت | `/shift/open`، `/shift` | `shifts:read` |
| صندوق | `GET /cash-register` | `registers:read` |
| مشتری | `/customer`، `/customer/:id`، `/customer/:id/points` | `customers:read` |
| هزینه | `GET /expense`، `GET /expense/:id` | `expenses:read` |
| هزینه | `POST /expense/create`، `POST /expense/update`، `DELETE /expense/:id` | `expenses:write` |
| آشپزخانه | `GET /kitchen/orders`، `GET /station`، `GET /station/:id` | `kitchen:read` |
| آشپزخانه | `POST /kitchen/status` | `kitchen:write` |

## شمارش

| گروه | تعداد مسیر |
| --- | --- |
| `auth` | ۱۲ |
| `user` | ۵ |
| `menu` + `category` + `item` | ۱۴ |
| `order` + `orders` | ۱۷ |
| `customer` | ۱۰ |
| `inventory` + `recipe` | ۲۵ |
| `supplier` | ۵ |
| `purchase-order` | ۸ |
| `inventory-count` | ۸ |
| `media` | ۷ |
| `assistant` | ۷ |
| `employee` + `cash-register` + `shift` | ۱۷ |
| `push` | ۳ |
| `devices` | ۲ |
| `subscription` | ۶ |
| `admin` | ۱۷ |
| `expense` | ۵ |
| `table` + `floor-section` | ۱۰ |
| `reservation` + `waitlist` | ۹ |
| `station` | ۶ |
| `kitchen` | ۲ |
| `audit` | ۲ |
| `complaint` | ۶ |
| `ratings` | ۳ |
| `recommendations` | ۱ |
| `messaging` | ۵ |
| `campaign` | ۱۱ |
| `reports` | ۳ |
| healthcheck (`/`، `/health/ready` و `/health/metrics`) | ۳ |
| `blog` | ۲۵ |
| **جمع** | **۲۵۴** |
>
> جمع ردیف‌ها با خروجی دستور بازشماری یکی است (۲۵۴)؛ بازبینی ۲۰۲۷-۰۱-۰۱ ردیف
> جاافتادهٔ `/assistant/admin/metrics` را هم اضافه کرد (۲۲۸ ← ۲۲۹ پیش از blog).

## به‌روزرسانی

- endpoint جدید یا تغییر مسیر → این فایل، همراه با ماژول مربوطه.
- مرجع: `backend/src/**/*.controller.ts` — اگر این جدول با کنترلر ناسازگار شد، **کنترلر درست است**.
- بازشماری سریع: `grep -rnoE '@(Get|Post|Put|Patch|Delete)\(' backend/src --include='*.controller.ts' | wc -l`

</div>
