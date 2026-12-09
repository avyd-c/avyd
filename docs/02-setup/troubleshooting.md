# عیب‌یابی (Troubleshooting)

<div dir="rtl">

## خطاهای پرتکرار

| خطا | علت | راه‌حل |
| --- | --- | --- |
| Backend boot نمی‌شود | Redis/PostgreSQL در دسترس نیست | سرویس‌ها را اجرا کنید |
| کوکی ذخیره نمی‌شود | `secure: true` روی http | `COOKIE_SECURE=false` |
| 400 Unknown property | ValidationPipe strict | فیلد اضافی را حذف کنید |
| Frontend build fail | type error | `npm run build` را بخوانید |
| CORS error | `CORS_ORIGIN` نادرست | تنظیم کنید |
| Upload 404 | `/uploads` serve نمی‌شود | `@fastify/static` را بررسی کنید |

## به‌روزرسانی

- خطای جدید → این جدول

</div>
