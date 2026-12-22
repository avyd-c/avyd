# پشتهٔ فناوری و نسخه‌ها

<div dir="rtl">

## خلاصه

| لایه | فناوری | نسخهٔ نصب‌شده |
| --- | --- | --- |
| Runtime | Node.js | 22 (image: `node:22-bookworm-slim`) |
| Package manager | npm | ۱۱ (در Dockerfile و CI ارتقا داده می‌شود) |
| بک‌اند | NestJS + Fastify | `@nestjs/*` 11 · `fastify` 5.4.0 |
| پایگاه‌داده | PostgreSQL 16 + Prisma 7 | `postgres:16-alpine` · `prisma` ^7.10.1 |
| کش | Redis | `redis:7-alpine` · `@keyv/redis` ^4 · `ioredis` ^5 |
| فرانت‌اند | Next.js + React | `next` 16.5.3 (App Router) · `react` ^19 |
| State | Redux Toolkit | `@reduxjs/toolkit` ^2.8 · `redux-persist` ^6 |
| فرم | react-hook-form + zod | `react-hook-form` ^7.60 · `zod` ^4 · `@hookform/resolvers` ^5 |
| استایل | Tailwind CSS | ^4 (`@import "tailwindcss"`) |
| اپ اندروید | Flutter + Dart | SDK `>= 3.35` · `dio` ^5.11 · `go_router` ^18.1 · `flutter_riverpod` ^3.4 |
| Proxy | Nginx | `nginx:1.27-alpine` |
| تست بک‌اند | Jest + Supertest | `jest` ^29 · `ts-jest` |
| CI | ندارد (دروازهٔ دستی) | [`../06-infrastructure/quality.md`](../06-infrastructure/quality.md) |

منبع نسخه‌ها: `backend/package.json`، `frontend/package.json`،
`mobile/pubspec.yaml`، `docker-compose.yml`، `backend/Dockerfile`.

> **اپ اندروید (`mobile/`) در فاز بیس است:** هسته، ورود، تم و ترجمه آماده
> است و صفحه‌های سفارش/دستیار را دارد، ولی صفحه‌های منو/انبار را نه؛ گیت خودکار هم ندارد. دلیل هر کدام و
> وضعیت دقیق: [`../09-mobile/README.md`](../09-mobile/README.md).

---

## بک‌اند — `backend/`

### چرا Fastify، نه Express

NestJS 11 از `@nestjs/platform-fastify` استفاده می‌کند (`main.ts`). عواقب
عملی این انتخاب را **باید** رعایت کنید:

- از `FastifyReply`، `FastifyRequest`، `CustomFastifyRequest` استفاده کنید،
  با `@Res({ passthrough: true })`.
- **هرگز** نوعی از Express وارد نکنید (`@types/express`، `Request`،
  `Response` از express).
- پلاگین‌ها `@fastify/cookie`، `@fastify/multipart`، `@fastify/static` هستند.

### مؤلفه‌های کلیدی

| نیاز | بسته |
| --- | --- |
| اعتبارسنجی ورودی | `class-validator` + `class-transformer` با `ValidationPipe` سراسری (`whitelist + forbidNonWhitelisted + transform`) |
| احراز هویت | `@nestjs/jwt` + `passport-jwt` — توکن در کوکی `httpOnly` |
| محدودسازی درخواست | `@nestjs/throttler` ^6 — **opt-in** از طریق `ThrottlerSkipGuard` |
| بین‌المللی‌سازی | `nestjs-i18n` ^10 — fallback `fa` |
| رمز عبور | `bcrypt` ^6 (هش در `pre('save')` + متد `comparePassword`) |
| بهینه‌سازی تصویر | `sharp` ^0.35 (تغییر اندازهٔ ضلع بلند به ۱۶۰۰) |
| پیام‌رسانی | ماژول `messaging` با آداپتور SMTP / ملی‌پیامک / Web Push و fallback کنسول (بر اساس env) |

### i18n

- `fallbackLanguage: 'fa'`
- رزولوکننده‌ها: `?lang` (query) → هدر `x-lang` → `Accept-Language`
  (`app.module.ts`)
- فایل‌ها: `backend/src/i18n/{fa,en}/*.json` (۲۱ namespace)
- فرانت‌اند همیشه `Accept-Language: fa` می‌فرستد (`libs/axios.ts`)
- **هر کلید جدید باید در هر دو زبان اضافه شود** — برابری با `i18n-parity.spec.ts` و
  `i18n-catalog.spec.ts` اجرا می‌شود.

---

## فرانت‌اند — `frontend/`

| نکته | جزئیات |
| --- | --- |
| روتر | App Router (`src/app/**/page.tsx`) — ۶۴ صفحه |
| مسیر نسبی | alias `@/*` → `src/*` (`tsconfig.json`) |
| تم | `next-themes` با `attribute="class"`، `defaultTheme="system"` |
| فونت | Vazirmatn از `next/font/google` با `subsets: ["arabic"]` |
| RTL | `<html lang="fa" dir="rtl">` سراسری (`src/app/layout.tsx`) |
| آیکون | `lucide-react` (نه react-icons) |
| اعلان | `react-toastify` با `rtl={true}`، `position="top-left"` |
| نمودار | `chart.js` + `react-chartjs-2` |
| نقشه | `leaflet` + `react-leaflet` (ورودی موقعیت مکانی) |
| تقویم جلالی | `zaman` |

### بسته‌های بدون استفاده یا حذف‌شده

این‌ها را به‌کار نبرید و بستهٔ جدید هم بدون پرسش اضافه نکنید
(`CONVENTIONS-frontend.md` → Dependencies):

- نصب‌شده ولی بدون استفاده: `class-variance-authority` · `classnames` ·
  `@radix-ui/react-tabs` · `next-redux-wrapper`
- حذف‌شده از `package.json` و ممنوع (برنگردانید): `@tanstack/react-query` · `next-auth` ·
  `js-cookie`

---

## اپ اندروید — `mobile/`

| نکته | جزئیات |
| --- | --- |
| زبان | Dart · SDK `>= 3.10` · Flutter `>= 3.35` |
| بسته | `avyd_mobile` · سازمان `ir.avyd` · فقط پلتفرم `android` |
| معماری | `core/` خالص (بدون ویجت) در برابر `features/` ویجت‌دار |
| State | Riverpod `Notifier`/`FutureProvider` — جایگزین Redux در سمت دارت |
| HTTP | یک `Dio` + ظرف کوکی (`cookie_jar`) — بک‌اند توکن را فقط در کوکی می‌فرستد |
| مسیریابی | `go_router` با `redirect` مبتنی بر وضعیت نشست |
| متن | `gen_l10n` از `lib/l10n/*.arb`، قالب `fa` + ترجمهٔ `en` |
| تست | `flutter test` — تست pure در `test/` آینهٔ `lib/` (بدون تست ویجت) |
| دروازه | `flutter analyze` → `flutter test` → `flutter build apk` — **گیت خودکار ندارد** |

### چرا Flutter

تحلیل کامل گزینه‌ها (React Native، بومی، KMP، پوشاندن وب) با ماتریس امتیاز و
ریسک‌ها: [`../09-mobile/why-flutter.md`](../09-mobile/why-flutter.md).
دلیل هر کتابخانه و آنچه عمداً نصب نشده:
[`../09-mobile/stack.md`](../09-mobile/stack.md).

### آنچه در اپ نیست (ولی در بک‌اند هست)

| مورد | وضعیت در اپ | وضعیت در سرور |
| --- | --- | --- |
| push سیستم‌عاملی | ⛔ ندارد | ⛔ مسیر ثبت دستگاه ندارد (فقط Web Push مرورگر) |
| تبدیل تاریخ شمسی | ⛔ ندارد | — (وب از `zaman` استفاده می‌کند) |
| آپلود تصویر | ⛔ ندارد | ✅ multipart آماده |
| SSE/WebSocket | ❌ پولینگ `/orders/feed` | ❌ وجود ندارد |

---

## زیرساخت

### Docker

چند-مرحله‌ای در `backend/Dockerfile`، `frontend/Dockerfile` و `admin/Dockerfile`:

```
base (node:22-bookworm-slim + npm@11)
  ├── deps / prod-deps    npm ci  (با/بدون dev)
  ├── development         برای docker-compose.dev.yml
  ├── builder             npm run build
  └── runner              فقط runtime prod، کاربر `node`، بدون secret
```

**چرا npm@11؟** lockfileها با npm 11 ساخته شده‌اند و npm 10 داخل ایمیج
`npm ci` را رد می‌کند (`backend/Dockerfile:6-8`).

### سرویس‌ها و healthcheck

| سرویس | تست سلامت | start_period |
| --- | --- | --- |
| postgres | `pg_isready -U $POSTGRES_USER -d $POSTGRES_DB` | ۲۰s |
| redis | `redis-cli ping` → PONG | ۱۰s |
| backend | `fetch('http://127.0.0.1:5000/')` (بدون curl در ایمیج slim) | ۳۰s |
| frontend | `fetch('http://127.0.0.1:3000/')` | ۶۰s |
| admin | `wget --spider http://127.0.0.1:3100/` | - |
| nginx | `wget --spider` | ۱۵s |

### CI — GitHub Actions

| workflow | اجرا | کار |
| --- | --- | --- |
| `CI` (`.github/workflows/ci.yml`) | هر push/PR + دستی | `backend` · `frontend` · `admin` · harnessهای `scripts/tests` · سه image تولیدی · gate `CI success` |
| `Deploy` (`.github/workflows/deploy.yml`) | بعد از `CI success` روی `main` + دستی | SSH، `scripts/deploy.sh`، smoke `/admin/`، rollback خودکار |

`mobile` در CI نیست و گام‌هایش دستی می‌مانند. جدول زیر همان گام‌هایی است که
CI برای سه پکیج Node اجرا می‌کند و برای mobile و اجرای محلی دستی است:

| بسته | گام‌ها |
| --- | --- |
| `backend` | `npx eslint "{src,apps,libs,test}/**/*.ts"` (**بدون `--fix`**) → `npm test` → `npm run build` |
| `frontend` | `npm run lint` → `npm run test` → `npm run build` (با `NEXT_PUBLIC_API_URL: /api`) |
| `admin` | `npm run lint` → `npm run test` → `npm run build` (با `VITE_API_URL: /api`) |
| `mobile` | `flutter analyze` → `flutter test` → `flutter build apk --release` |

نکته: `npm run lint` در بک‌اند `--fix` دارد و **درخت کار را تغییر می‌دهد**؛
بنابراین گیت عمداً `npx eslint` را بدون `--fix` صدا می‌زند. جزئیات:
[`../06-infrastructure/quality.md`](../06-infrastructure/quality.md).

---

## ادامه بدهید

- معماری → [`architecture.md`](./architecture.md)
- راه‌اندازی محلی → [`../02-setup/local-development.md`](../02-setup/local-development.md)
- جزئیات CI و دروازه‌ها → [`../06-infrastructure/quality.md`](../06-infrastructure/quality.md)
- اپ اندروید → [`../09-mobile/README.md`](../09-mobile/README.md)

---

## به‌روزرسانی این سند

- ارتقای هر نسخه (Node, Nest, Next, Tailwind, Prisma, Flutter, Dio) → §جدول نسخه‌ها
- افزودن/حذف وابستگی اصلی → همین‌جا + `package.json`/`pubspec.yaml` هر بسته
- افزودن/حذف پکیج در ریشهٔ مخزن → §جدول نسخه‌ها و
  [`architecture.md`](./architecture.md) §۱

</div>
