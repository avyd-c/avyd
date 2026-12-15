# خطاها (Errors)

<div dir="rtl">

## کدهای وضعیت

| کد | معنی | مثال |
| --- | --- | --- |
| 400 | ورودی نامعتبر (ValidationPipe) | فیلد اضافی، نوع اشتباه |
| 401 | احراز هویت ناموفق / توکن منقضی | |
| 403 | دسترسی رد شد — نقش یا قابلیت، یا سقف پلن (مالکیت همیشه ۴۰۴ است) | `subscription.plan_limit_exceeded` (+`requiredPlan`)، `auth.forbidden` |
| 404 | منبع یافت نشد / عدم مالکیت | |
| 409 | تعارض با وضعیت موجود (مثلاً کلید idempotency با بدنهٔ دیگر) | `order.create_idempotency_conflict`، `order.tender_idempotency_conflict`، `order.payment_not_pending`، `order.payment_amount_changed`، `order.payment_pending` |
| 429 | محدودسازی (throttle) | |
| 500 | خطای داخلی | |
| 502 | خطای درگاه بالادستی (قابل تلاش مجدد) | `order.payment_verify_failed` |
| 503 | سرویس موقتاً در دسترس نیست (Redis) | `order.payment_gateway_not_configured` |

## پوشش خطا

```json
{ "success": false, "data": null, "message": "پیام i18n", "statusCode": 404 }
```

## محدودسازی (Throttling)

- opt-in: فقط مسیرهای دارای `@Throttle()` یا `@UseGuards(ThrottlerGuard)`.
- پیش‌فرض: ۵ req/min.
- `POST /auth/refresh`: ۲۰/min.

## پیام‌ها

همهٔ پیام‌ها از i18n (`backend/src/i18n/{fa,en}/`). خطاهای class-validator با `', '` جمع می‌شوند.

## به‌روزرسانی

- کد وضعیت جدید → این سند

</div>
