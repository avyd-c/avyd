<div align="center">

![آوید](./frontend/public/logo-128.png)

**سامانهٔ مدیریت و ارائهٔ منوی دیجیتال برای کافه‌ها و رستوران‌ها**

`منو دیجیتال` · `سفارش آنلاین` · `پنل مدیریت` · `فارسی و راست‌به‌چپ`

[![CI](https://github.com/avyd-c/avyd/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/avyd-c/avyd/actions/workflows/ci.yml)

</div>

---

## 📖 معرفی پروژه

**آوید** یک سامانهٔ SaaS برای ساخت، اشتراک‌گذاری و مدیریت منوی دیجیتال کافه‌ها و
رستوران‌هاست. هر مجموعه یک منوی اختصاصی با آدرس عمومی می‌سازد؛ مشتری منو را می‌بیند،
سفارش ثبت می‌کند و وضعیت آن را پیگیری می‌کند، و مدیر مجموعه هم‌زمان سفارش‌ها را
می‌بیند، منو و موجودی را مدیریت می‌کند.

**برای مشتری:**

* مشاهدهٔ منوی دیجیتال مجموعه به زبان‌های پشتیبانی‌شده (فارسی، انگلیسی، عربی، ترکی)
* ثبت سفارش با نوع **حضوری / بیرون‌بر / ارسال**
* پیگیری وضعیت سفارش با کد رهگیری
* مشاهدهٔ تاریخچهٔ سفارش‌های خود

**برای مدیر مجموعه:**

* ساخت و ویرایش منو، دسته‌بندی و آیتم‌ها با تصاویر و توضیحات چندزبانه
* انتخاب تم منو (`classic` / `midnight`) و زبان‌های نمایش
* مدیریت سفارش‌ها و تغییر وضعیت آن‌ها در چرخهٔ مشخص
* مدیریت موجودی: کالا، دسته‌بوده، رسپه (Recipe)، مصرف FIFO، ارزش‌گذاری و هشدار کمبود
* تنظیمات حساب، امنیت، ظاهر، اعلان‌ها و زبان
* پنل مدیریت کاربران، پلن‌ها و اشتراک‌ها

---

## 🏗 معماری

این مخزن **چهار بستهٔ مستقل** است (سه npm + یک Flutter) و **workspace ریشه ندارد**؛
هیچ دستوری را از ریشه اجرا نکنید، همیشه داخل `backend/`، `frontend/`، `admin/` یا
`mobile/` کار کنید. تنها فایل‌های مشترک، پیکربندی Nginx (`nginx/`) و فایل‌های Compose ریشه‌اند.

```
پورت ۸۰۸۰ (یا $NGINX_PORT)
            │
        ┌───▼────┐   /api/*   ──▶  backend:5000   (پیشوند /api حذف می‌شود)
        │  Nginx  │   /admin/* ──▶  admin:3100
        └───┬────┘   /*        ──▶  frontend:3000
            │
   app network (bridge)
     ├── postgres:5432 (حجم: postgres-data)
     ├── redis:6379    (حجم: redis-data)
     ├── backend:5000  (حجم: uploads-data برای /app/uploads)
     ├── frontend:3000
     └── admin:3100
```

* **فقط Nginx** پورت میزبان را منتشر می‌کند؛ سرویس‌های دیگر فقط روی شبکهٔ داخلی
  با نام سرویس در دسترس‌اند.
* بک‌اند هیچ پیشوند `/api` ندارد؛ Nginx با `rewrite` آن را حذف می‌کند
  (`/api/auth/login` → `/auth/login`).
* آدرس API در فرانت‌اند نسبی است (`NEXT_PUBLIC_API_URL=/api`)، بنابراین در هر دو
  محیط توسعه و تولید از همان مسیر عبور می‌کند.

### بک‌اند — `backend/`

NestJS 11 روی **Fastify** (نه Express)، Prisma + PostgreSQL، Redis.

| موضوع | پیاده‌سازی |
| --- | --- |
| فریم‌ورک | NestJS 11 + `@nestjs/platform-fastify` |
| دیتابیس | PostgreSQL 16 (`postgres:16-alpine`) + Prisma 7 |
| کش | Redis 7 (`@keyv/redis` + `createKeyv` در `backend/src/cache/cache-options.ts`) |
| احراز هویت | JWT (دسترسی + تمدید) + Passport، هر دو توکن در کوکی `httpOnly` |
| اعتبارسنجی | `class-validator` + `ValidationPipe` با `whitelist` و `forbidNonWhitelisted` |
| بین‌المللی‌سازی | `nestjs-i18n` با فایل‌های `fa` و `en` (fallback: `fa`) |
| آپلود | `@fastify/multipart` + `sharp`، سرو شده از مسیر `/uploads/` |
| محدودسازی درخواست | `@nestjs/throttler` (به‌ازای هر route، نه سراسری) |
| تست | Jest + Supertest، فایل `*.spec.ts` هم‌نشان با کد |

ماژول‌های دامنه: `auth/`، `user/`، `menu/`، `order/`، `inventory/`، `admin/`،
`subscription/`، `upload/`، `messaging/`، `common/`، `i18n/`.

### فرانت‌اند — `frontend/`

Next.js 16 (App Router) + React 19 + Tailwind CSS 4 + Redux Toolkit.

| موضوع | پیاده‌سازی |
| --- | --- |
| فریم‌ورک | Next.js 16 (App Router) + React 19 |
| استایل | Tailwind CSS 4 + فونت Vazirmatn + تم روشن/تیره (`next-themes`) |
| وضعیت سرور | Redux Toolkit (`createSlice` + `createAsyncThunk`) در `src/store/<domain>/` |
| احراز هویت | کوکی `HttpOnly` + `withCredentials`؛ هیچ هدر `Authorization` و هیچ توکنی در JS |
| فرم‌ها | `react-hook-form` + `zod` از طریق `@hookform/resolvers` |
| کلاینت HTTP | `src/libs/axios.ts` (تنها نمونهٔ مجاز axios) با تلاش مجدد خودکار `POST /auth/refresh` روی ۴۰۱ |
| UI | `lucide-react`، `react-toastify` (RTL)، `framer-motion`، `radix-ui` |
| نمودار و نقشه | `chart.js` / `react-leaflet` |
| مسیرها | صفحهٔ اصلی، ورود، منوی عمومی و تسویه، پیگیری سفارش، داشبورد و زیرشاخه‌ها |

> **نکته:** `@tanstack/react-query`، `next-auth` و `js-cookie` از `package.json` حذف
> شده‌اند و نباید دوباره اضافه شوند؛ در `frontend/src` هم استفاده نمی‌شوند. منبع حقیقتِ
> وضعیت سرور، thunkهای Redux است. در این پروژه هیچ `QueryClientProvider` یا فریم‌ورک
> تستی وجود ندارد.

### اپ اندروید — `mobile/` _(فاز بیس)_

Flutter 3 / Dart برای پنل **صاحب کسب‌وکار**. انتخاب فناوری با ماتریس گزینه‌ها و
ریسک‌ها در [`docs/09-mobile/why-flutter.md`](./docs/09-mobile/why-flutter.md).

| موضوع | پیاده‌سازی |
| --- | --- |
| فریم‌ورک | Flutter (Dart) · پلتفرم `android` · بستهٔ `avyd_mobile` |
| معماری | `lib/core/` خالص (بدون ویجت) در برابر `lib/features/` ویجت‌دار |
| وضعیت | Riverpod `Notifier` / `FutureProvider`؛ فقط تم و زبان persist می‌شوند |
| احراز هویت | همان کوکی `HttpOnly` سرور — اپ هم **ظرف کوکی** دارد، چون refresh فقط کوکی می‌خواند |
| کلاینت HTTP | `lib/core/network/api_client.dart` (تنها `Dio` مجاز) با refresh تک‌پرواز |
| بلادرنگ | پولینگ ۳۰ ثانیه‌ای `GET /orders/feed` با watermark و عقب‌نشینی |
| متن و تم | `gen_l10n` (`fa` + `en`) · Vazirmatn · تم روشن/تیره با توکن‌های وب |
| پیکربندی | فقط `--dart-define` — اپ **فایل `.env` ندارد** |

> **در فاز سفارش‌هاست:** هسته، ورود، تم، فید، دستیار و صفحه‌های سفارش/منو/بدهی
> آماده‌اند؛ **صفحه‌های انبار ندارد**، **ثبت push در اپ ندارد** و **job سی‌آی ندارد**. فازبندی و معیار پذیرش:
> [`docs/09-mobile/roadmap.md`](./docs/09-mobile/roadmap.md).

---

## 📁 ساختار پوشه‌ها

```
.
├── backend/                  # بستهٔ مستقل npm — NestJS/Fastify
│   └── src/
│       ├── main.ts           # bootstrap، CORS، ValidationPipe، ThrottlerSkipGuard
│       ├── app.module.ts     # ریشهٔ ماژول‌ها
│       ├── <domain>/         # auth, user, menu, order, inventory, admin, …
│       ├── common/           # فیلترها، اینترسپتور، گاردها، دکوراتورها
│       └── i18n/{fa,en}/     # ۲۶ namespace
├── frontend/                 # بستهٔ مستقل npm — Next.js App Router
│   └── src/
│       ├── app/              # مسیرها (page.tsx)
│       ├── components/       # UI مشترک، فرم‌ها، داشبورد
│       ├── features/<domain>/# اسکیماهای zod و فرم‌های هر دامنه
│       ├── store/<domain>/   # action.ts + <domain>Slice.ts
│       ├── libs/axios.ts     # تنها کلاینت HTTP
│       └── types/            # ApiResponse<T> و تایپ‌های مشترک
├── admin/                    # SPA ادمین — Vite + React + Zustand، زیر /admin/
├── mobile/                   # بستهٔ مستقل Flutter — اپ اندروید صاحب کسب‌وکار
│   ├── lib/
│   │   ├── core/             # شبکه، نشست، فید سفارش، تم، فرمت — بدون ویجت
│   │   ├── features/         # صفحه‌ها (assistant, auth, debts, menu, orders)
│   │   ├── app/              # MaterialApp.router، مسیرها، ترجمهٔ خطا
│   │   └── l10n/             # ‎*.arb و خروجی gen_l10n
│   └── test/                 # تست‌های pure، آینهٔ lib/
├── docs/                     # مستندات رسمی پروژه (شماره‌گذاری‌شده — ببینید زیر)
├── nginx/nginx.conf          # reverse proxy مشترک دو استک
├── docker-compose.yml        # استک production
├── docker-compose.dev.yml    # استک development (watch + HMR)
├── scripts/                  # preflight · deploy · rollback · backup · update · next-batch
├── .github/workflows/        # CI (lint/test/build + image build) و Deploy (SSH روی main)
├── .opencode/                # lead + subagentها، skillها، commandها
└── AGENTS.md                 # قواعد پروژه برای انسان و عامل‌ها
```

---

## 📚 مستندات

مستندات کامل پروژه در [`docs/`](./docs/) است — از نمای کلی و راه‌اندازی، تا هر
ماژول بک‌اند، مسیرها و state فرانت‌اند، قرارداد HTTP، زیرساخت و گردش‌کار.

| پوشه | موضوع |
| --- | --- |
| [`docs/01-overview/`](./docs/01-overview/) | محصول، معماری، پشتهٔ فناوری |
| [`docs/02-setup/`](./docs/02-setup/) | راه‌اندازی محلی، متغیرهای محیطی، عیب‌یابی |
| [`docs/03-backend/`](./docs/03-backend/) | مدل داده و هر ماژول NestJS |
| [`docs/04-frontend/`](./docs/04-frontend/) | مسیرها، state، فرم‌ها، سیستم طراحی |
| [`docs/05-api/`](./docs/05-api/) | قرارداد HTTP: پوشش، endpointها، خطاها |
| [`docs/06-infrastructure/`](./docs/06-infrastructure/) | Docker، Nginx، استقرار، کیفیت |
| [`docs/07-workflow/`](./docs/07-workflow/) | قواعد توسعه، گردش issue، تیم عامل‌ها |
| [`docs/08-reference/`](./docs/08-reference/) | واژه‌نامه، محدودیت‌های شناخته‌شده |
| [`docs/09-mobile/`](./docs/09-mobile/) | اپ اندروید: چرا Flutter، کتابخانه‌ها، معماری، راه‌اندازی، نقشهٔ راه |

**شروع:** [`docs/README.md`](./docs/README.md) — نقشهٔ کامل، قواعد نگارش و
خواندن پیشنهادی.

> این مستندات **از کد پیروی می‌کنند**، نه برعکس. اگر نکته‌ای با کد ناسازگار
> بود، کد درست است. مغایرت‌های شناخته‌شده در
> [`docs/08-reference/known-gaps.md`](./docs/08-reference/known-gaps.md)
> فهرست شده‌اند.

---

## 🚀 راه‌اندازی محلی

### پیش‌نیازها

* **Node.js 22** و **npm 11** (همان نسخه‌هایی که Dockerfileها pin کرده‌اند؛ فیلد
  `engines` در `package.json` تعریف نشده است)
* **PostgreSQL 16** و **Redis** در دسترس (روی ۱۲۷.۰.۰.۱ کافی است)
* یک مرورگر به‌روز برای فرانت‌اند

<details>
<summary>اجرای PostgreSQL و Redis با Docker (اختیاری)</summary>

```bash
docker run -d --name avyd-postgres -p 5432:5432 \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=avyd postgres:16-alpine
docker run -d --name avyd-redis -p 6379:6379 \
  redis:7-alpine redis-server --appendonly yes \
  --maxmemory 256mb --maxmemory-policy volatile-lru
```

</details>

### ۱) بک‌اند

```bash
cd backend
cp .env.sample .env      # سپس مقادیر secrets و DATABASE_URL را مقداردهی کنید
npm install
npx prisma migrate deploy   # اسکیمای PostgreSQL و دادهٔ اولیهٔ پلن‌ها
npm run start:dev
```

روی `http://localhost:5000` بالا می‌آید. `GET /` فقط لایونس است (envelope با `Hello World!`)؛ بررسی آمادگی واقعی (Prisma و Redis):
`GET /health/ready` — در سلامت 200 و در قطع هر یک از وابستگیها 503 برمیگرداند. healthcheck کامپوز
و smoke دیپلوی از همین route استفاده میکنند.

### ۲) فرانت‌اند

```bash
cd frontend
npm install
npm run dev
```

روی `http://localhost:3000` بالا می‌آید. فرانت‌اند فایل `.env.sample` ندارد
(فایل‌های env در Git نادیده گرفته شده‌اند)؛ متغیر زیر را در `frontend/.env.local`
یا محیط شل قرار دهید:

```bash
NEXT_PUBLIC_API_URL=http://localhost:5000
```

> ⚠️ چون فرانت‌اند و بک‌اند روی دو پورت متفاوت‌اند، `CORS_ORIGIN` در
> `backend/.env` باید `http://localhost:3000` باشد (مقدار پیش‌فرض `.env.sample`).

### پورت‌ها

| سرویس | توسعهٔ محلی | Docker (پشت Nginx) |
| --- | --- | --- |
| بک‌اند (Fastify) | `5000` | `backend:5000` (فقط داخلی) |
| فرانت‌اند (Next.js) | `3000` | `frontend:3000` (فقط داخلی) |
| پنل ادمین (Vite) | `3100` | `admin:3100` (فقط داخلی، سرو شده در `/admin/`) |
| Nginx | — | `8080` (یا `$NGINX_PORT`)؛ TLS اختیاری: `8443` (یا `$NGINX_TLS_PORT`) روی ۴۴۳ |
| PostgreSQL / Redis | `5432` / `6379` | فقط داخلی |

---

## 🔐 متغیرهای محیطی

### `backend/.env` (توسعهٔ محلی)

نمونهٔ آماده در `backend/.env.sample` است. کلیدهای حساس را با مقادیر واقعی جایگزین کنید:

| کلید | پیش‌فرض | توضیح |
| --- | --- | --- |
| `PORT` | `5000` | پورت Fastify |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/avyd` | رشتهٔ اتصال PostgreSQL (Prisma) |
| `REDIS_HOST` / `REDIS_PORT` | `localhost` / `6379` | اتصال Redis |
| `JWT_ACCESS_SECRET` | — | **الزامی** — کلید امضای توکن دسترسی |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | عمر توکن دسترسی |
| `JWT_REFRESH_SECRET` | — | **الزامی** — کلید امضای توکن تمدید |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | عمر توکن تمدید |
| `COOKIE_SECRET` | — | کلید امضای کوکی |
| `COOKIE_DOMAIN` | `localhost` | دامنهٔ کوکی |
| `COOKIE_SECURE` | `false` | روی HTTPS باید `true` باشد |
| `COOKIE_SAMESITE` | `lax` | `lax` \| `strict` \| `none` |
| `CORS_ORIGIN` | `http://localhost:3000` | مبدأ مجاز |

> روی `http://localhost` با `COOKIE_SECURE=true` یا `SameSite=none` مرورگر کوکی را
> ذخیره نمی‌کند؛ برای توسعهٔ محلی این دو را در حالت پیش‌فرض نگه دارید.

### `.env` ریشه (فقط Docker)

یک فایل `.env` در ریشه، تمام تنظیمات استک production را نگه می‌دارد و هرگز commit
نمی‌شود. فایل `.env` دیگری نسازید — استک dev با `--env-file docker-compose.dev.env`
فایل مخصوص خودش را میخواند (فاقد اسرار و commit شده). کلیدها: `NGINX_PORT`،
`NGINX_CONF_FILE` (فقط `nginx.conf` یا `nginx-tls.conf`)، `NGINX_TLS_PORT`، `POSTGRES_USER`،
`POSTGRES_PASSWORD`، `POSTGRES_DB`، `REDIS_HOST`، `REDIS_PORT`، `PORT`،
`JWT_ACCESS_SECRET`، `JWT_ACCESS_EXPIRES_IN`، `JWT_REFRESH_SECRET`،
`JWT_REFRESH_EXPIRES_IN`، `COOKIE_SECRET`، `COOKIE_DOMAIN`، `COOKIE_SECURE`،
`COOKIE_SAMESITE`، `CORS_ORIGIN`، `NEXT_PUBLIC_API_URL`، `ZARINPAL_SANDBOX`،
`ZARINPAL_MERCHANT_ID`، `FRONTEND_URL`.
رشتهٔ `DATABASE_URL` در `docker-compose.yml` از `POSTGRES_*` ساخته می‌شود.

---

## 🐳 اجرا با Docker

```bash
# production (Nginx روی $NGINX_PORT، پیش‌فرض 8080)
docker compose up -d --build
docker compose logs -f
docker compose down            # برای حذف داده‌ها هم -v (هشدار: حجم‌ها پاک می‌شوند)

# development (watch + HMR، دیتابیس avyd_dev و رمزهای مخصوص dev)
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml up --build
```

* **قبل از شروع یکی، دیگری را متوقف کنید** — هر دو استک روی `DEV_NGINX_PORT` گوش می‌دهند.
* استک dev کلیدهای اختصاصی خودش را دارد و از اسرار production استفاده نمی‌کند؛
  خروجی build در volume می‌ماند تا کانتینرهای root فایل‌های root-owned در سورس شما
  جا نگذارند.
* ایمیج‌ها pin شده‌اند: `node:22-bookworm-slim`، `postgres:16-alpine`، `redis:7-alpine`،
  `nginx:1.27-alpine`.
* `docker compose down -v` حجم‌های `postgres-data`، `redis-data` و `uploads-data` را
  حذف می‌کند؛ از آن استفاده نکنید مگر عمداً.

---

## 🔌 قرارداد API

* پایهٔ آدرس در توسعهٔ محلی: `http://localhost:5000` · پشت Nginx: `/api/...`
* **پوشش سراسری پاسخ:** هر پاسخ — از جمله خطاها — با این شکل برمی‌گردد:

  ```json
  { "success": true, "data": {}, "message": "…", "statusCode": 200 }
  ```

  فرانت‌اند آن را با `ApiResponse<T>` در `src/types/api.ts` باز می‌کند. `GET /` هم
  پوشش‌دار است و پاسخ آن JSON است، نه متن ساده.
* **زبان:** `?lang`، هدر `x-lang` یا `Accept-Language`؛ فرانت‌اند `fa` می‌فرستد.
  پیام‌های سمت سرور از `backend/src/i18n/{fa,en}` می‌آیند و هر کلید باید در هر دو
  زبان وجود داشته باشد.
* **الگوی مسیرها:** `GET /`، `GET /:id`، `POST /create`، `POST /update`،
  `DELETE /:id` — در `PUT`/`PATCH` استفاده نمی‌شود (هرچند CORS آن‌ها را مجاز می‌داند).
* **اعتبارسنجی:** `ValidationPipe` با `whitelist` و `forbidNonWhitelisted` — هر فیلد
  اضافه در body یا query یعنی `400`.
* **محدودسازی درخواست:** `ThrottlerSkipGuard` همهٔ مسیرها را رد می‌کند مگر آنکه با
  `@Throttle()` یا `ThrottlerGuard` صریحاً فعال شده باشد؛ سقف پیش‌فرض ۵ درخواست در
  دقیقه (`POST /auth/refresh`: ۲۰ در دقیقه).
* **احراز هویت:** کوکی `httpOnly` برای هر دو توکن؛ ۴۰۱ در فرانت‌اند به
  `POST /auth/refresh` و تلاش مجدد خودکار منجر می‌شود، در غیر این صورت `logout`.

نقاط انتهای اصلی:

| Prefix | دامنه |
| --- | --- |
| `/auth` | ورود با رمز و OTP، تمدید، بازیابی رمز، خروج، `me` |
| `/user` | پروفایل، بررسی تلفن، تأیید ایمیل و شماره |
| `/menu` | منو، دسته‌بندی و آیتم (CRUD) + منوی عمومی `/menu/public/:slug` |
| `/order` | ثبت سفارش عمومی، لغو و پیگیری با توکن، تغییر وضعیت، خلاصهٔ سفارش‌ها |
| `/inventory` | کالا، دسته‌بوده، ورود/مصرف/اصلاح موجودی، تراکنش، ارزش‌گذاری، کمبود و انقضا |
| `/recipe` | رسپه نسخه‌دار، هزینهٔ تمام‌شده، مصرف در فروش |
| `/admin` | کاربران، پلن‌ها، کوپن‌ها، اشتراک‌ها، تحلیل (پنل ادمین زیر `/admin/`) |
| `/uploads` | فایل‌های استاتیک آپلودشده |

---

## 🧪 تست و کنترل کیفیت

CI روی هر push و pull request این دروازه‌ها را اجرا می‌کند (GitHub Actions،
`.github/workflows/ci.yml`): بک‌اند، فرانت‌اند، ادمین و build سه image تولیدی؛
check نهایی `CI success` است. جزئیات در
[`docs/06-infrastructure/ci-cd.md`](./docs/06-infrastructure/ci-cd.md).

دستورهای زیر همان دروازه به‌صورت محلی‌اند (قبل از push) و تنها دروازهٔ `mobile/`
هستند. ترتیب: `lint` → `test` → `build`.

```bash
# بک‌اند — lint نباید فایل‌ها را تغییر دارد (اسکریپت npm run lint با --fix اجرا می‌شود)
cd backend
npx eslint "{src,apps,libs,test}/**/*.ts"
npm test                    # Jest — ۲۴۲ فایل *.spec.ts (e2e جدا: npm run test:e2e)
npx jest src/order/services/order.service.spec.ts   # یک اسپک
npm run test:e2e            # پیکربندی جداگانه: test/jest-e2e.json
npm run build && npm run start:prod

# فرانت‌اند — vitest فقط برای توابع pure
cd frontend
npm run lint && npm run test && npm run build

# پنل ادمین — vitest برای helper/store
cd admin
npm run lint && npm run test && npm run build

# موبایل — نیازمند Flutter SDK
cd mobile
flutter analyze && flutter test && flutter build apk --release
```

---

## 🤕 کار با عامل‌های opencode (اختیاری)

مخزن یک تیم عامل در `.opencode/` دارد: عامل اصلی `lead` درخواست را تقسیم می‌کند و به
`recon`، `contract`، `backend`، `frontend`، `admin`، `verify`، `review` و `deploy`
واگذار می‌کند؛ برای تغییر دوطرفهٔ HTTP ابتدا قرارداد را قفل می‌کند.

| مسیر | نقش |
| --- | --- |
| `.opencode/skills/change-workflow/SKILL.md` | چرخهٔ اجباری هر درخواست: تقسیم → حداقل تغییر → تست → گیت → ریویو → سناریو → رفع |
| `.opencode/docs/PLAYBOOK.md` | قواعد واگذاری، موج‌ها و دروازه‌ها — **پیش از واگذاری بخوانید** |
| `.opencode/docs/CONVENTIONS-backend.md` | قواعد تأییدشدهٔ بک‌اند |
| `.opencode/docs/CONVENTIONS-frontend.md` | قواعد تأییدشدهٔ فرانت‌اند |
| `.opencode/skills/deploy/SKILL.md` | پروفایل محیط و رویهٔ استقرار/بازگردانی |
| `.opencode/skills/issue-workflow/SKILL.md` | چرخهٔ issue تا merge |
| `AGENTS.md` · `frontend/AGENTS.md` · `admin/AGENTS.md` · `mobile/AGENTS.md` | قواعد بسته‌ها |

---

## 📌 وضعیت فعلی و محدودیت‌های شناخته‌شده

مواردی که **هنوز** پیاده‌سازی نشده‌اند و نباید از این README انتظار داشته باشید:

* **درگاه پرداخت متصل نیست.** سفارش ثبت و پیگیری می‌شود، اما پرداخت آنلاین
  پیاده‌سازی نشده است (تنها فیلد `payment_methods` در پروفایل کاربر وجود دارد).
* **ماژول `subscription` API کامل دارد** (پلن، خرید، تأیید، تخفیف)؛ آنچه باقی است
  **اعمال محدودیت پلن** و اتصال کامل صفحات داشبورد است.
* **پیامک/ایمیل با env پیکربندی می‌شوند:** SMTP و ملی‌پیامک آداپتور واقعی دارند؛
  اگر env خالی باشد، آداپتور کنسول پیام را در لاگ چاپ می‌کند.
* **تست فرانت‌اند فقط pure است** (vitest برای helperها؛ بدون DOM/component).
* **TLS اختیاری است** — `nginx.conf` پیش‌فرض فقط روی پورت ۸۰ گوش می‌دهد؛
  قالب TLS (`nginx/nginx-tls.conf` + `docker-compose.tls.yml`) آماده است و فقط
  صدور گواهی/DNS و فعال‌سازی (`NGINX_CONF_FILE=nginx-tls.conf`، `COOKIE_SECURE=true`)
  باقی مانده است. بدون آن، `COOKIE_SECURE=true` کوکی‌ها را روی http از بین می‌برد.
* استقرار **خودکار** است: بعد از سبز شدن CI روی `main`، workflow
  `.github/workflows/deploy.yml` با SSH همان commit را روی سرور مستقر می‌کند و
  health/smoke (شامل `/admin/`) را می‌سنجد؛ در شکست به آخرین commit سالم
  برمی‌گردد. `scripts/deploy.sh`، `scripts/rollback.sh`، `scripts/preflight.sh`،
  `scripts/backup.sh` و `scripts/update.sh` همچنان مسیر دستی/پشتیبان‌اند.
* **اپ اندروید در فاز سفارش‌هاست** — [`mobile/`](./mobile/): هستهٔ شبکه و نشست،
  ورود، تم، ترجمه، دستیار و صفحه‌های سفارش، منو و بدهی آماده‌اند؛ صفحه‌های انبار
  هنوز نیستند و **در CI نیست** (Flutter روی runner نصب نیست). اعلان سیستم‌عاملی هم
  ندارد: ثبت دستگاه در بک‌اند هست (`POST /devices`) اما ارسال FCM و اتصال آن در
  اپ باقی است. فازبندی:
  [`docs/09-mobile/roadmap.md`](./docs/09-mobile/roadmap.md).

---

## 📄 مجوز

این مخزن فایل `LICENSE` ندارد؛ `package.json` بسته‌ها را `private: true` با
مجوز `UNLICENSED` علامت زده است.

<div align="center">

ساخته‌شده برای کافه‌ها و رستوران‌ها 

</div>