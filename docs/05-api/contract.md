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
  `discount = min(max(raw, 0), subtotal)` و `total = subtotal - discount` (می‌تواند صفر شود).
- پاسخ: همان `order.order_created` با `subtotal`، `discount`، `total` و `discountCode` (فقط وقتی کد اعمال شده باشد).
- خطاها (۴۰۰، کلید i18n در هر دو لوکال): `order.discount_invalid` (ناشناخته/غیرفعال)،
  `order.discount_expired`، `order.discount_used_up`، `order.discount_not_applicable`.
- مصرف کد اتمیک با ساخت سفارش در همان تراکنش است؛ لغو سفارش (عمومی یا `POST /order/status` به
  `cancelled`) دقیقاً یک‌بار آزاد می‌کند. کدهای اشتراک (`applicablePlans`) در مسیر سفارش نادیده
  گرفته می‌شوند و کد سفارشی در مسیر خرید اشتراک رد می‌شود.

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
