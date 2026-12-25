# قرارداد API (Contract)

<div dir="rtl">

## پوشش

نگاه کنید به [`response-contract.md`](./response-contract.md).

## احراز هویت

- کوکی HttpOnly (`accessToken`, `refreshToken`).
- هیچ هدر `Authorization` ارسال نمی‌شود (نه وب، نه اپ).
- `withCredentials: true` در axios.

## i18n

- فرانت‌اند `Accept-Language: fa` می‌فرستد.
- بک‌اند fallback `fa`، رزولوکنرها `?lang`, `x-lang`, `Accept-Language`.

## CORS

- `GET, POST, PUT, PATCH, DELETE` مجاز (`main.ts`، `credentials: true`).
- convention: `GET /`, `GET /:id`, `POST /create`, `POST /update`, `DELETE /:id`.

## Throttling

- opt-in: `ThrottlerSkipGuard` global، فقط مسیرهای دارای `@Throttle()` یا `@UseGuards(ThrottlerGuard)`.
- پیش‌فرض ۵ req/min.
- `POST /auth/refresh` → ۲۰/min.

## کد تخفیف سفارش (`POST /order/public/:slug` و `POST /order/create`)

- فیلد اختیاری درخواست: `discountCode` (رشته، حداکثر ۴۰ کاراکتر؛ trim و upper-case سمت سرور).
  کلاینت هرگز مبلغ (`discount`/`total`) نمی‌فرستد؛ پیپ استریکت آن را ۴۰۰ می‌کند.
- سرور کد را از `DiscountCode` حل می‌کند و مبلغ را از پیکربندی ذخیره‌شده حساب می‌کند:
  `discount = min(max(raw, 0), subtotal)` و `total = subtotal - discount` (می‌تواند صفر شود؛
  حق سرویس/مالیات/انعام به آن اضافه می‌شوند — بخش #309).
- پاسخ: همان `order.order_created` با `subtotal`، `discount`، `total` و `discountCode` (فقط وقتی کد اعمال شده باشد).
- خطاها (۴۰۰، کلید i18n در هر دو لوکال): `order.discount_invalid` (ناشناخته/غیرفعال)،
  `order.discount_expired`، `order.discount_used_up`، `order.discount_not_applicable`.
- مصرف کد اتمیک با ساخت سفارش در همان تراکنش است؛ لغو سفارش (عمومی یا `POST /order/status` به
  `cancelled`) دقیقاً یک‌بار آزاد می‌کند. کدهای اشتراک (`applicablePlans`) در مسیر سفارش نادیده
  گرفته می‌شوند و کد سفارشی در مسیر خرید اشتراک رد می‌شود.

## انعام، حق سرویس و مالیات سفارش (`POST /order/public/:slug` و `POST /order/create`)

- فیلد اختیاری درخواست: `tip` (عدد صحیح ریال، ۰ تا ۱٬۰۰۰٬۰۰۰٬۰۰۰). این **تنها** فیلد پولی است که
  کلاینت می‌فرستد؛ `serviceCharge`، `tax`، `serviceChargeRate`، `taxRate`، `subtotal`، `discount`
  و `total` سمت سرور حساب می‌شوند و پیپ استریکت هر کدام را ۴۰۰ می‌کند. نبودن یا صفر بودن `tip`
  دقیقاً رفتار قبل از #309 است.
- نرخ‌ها روی ردیف کسب‌وکار تنظیم می‌شوند: `serviceChargeRate` و `taxRate` بر حسب basis point
  (۱۰۰۰۰ = ۱۰۰٪، ۱۰۰۰ = ۱۰٪). این دو را با `GET /user/me` می‌خوانید و با `POST /user/update`
  (یا `POST /admin/user/:id`) می‌نویسید؛ مقدار پیش‌فرض صفر است، یعنی بدون حق سرویس و مالیات.
  در فرم multipart، کنترل خالی را حذف کنید و هرگز `""` نفرستید: به صفر تبدیل می‌شود و نرخ را پاک می‌کند.
- محاسبه در زمان ساخت سفارش، با گرد کردن نیم‌به‌بالا (`Math.round`) به ریال صحیح:
  - `net = subtotal - discount` — تخفیف اول اعمال می‌شود و همیشه در بازهٔ ۰ تا `subtotal` است.
  - `serviceCharge = round(net * serviceChargeRate / 10000)`
  - `tax = round(net * taxRate / 10000)` — روی همان `net`، نه روی `net + serviceCharge` (بدون ترکیب).
  - `tip = tip ?? 0`
  - `total = net + serviceCharge + tax + tip`
- سقف‌ها: نرخ‌ها ۰ تا ۱۰۰۰۰ و `tip` تا ۱٬۰۰۰٬۰۰۰٬۰۰۰؛ `lineTotal`، `subtotal`، `serviceCharge`،
  `tax`، `tip` و `total` هر کدام باید حداکثر `INT4_MAX` (۲۱۴۷۴۸۳۶۴۷) باشند، وگرنه ۴۰۰
  `order.total_too_large`.
- پاسخ `order.order_created` علاوه بر فیلدهای فعلی، `serviceCharge`، `tax` و `tip` را همیشه دارد
  (عدد صحیح ریال؛ سفارش قدیمی صفر). `total` همان مبلغی است که مشتری می‌پردازد، پس `tip` داخل آن
  است: ردیف بدهی سفارش نسیه و سقف بازپرداخت هم آن را شامل می‌شوند (قواعدشان عوض نشده).
- انعام جدا گزارش می‌شود، اما جمع‌های درآمد (`GET /orders/summary` و `GET /orders/trend`) همچنان
  `sum(total)` هستند.
- `tip` بخشی از بدنهٔ اعتبارسنجی‌شده است، پس در fingerprint کلید idempotency هم هست: همان
  `idempotencyKey` با `tip` متفاوت → ۴۰۹ `order.create_idempotency_conflict`.
- خطا (۴۰۰، هر دو لوکال): `order.tip_invalid` برای `tip` منفی، غیرصحیح یا بیشتر از سقف.
- سفارش‌های قدیمی backfill نمی‌شوند: هر پنج ستون پیش‌فرض صفر دارند، پس
  `total = subtotal - discount` آن‌ها تغییر نمی‌کند و نرخ صفر هیچ کسب‌وکاری را گران‌تر نمی‌کند.

## کلید idempotency ساخت سفارش (`POST /order/create`)

- فیلد اختیاری درخواست: `idempotencyKey` (رشته، ۱ تا ۱۰۰ کاراکتر بعد از trim؛ فقط روی
  `POST /order/create`، نه مسیر عمومی سفارش). نبودنش یعنی رفتار قبلی: هیچ جست‌وجو و ذخیره‌ای
  انجام نمی‌شود و هر فراخوانی سفارش جدید می‌سازد.
- هر سفارشِ ساخته‌شده با کلید، یک fingerprint از بدنهٔ اعتبارسنجی‌شده (بدون خود کلید، با
  کلیدهای مرتب) ذخیره می‌کند؛ سفارش بدون کلید هیچ‌کدام را ذخیره نمی‌کند. درخواست تکراری با همان کلید و همان بدنه، همان سفارش قبلی را با همان پیام
  `order.order_created` برمی‌گرداند (وضعیت فعلی سفارش و `cancelToken` اصلی)، بدون هیچ
  اثر جانبی: شمارهٔ سفارش جدید، تخفیف، مشتری، بدهی، پیامک/پوش و cache دست نمی‌خورند.
- همان کلید با بدنهٔ متفاوت (حتی ترتیب اقلام) → `409` با کلید
  `order.create_idempotency_conflict` در هر دو لوکال.
- دامنهٔ کلید به ازای هر کسب‌وکار است (`userId` مالک): کلید کسب‌وکار دیگر برای شما نامرئی
  است و هرگز `409` یا خواندن سفارش دیگری نمی‌دهد. توکن کارمند از دامنهٔ مالک استفاده می‌کند؛
  replay سفارشی خارج از صندوق‌های تخصیص‌یافته همان `404 order.order_not_found` است (قبل از
  بررسی fingerprint، بدون بررسی مجدد شیفت).
- همزمانی: برندهٔ رقابت ایندکس یکتا همان replay را برمی‌گرداند؛ برخورد کلید هرگز retry
  نمی‌شود (فقط برخورد `orderNumber`).
- کلاینت: کلید را یک‌بار برای هر submit بسازید (`crypto.randomUUID()`) و در همهٔ تلاش‌های
  همان submit دوباره استفاده کنید.

## پرداخت چندبخشی سفارش (`POST /order/tender`)

- ثبت یک پرداخت (tender) روی سفارش: `orderId` (UUID)، `method` (`cash`/`card`/`credit`/
  `online`)، `amount` (ریال صحیح، ۱ تا ماندهٔ قابل پرداخت)، `idempotencyKey` (اجباری، ۱ تا ۱۰۰
  کاراکتر بعد از trim) و `gatewayRef` اختیاری (حداکثر ۱۰۰). هر فیلد اضافی ۴۰۰ است.
- پاسخ `201` با `order.tender_registered`: ردیف `tender`، `orderNumber`، `total`، `paidAmount`،
  `remaining`، `isPaid` و `status` فعلی سفارش.
- `paidAmount` جمع کل tenderهای سفارش است (ناخالص؛ بازپرداخت یا تسویهٔ بدهی آن را عوض نمی‌کند) و
  `remaining = max(0, total - paidAmount)`. پرداخت جزئی مجاز است.
- بیشتر از مانده ۴۰۰ `order.tender_amount_invalid`؛ سفارش کاملاً پرداخت‌شده ۴۰۰
  `order.tender_already_paid`؛ سفارش لغوشده ۴۰۰ `order.tender_order_cancelled`؛ سفارش دیگری یا
  خارج از صندوق‌های کارمند ۴۰۴ `order.order_not_found`.
- وقتی این پرداخت `isPaid` را true کند و وضعیت `served` باشد، همان تراکنش سفارش را با قاعدهٔ
  موجود به `completed` می‌برد و میز آزاد می‌شود؛ از وضعیت‌های آشپزخانه‌ای هرگز پرش نمی‌کند.
- tender `credit` فقط برای سفارش اعتباری دارای ردیف بدهی ثبت می‌شود و از ماندهٔ بدهی بیشتر نمی‌شود
  (`order.tender_credit_unavailable` / `order.tender_amount_invalid`). هر tender غیرنقدی روی
  سفارش دارای بدهی، همان مبلغ را در تراکنش از بدهی تسویه می‌کند؛ هیچ tender ای ردیف بدهی نمی‌سازد.
- idempotency: تکرار همان `(orderId, idempotencyKey)` همان tender اصلی را با وضعیت فعلی سفارش
  برمی‌گرداند (بدون audit یا جابه‌جایی بدهی)؛ همان کلید با مبلغ/روش متفاوت ۴۰۹
  `order.tender_idempotency_conflict`.
- `GET /order/:id` (فقط جزئیات) حالا `paidAmount`، `remaining`، `isPaid` و `tenders` (قدیمی‌ترین
  اول) را هم دارد؛ فهرست‌ها، فید و `/admin/order/:id` تغییر نمی‌کنند.

## پرداخت آنلاین سفارش (`POST /order/payment/initiate` و `POST /order/payment/verify`)

- `initiate` (JWT، `orders:write`، ۲۰/دقیقه) فقط `orderId` می‌گیرد؛ **مبلغ از سرور** است
  (ماندهٔ قابل پرداخت = `max(0, total - paidAmount)`)، نه از کلاینت. پاسخ ۲۰۱ با
  `order.payment_initiated`: `intentId`، `orderId`، `orderNumber`، `trackId`، `paymentUrl`،
  `amount`.
- `verify` عمومی است (۶۰/دقیقه، `200` برای هر نتیجهٔ مدیریت‌شده) و پارامترهای کالبک زیبال را
  می‌گیرد: `trackId` (الزامی، عددی) و `success` (`1`/`0`، اختیاری) و `status` و `orderId`
  (اختیاری)؛ سفارش از روی `trackId` یکتا پیدا می‌شود، نه شناسهٔ کلاینت.
  کلاینت پس از بازگشت از درگاه، همان پارامترها را به این مسیر می‌فرستد.
- پاسخ موفق `order.payment_verified` با `status: 'paid'`، `paidAmount`، `remaining`، `isPaid`،
  `orderStatus`، `tenderId`، `refId` و `redirectUrl`؛ پاسخ ناموفق `order.payment_failed` با
  `status: 'failed'` و وضعیت فعلی سفارش. هر دو `redirectUrl` صفحهٔ نتیجهٔ فرانت را می‌دهند.
- ماشین حالت intent: `pending` → `verified` | `failed`. فقط callback تأییدشدهٔ درگاه آن را
  `verified` می‌کند و تنها تأیید درگاه می‌تواند tender بسازد؛ callback تکراری idempotent است و
  tender دوم نمی‌سازد.
- خطاها: `404 order.payment_not_found` (trackId ناشناخته)،
  `409 order.payment_not_pending` / `409 order.payment_amount_changed` /
  `409 order.payment_pending` (درخواست پرداخت دیگری در جریان است),
  `400 order.tender_order_cancelled`، `502 order.payment_verify_failed` (قطعی درگاه، قابل تلاش مجدد)،
  `503 order.payment_gateway_not_configured` (مرچنت تست زیبال در محیط production هرگز ارزش واقعی فعال نمی‌کند).
- پرداخت آنلاین فقط از همین مسیر ثبت می‌شود: `POST /order/tender` با `method: 'online'` ۴۰۰
  `order.tender_online_requires_verification` است.
- واحد مبلغ‌ها همان واحد ذخیره‌شدهٔ برنامه است (همان `Order.total`؛ آداپتر درگاه خودش تبدیل را
  انجام می‌دهد) و کلید `amount` هرگز از کلاینت پذیرفته نمی‌شود.

## باشگاه امتیازی مشتریان (`GET /customer/:id/points` و تنظیمات loyalty)

- تنظیمات روی ردیف کسب‌وکار است (`GET /user/me`؛ نوشتن با `POST /user/update` و
  `POST /admin/user/:id`): `loyaltyEnabled`، `loyaltyEarnRate` (basis point، ۱۰۰ = ۱٪)،
  `loyaltyRedemptionValue` (ارزش یک امتیاز به واحد پول) و `loyaltyExpiryDays` (۰ = بدون انقضا).
- کسب امتیاز: فقط وقتی سفارش `completed` می‌شود (هر سه مسیر: تغییر وضعیت، ثبت tender و تأیید
  پرداخت آنلاین)، داخل همان تراکنش، برای مشتری زندهٔ همان کسب‌وکار:
  `base = max(0, subtotal - discount)` و `points = floor(base * rate / 10000)`؛ انعام، حق سرویس و
  مالیات حساب نمی‌شوند. کمتر از ۱ امتیاز نوشته نمی‌شود.
- دفتر امتیازها فقط-افزودنی است و هر ردیف `reference` یکتا دارد (`earn:<orderId>` و…)، پس
  replay هرگز دو بار امتیاز نمی‌دهد. سفارش لغوشده امتیاز نمی‌گیرد.
- خواندن مانده: `GET /customer/:id/points` (JWT، `customers:read`) با `page`/`limit`/`reason`؛
  پاسخ `balance` (جمع delta)، `expiringSoon` (امتیازهای ۳۰ روز آینده) و `entries` صفحه‌بندی‌شده.
  پلن بدون loyalty → ۴۰۳ `subscription.plan_limit_exceeded` با `requiredPlan`؛ مشتری دیگران →
  ۴۰۴ `customer.customer_not_found`.
- پلن‌های plus/pro قابلیت loyalty را دارند؛ اگر loyalty خاموش یا نرخ صفر باشد کسب امتیاز بی‌صدا
  رد می‌شود و هرگز تکمیل سفارش را نمی‌اندازد.
- خرج کردن امتیاز هنگام ساخت سفارش (#323): فقط `POST /order/create` (مالک/کارمند احراز هویت‌شده)
  فیلد اختیاری `pointsToRedeem` (عدد صحیح، حداقل ۱) را می‌پذیرد؛ کلاینت فقط **امتیاز** می‌فرستد
  و مبلغ تخفیف سمت سرور از `loyaltyRedemptionValue` حساب می‌شود (هرگز `discount` یا `total` از
  کلاینت پذیرفته نمی‌شود). `null` مثل نبودن فیلد است و مثل آن در fingerprint می‌آید.
- `POST /order/public/:slug` در این برش امتیاز خرج نمی‌کند: این مسیر عمومی است و هویت مشتری را
  تأیید نمی‌کند؛ هر کسی با دانستن شماره تلفن می‌توانست امتیازهای آن مشتری را خرج کند (و پاسخ
  خطا به یک اوراکل مانده تبدیل می‌شد). `pointsToRedeem` در DTO عمومی وجود ندارد و مثل هر فیلد
  ناشناخته ۴۰۰ می‌گیرد؛ سرویس هم مستقل از DTO آن را نادیده می‌گیرد. باز کردن این قابلیت برای
  خرید عمومی به #324 (تأیید هویت مشتری با OTP/نشست مشتری) موکول شده است.
- پیش‌شرط‌ها: سفارش باید به مشتری وصل باشد (`customerId` یا `customerPhone`)، برنامهٔ loyalty
  روشن باشد و پلن هم قابلیت loyalty را داشته باشد. مبلغ تخفیف
  `points * loyaltyRedemptionValue` است و باید از `net = subtotal - تخفیف کد تخفیف` بیشتر
  نباشد؛ امتیاز درخواستی هم نباید از ماندهٔ مشتری بیشتر باشد. هر تخلف ۴۰۰ است و **هیچ
  نوشتنی** انجام نمی‌شود: نه سفارشی ساخته می‌شود نه امتیازی کم می‌شود (کل تراکنش برمی‌گردد).
- کسر امتیاز هم‌زمان با ساخت سفارش و در همان تراکنش نوشته می‌شود: یک ردیف دفتر با
  `reason: redeem`، `delta` منفی و `reference: redeem:<orderId>`، پس replay سفارش
  (کلید idempotency) امتیاز را دوباره کم نمی‌کند. ردیف مشتری با `FOR UPDATE` قفل و درج با
  گارد `SUM(delta) >= points` انجام می‌شود، پس دو درخواست هم‌زمان نمی‌توانند بیشتر از مانده
  خرج کنند.
- مبلغ خرج‌شده در همان فیلدهای موجود `discount` و `total` سفارش می‌نشیند:
  `discount = تخفیف کد + amount` و
  `total = net + serviceCharge + tax + tip - amount` (حق سرویس و مالیات مثل قبل روی `net`
  قبل از امتیاز حساب می‌شوند). پایهٔ کسب امتیاز هنگام تکمیل `subtotal - discount` است، پس
  روی مبلغی که با امتیاز پرداخت شده دوباره امتیاز داده نمی‌شود.
- `pointsToRedeem` بخشی از بدنهٔ اعتبارسنجی‌شده است، پس در fingerprint کلید idempotency هم
  هست: همان `idempotencyKey` با امتیاز متفاوت → ۴۰۹ `order.create_idempotency_conflict`.
- خطاهای ۴۰۰ (هر دو لوکال): `order.redeem_points_invalid` (غیرصحیح یا کمتر از ۱)،
  `order.redeem_customer_required` (بدون لینک مشتری)، `order.loyalty_disabled` (برنامه خاموش
  یا پلن بدون loyalty)، `order.redeem_value_zero` (ارزش هر امتیاز صفر)،
  `order.redeem_exceeds_total` (مبلغ امتیاز بیشتر از net) و
  `order.redeem_insufficient_points` (بیشتر از مانده).
- بازگشت امتیاز هنگام لغو سفارش در این برش انجام نمی‌شود؛ فقط کد تخفیف آزاد می‌شود.

## فید سفارش‌ها (`GET /orders/feed`)

پولینگ دلتای تختهٔ زنده. وقتی تغییرهای یک بازه از `limit` بیشتر شوند، کلاینت
«قدم» (walk) می‌خواند: صفحه‌های پشت‌سرهم تا `hasMore=false`.

### درخواست

| پارامتر | نوع | الزام | معنی |
| --- | --- | --- | --- |
| `since` | ISO 8601 | اختیاری | کف بازه، **شامل خود مقدار**: `updatedAt >= since`. در تمام یک قدم ثابت می‌ماند. |
| `cursorUpdatedAt` | ISO 8601 | اختیاری (با `cursorId`) | `updatedAt` آخرین ردیف صفحهٔ قبل. |
| `cursorId` | UUID | اختیاری (با `cursorUpdatedAt`) | `id` آخرین ردیف صفحهٔ قبل. |
| `limit` | عدد صحیح ۱..۱۰۰ | اختیاری، پیش‌فرض ۲۰ | اندازهٔ صفحه. |

`cursorUpdatedAt` و `cursorId` یا هر دو می‌آیند یا هیچ‌کدام. یکی بدون دیگری →
۴۰۰ (`validation.isDateString` / `validation.isUuid`). هر دو را **همان‌طور که
سرور داد** برگردانید؛ کلاینت آن‌ها را نمی‌سازد و مرتب نمی‌کند.

### ترتیب و برش

- ترتیب همیشه `updatedAt DESC, id DESC` است (همان `uuid` بایت‌به‌بایتِ Postgres).
- صفحهٔ اول: `updatedAt >= since` (اگر `since` آمده باشد).
- صفحهٔ بعد: همان کف، به‌علاوهٔ
  `updatedAt < cursorUpdatedAt OR (updatedAt = cursorUpdatedAt AND id < cursorId)`.
- یک ردیف بیشتر از `limit` خوانده می‌شود تا `hasMore` بدون شمارش دوم معلوم شود؛
  آن ردیف به کلاینت داده نمی‌شود.

### پاسخ (`data`)

| فیلد | نوع | معنی |
| --- | --- | --- |
| `serverTime` | string | مهر سرور **قبل از** خواندن این صفحه. |
| `hasChanges` | boolean | `updated` خالی نیست. |
| `updated` | array | حداکثر `limit` ردیف؛ همان ۹ فیلد فعلی. |
| `hasMore` | boolean | ردیف دیگری در همین بازه هست. |
| `nextCursorUpdatedAt` | string \| null | کِرسر ادامه؛ `null` وقتی `hasMore=false`. |
| `nextCursorId` | string \| null | همان. |
| `summary` | object | خلاصهٔ شمارنده‌ها. |

### قانون کلاینت‌ها

- در طول یک قدم `since` را **عوض نکنید**؛ برای صفحهٔ بعد همان `since` و
  `nextCursorUpdatedAt`/`nextCursorId` صفحهٔ قبل را بفرستید.
- فقط وقتی `hasMore=false` شد: `since` را به `serverTime`ِ **اولین** پاسخ همان
  قدم برسانید و کِرسر را پاک کنید. `serverTime` صفحه‌های بعدی می‌تواند
  به‌روزرسانی هم‌زمانی را که وسط قدم از کنارش گذشته‌ایم جا بیندازد.
- ردیف‌ها را با `id` یکسان‌سازی کنید: مرز `since` شامل است و ردیف مرزی بین دو
  قدم تکرار می‌شود.
- سرور قدیمی (پاسخ بدون `nextCursor*`): کِرسر نفرستید، با `hasMore=true` حلقه را
  قطع کنید و `since` را نگه دارید.
- کِرسر منقضی نمی‌شود (کلید‌محور و بی‌حالت است). کِرسرِ حذف‌شده یا از سرور دیگر
  هم فقط یک مرز ترتیب است؛ نه ۴۰۴ دارد نه بررسی مالکیت.

### مثال

```http
GET /orders/feed?since=2026-12-11T08:00:00.000Z&limit=2
```

```json
{
  "success": true,
  "data": {
    "serverTime": "2026-12-11T08:05:00.000Z",
    "hasChanges": true,
    "updated": [
      { "id": "b1...", "orderNumber": "A-1042", "status": "preparing", "updatedAt": "2026-12-11T08:04:59.123Z" },
      { "id": "a9...", "orderNumber": "A-1041", "status": "ready", "updatedAt": "2026-12-11T08:04:59.123Z" }
    ],
    "hasMore": true,
    "nextCursorUpdatedAt": "2026-12-11T08:04:59.123Z",
    "nextCursorId": "a9...",
    "summary": {}
  },
  "message": "آخرین وضعیت سفارش‌ها بررسی شد.",
  "statusCode": 200
}
```

صفحهٔ بعد:

```http
GET /orders/feed?since=2026-12-11T08:00:00.000Z&cursorUpdatedAt=2026-12-11T08:04:59.123Z&cursorId=a9...&limit=2
```

با `hasMore=false` در پاسخ، `since` به `2026-12-11T08:05:00.000Z` (همان
`serverTime` صفحهٔ اول) می‌رسد.

## به‌روزرسانی

- تغییر wire → این سند + `endpoints.md` + `errors.md` + contract agent

</div>
