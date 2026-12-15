# پیام‌رسانی و آپلود

<div dir="rtl">

## پیام‌رسانی (`messaging/`)

- استراتژی OTP و تبلیغاتی + آداپتور SMS/Email/Web Push/FCM Push.
- آداپتورهای: console (dev), Melipayamak (SMS), SMTP (Email), Web Push (VAPID), FCM HTTP v1 (service account، بدون وابستگی npm).
- بدون کنترلر (service فقط) — issue #57 (پیام‌رسانی مشتری) باز.
- OTP در لاگ چاپ نمی‌شود (issue #31/#78 بسته).

## آپلود (`upload/`)

- آپلود تصویر، اعتبارسنجی، بهینه‌سازی (sharp، ضلع بلند ۱۶۰۰).
- `@fastify/multipart` + `@fastify/static` (سرو `/uploads/`).
- آپلود sync fs در مسیر درخواست — issue #8 (باز).
- نوار پیشرفت + cancel — issue #98/#99/#100 (باز).

## i18n

- `nestjs-i18n`، fallback `fa`.
- رزولوکنرها: `?lang` → `x-lang` → `Accept-Language`.
- فایل‌ها: `backend/src/i18n/{fa,en}/*.json`.
- هر کلید جدید باید در هر دو زبان اضافه شود.

## به‌روزرسانی

- آداپتور جدید → این سند
- کلید i18n جدید → هر دو locale

</div>
