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
| `ZARINPAL_SANDBOX`, `ZARINPAL_MERCHANT_ID` | درگاه زرین‌پال. `ZARINPAL_SANDBOX` فقط برای dev است؛ production باید `false` باشد و merchant id واقعی داشته باشد (#4) |
| `PORT` | پورت بک‌اند (پیش‌فرض 5000) |
| `UPLOAD_DIR` | مسیر آپلود |

## فرانت‌اند (`frontend/.env.local`)

| متغیر | توضیح |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | آدرس API (مثلاً http://localhost:5000 یا /api) |
| `NEXT_PUBLIC_ASSISTANT_DEMO` | سوییچ build-time دموی دستیار؛ پیشفرض `false` (بدون عدد ساختگی). `true` فقط برای محیط دمو، همراه برچسب. تغییر آن نیاز به rebuild دارد. |

## Production (root `.env`)

همهٔ config production در یک فایل root `.env` (gitignored). نگاه کنید به `scripts/preflight.sh`.

- `ZARINPAL_SANDBOX=false` و یک `ZARINPAL_MERCHANT_ID` واقعی الزامی است: درگاه sandbox پاسخ `verify` خودش را «پرداخت‌شده» می‌شمارد و پلن پولی را رایگان فعال می‌کند (#4). `preflight.sh` این را فقط وقتی `DEPLOY_PROFILE=server-production` صریح باشد FAIL می‌کند و برای هر پروفایل دیگری WARN می‌دهد. `docker-compose.yml` هیچ پیش‌فرضی برای `ZARINPAL_SANDBOX` ندارد (`${ZARINPAL_SANDBOX:?}`) و startup با `NODE_ENV=production` در sandbox یک `Logger.error` صریح می‌نویسد.

## به‌روزرسانی

- متغیر جدید → این جدول + `.env.sample`

</div>
