# متغیرهای محیطی (Environment)

<div dir="rtl">

## بک‌اند (`backend/.env` از `.env.sample`)

| متغیر | توضیح |
| --- | --- |
| `DATABASE_URL` | آدرس PostgreSQL (Prisma) |
| `REDIS_HOST`, `REDIS_PORT` | Redis |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | JWT |
| `COOKIE_SECURE`, `COOKIE_SAMESITE` | تنظیمات کوکی |
| `CORS_ORIGIN` | origin فرانت‌اند |
| `PORT` | پورت بک‌اند (پیش‌فرض 5000) |
| `UPLOAD_DIR` | مسیر آپلود |

## فرانت‌اند (`frontend/.env.local`)

| متغیر | توضیح |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | آدرس API (مثلاً http://localhost:5000 یا /api) |
| `NEXT_PUBLIC_ASSISTANT_DEMO` | سوییچ build-time دموی دستیار؛ پیشفرض `false` (بدون عدد ساختگی). `true` فقط برای محیط دمو، همراه برچسب. تغییر آن نیاز به rebuild دارد. |

## Production (root `.env`)

همهٔ config production در یک فایل root `.env` (gitignored). نگاه کنید به `scripts/preflight.sh`.

## به‌روزرسانی

- متغیر جدید → این جدول + `.env.sample`

</div>
