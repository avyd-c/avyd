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
| `ZIBAL_MERCHANT_ID` | درگاه زیبال. خالی یعنی مرچنت تست زیبال (`zibal`) و فقط برای dev/staging است؛ production باید merchant id واقعی داشته باشد (#4) |
| `PORT` | پورت بک‌اند (پیش‌فرض 5000) |
| `UPLOAD_DIR` | مسیر آپلود |

## فرانت‌اند (`frontend/.env.local`)

| متغیر | توضیح |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | آدرس API (مثلاً http://localhost:5000 یا /api) |
| `NEXT_PUBLIC_ASSISTANT_DEMO` | سوییچ build-time دموی دستیار؛ پیشفرض `false` (بدون عدد ساختگی). `true` فقط برای محیط دمو، همراه برچسب. تغییر آن نیاز به rebuild دارد. |

## Production (root `.env`)

همهٔ config production در یک فایل root `.env` (gitignored). نگاه کنید به `scripts/preflight.sh`.

- یک `ZIBAL_MERCHANT_ID` واقعی الزامی است: مرچنت تست زیبال (`zibal`، وقتی متغیر خالی است) پاسخ `verify` خودش را «پرداخت‌شده» می‌شمارد و پلن پولی را رایگان فعال می‌کند (#4). `preflight.sh` این را فقط وقتی `DEPLOY_PROFILE=server-production` صریح باشد FAIL می‌کند و برای هر پروفایل دیگری WARN می‌دهد. startup با `NODE_ENV=production` روی مرچنت تست یک `Logger.error` صریح می‌نویسد و گارد پرداخت سفارش در محیط production پرداخت را رد می‌کند.

## به‌روزرسانی

- متغیر جدید → این جدول + `.env.sample`

</div>
