# معماری پروژه

<div dir="rtl">

## ۱. ساختار فیزیکی مخزن

چهار بستهٔ **کاملاً مستقل**، بدون workspace ریشه. هیچ فرمانی را از ریشهٔ مخزن
اجرا نکنید؛ همیشه داخل `backend/`، `frontend/`، `admin/` یا `mobile/`.

```
avyd/
├── backend/                  NestJS 11 + Fastify + Prisma + PostgreSQL + Redis
├── frontend/                 Next.js 15 App Router + Redux Toolkit
├── admin/                    Vite 6 + React 19 SPA — پنل ادمین (سرو شده در /admin/)
├── mobile/                   Flutter 3 — اپ اندروید صاحب کسب‌وکار (سفارش‌ها + دستیار)
├── nginx/nginx.conf          reverse proxy مشترک هر دو استک
├── docker-compose.yml        استک production
├── docker-compose.dev.yml    استک development (watch + HMR)
├── scripts/                  deploy · rollback · preflight · backup · update · next-batch
├── .opencode/                تیم عامل‌ها، playbook، conventionها
├── docs/                     ← همین پوشه
├── AGENTS.md                 قواعد پروژه
└── .env                      تنها پیکربندی production (gitignored)
```

تنها فایل‌های مشترک بسته‌ها، `nginx/nginx.conf` و فایل‌های Compose در ریشه‌اند.

> **`mobile/` یک بستهٔ مستقل دیگر است، نه بخشی از فرانت‌اند.** هیچ فایل مشترکی
> با `frontend/` ندارد (حتی مدل داده): قرارداد مشترکشان فقط **API بک‌اند** است.
> اپ در فاز بیس است — [`../09-mobile/README.md`](../09-mobile/README.md).

---

## ۲. معماری اجرا (استک Docker)

```
مرورگر
  │  :$NGINX_PORT  (پیش‌فرض 8080؛ TLS اختیاری :$NGINX_TLS_PORT روی ۴۴۳)
  ▼
┌─────────┐
│  Nginx  │  nginx/nginx.conf  (مشترک production و development)
└────┬────┘
     ├──── /api/*   ─────────────▶  backend:5000   (پیشوند /api حذف می‌شود)
     ├──── /admin/* ─────────────▶  admin:3100
     └──── /*       ─────────────▶  frontend:3000
                                     │
              شبکهٔ داخلی app (bridge)│
     ┌───────────┬───────────────┬───┴──────────┬──────────────┐
     ▼           ▼               ▼              ▼              ▼
   postgres:5432  redis:6379   backend:5000  frontend:3000  admin:3100
   postgres-data   redis-data                 uploads-data (/app/uploads)
```

نکات محوری:

- **فقط Nginx پورت میزبان را منتشر می‌کند.** بقیهٔ سرویس‌ها فقط با نام
  سرویس روی شبکهٔ داخلی قابل دسترسی‌اند (`docker-compose.yml`).
- **بک‌اند هیچ پیشوند `/api` ندارد.** Nginx آن را با `rewrite` برمی‌دارد:
  `/api/auth/login` → `/auth/login` (`nginx/nginx.conf:25`).
  به همین دلیل `set $upstream_backend` باید **قبل از** `rewrite ... break`
  بیاید (هر دو در فاز rewrite اجرا می‌شوند).
- **Upstream ها در زمان درخواست resolve می‌شوند** (`resolver 127.0.0.11` +
  `proxy_pass` با متغیر)، پس ری‌استارت سرویس‌ها 502 نمی‌دهد.
- **آدرس API در فرانت‌اند نسبی است:** `NEXT_PUBLIC_API_URL=/api` و در زمان
  **build** در باندل پخته می‌شود، نه در زمان اجرا.

---

## ۳. جریان یک درخواست

### ۳.۱ درخواست احراز‌شده (مثلاً `GET /orders`)

```
Browser ──cookie: refreshToken, accessToken (HttpOnly)──▶ Nginx
  Nginx: rewrite /api/orders → /orders ──▶ Fastify (backend:5000)
    1. ThrottlerSkipGuard   (global APP_GUARD) → فقط اگر @Throttle باشد می‌شمارد
    2. JwtAuthGuard         → استخراج توکن از کوکی/هدر، اعتبارسنجی + بررسی blacklist
    3. RolesGuard           → @Roles('admin') فقط در admin.controller
    4. ValidationPipe       → whitelist + forbidNonWhitelisted + transform
    5. Controller           → userId را می‌گیرد و به Service واگذار می‌کند
    6. Service              → مالکیت، قواعد تجاری، شکل‌دهی پاسخ
    7. Repository/Model     → Prisma 7
    8. ResponseInterceptor  → { success, data, message, statusCode }
  ◀── پوشش‌دار یکسان ── Nginx ── Browser
```

### ۳.۲ درخواست خطادار

`AllExceptionsFilter` (`backend/src/common/filters/all-exceptions.filter.ts`)
همهٔ استثناها را می‌گیرد و به همان پوشش برمی‌گرداند:

```json
{ "statusCode": 404, "success": false, "message": "پیام i18n", "data": null }
```

`message` همیشه از `backend/src/i18n/{fa,en}` می‌آید — ارورهای class-validator
هم توسط همین فیلتر به رشتهٔ واحد تبدیل می‌شوند (آرایه با `', '` جمع می‌شود).

### ۳.۳ درخواست عمومی (مشتری بدون حساب)

بدون JwtAuthGuard. نمونه: `GET /menu/public/:slug`.

```
GET /menu/public/cafe-1?lang=en
  → MenuController.getPublicMenu
  → MenuService.getPublicMenuBySlug  (بدون بررسی مالکیت)
  → MenuRepository رابطهٔ دسته‌ها و آیتم‌ها را include می‌کند
  → localize.util.ts متن را بر اساس lang برمی‌گزیند
  → پوشش‌دار 200
```

---

## ۴. مرز بسته‌ها

```
                    ┌──────────── frontend (مرورگر) ────────────┐
                    │  Next.js (SSR/CSR)                       │
                    │  src/libs/axios.ts  ← تنها کلاینت HTTP   │
                    │  withCredentials: true                   │
                    │  هیچ‌وقت توکن نمی‌خواند و نمی‌نویسد       │
                    └──────────────────┬───────────────────────┘
                                       │  کوکی HttpOnly (access + refresh)
                                       │  Accept-Language: fa
                                       ▼
┌──────────── mobile (اندروید) ──┐   ┌────────────── backend ──────────────┐
│  Flutter                        │   │  Fastify + NestJS                   │
│  dio + ظرف کوکی                 │   │  هیچ Authorization header در مسیر    │
│  همان کوکی‌ها را نگه می‌دارد     │──▶│  مرورگر                             │
│  همان هدر Accept-Language: fa    │   │  پوشش یکسان، i18n سمت سرور         │
└─────────────────────────────────┘   └──────┬────────────────────┬─────────┘
                                               ▼                    ▼
                                           PostgreSQL 16         Redis 7
                                        دامنه‌ای اصلی         فقط وضعیت auth
```

**نکتهٔ امنیتی مهم:** توکن‌ها هر دو `httpOnly: true` هستند
(`backend/src/auth/services/auth-cookie.service.ts`)، پاک‌کردنشان باید همان
`scope` اولیه را تکرار کند (وگرنه کوکی در مرورگر می‌ماند)، و JS سمت کلاینت
هرگز به آن‌ها دسترسی ندارد.

> **کلاینت بومی هم کوکی دارد، نه Bearer.** چون پاسخ ورود توکن را در بدنه
> نمی‌گذارد و `POST /auth/refresh` فقط کوکی می‌خواند
> (`auth.controller.ts:46-49` و `:89-94`)، اپ ناچار است کوکی‌ها را در یک ظرف
> کوکی نگه دارد. جزئیات: [`../09-mobile/auth-and-api.md`](../09-mobile/auth-and-api.md).

---

## ۵. نقشهٔ ماژول‌های بک‌اند

همه در `backend/src/` هستند. بیشترشان در `app.module.ts` ثبت شده‌اند؛ استثنا: `PushModule` از `order.module.ts` وارد می‌شود.

| ماژول | مسیر | مسئولیت | وضعیت |
| --- | --- | --- | --- |
| `auth/` | `/auth` | ورود رمز/OTP، تمدید، خروج، بازیابی رمز، session store | ✅ کامل |
| `user/` | `/user` | پروفایل، بررسی تلفن، تأیید ایمیل/شماره | ✅ کامل |
| `menu/` | `/menu` `/category` `/item` | منو، دسته، آیتم، ترجمه، slug، رسپه | ✅ کامل |
| `order/` | `/order` `/orders` | سفارش عمومی و مدیریتی، ماشین وضعیت، فید زنده | ✅ کامل |
| `customer/` | `/customer` | مشتری per-tenant (یکتا با تلفن)، حذف نرم، اتصال به سفارش/بدهی | ✅ کامل |
| `inventory/` | `/inventory` `/recipe` | کالا، batch، FIFO، رسپه، تراکنش | ✅ کامل |
| `push/` | `/push` | ثبت اشتراک Web Push مرورگر و اعلان سفارش جدید/تغییر وضعیت/کمبود موجودی/انقضا | ✅ مرورگر · ⛔ دستگاه |
| `media/` | `/media` | کتابخانهٔ رسانه per-user (JSON + فایل) | ✅ کامل |
| `assistant/` | `/assistant` | دستیار هوشمند: پیام و اجرای ابزار | ✅ کامل |
| `employee/` | `/employee` | کارمندان، صندوق، شیفت، ورود جداگانه | ✅ کامل |
| `admin/` | `/admin` | کاربران، پلن‌ها، اشتراک‌ها، کوپن‌ها، تحلیل (`role: admin`) | ✅ کامل |
| `upload/` | (توسط دکوراتور) | آپلود، اعتبارسنجی، بهینه‌سازی تصویر | ✅ کامل |
| `messaging/` | — | استراتژی OTP/تبلیغاتی + آداپتور SMS/Email/Web Push | ✅ بدون روت |
| `subscription/` | `/subscription` | پلن، خرید، تأیید، تخفیف | ✅ API کامل · ⚠️ اعمال محدودیت پلن |
| `audit/` | `/audit` | لاگ ممیزی رویدادها | ✅ کامل |
| `complaint/` | `/complaint` | ثبت و پیگیری شکایت مشتری | ✅ کامل |
| `ratings/` | `/ratings` | امتیاز و نظر مشتری | ✅ کامل |
| `recommendations/` | `/recommendations` | پیشنهاد آیتم به مشتری | ✅ کامل |
| `reports/` | `/reports` | گزارش‌های فروش/انبار | ✅ کامل |
| `common/` | — | اینترسپتور، فیلتر، گاردها، دکوراتور | ✅ کامل |

فهرست کامل و شماره‌گذاری‌شدهٔ مسیرها:
[`../05-api/endpoints.md`](../05-api/endpoints.md).

تفاوت ساختاری مهم: `menu/` و `inventory/` پوشهٔ `controller/` (مفرد) دارند،
`order/` پوشهٔ `controllers/` (جمع)، `auth/` و `user/` و `admin/` کاملاً
تخت‌اند. **همان الگوی ماژولی که ویرایش می‌کنید را تقلید کنید**، آن را
یکدست‌سازی نکنید (`CONVENTIONS-backend.md` → Module layout).

---

## ۶. نقشهٔ state در فرانت‌اند

۲۰ slice در `frontend/src/store/index.ts`؛ فقط دو مورد در `redux-persist`
(`whitelist: ["ui","auth"]`):

| slice | persist؟ | محتوا |
| --- | --- | --- |
| `auth` | ✅ | `isAuthenticated` |
| `ui` | ✅ | وضعیت رابط کاربری (منوی کناری) |
| `user` | ❌ | پروفایل کاربر |
| `menu` | ❌ | منوها، منوی عمومی، draft ویرایشگر |
| `order` | ❌ | سفارش‌ها، فید زنده، خلاصه، سفارش پیگیری‌شده |
| `inventory` | ❌ | کالاها، تراکنش‌ها، رسپه |
| `assistant` | ❌ | گفتگوی دستیار |
| `push` | ❌ | کلید VAPID و وضعیت اشتراک مرورگر |
| `subscription` | ❌ | پلن‌ها، اشتراک، تخفیف |
| `employee` | ❌ | کارمندها |
| `cashRegister` | ❌ | صندوق‌ها |
| `shift` | ❌ | شیفت‌ها |
| `complaint` | ❌ | شکایت‌ها |
| `customerDebt` | ❌ | بدهی مشتری |
| `media` | ❌ | کتابخانهٔ رسانه |
| `messaging` | ❌ | پیام‌ها |
| `rating` | ❌ | امتیازها |
| `recommendations` | ❌ | پیشنهادها |
| `reports` | ❌ | گزارش‌ها |
| `stockProposal` | ❌ | پیشنهاد موجودی |

**وضعیت سرور در Redux است، نه React Query.** `@tanstack/react-query`
وابستگی نصب‌شده ولی **بدون استفاده** است و `QueryClientProvider`ای وجود
ندارد (`CONVENTIONS-frontend.md` → State).

### state در اپ موبایل

قاعده **یکسان** است، ابزار فرق می‌کند: Riverpod به‌جای Redux، و به‌جای هفت
slice فقط سه provider واقعی — `sessionController`، `router` و `themeMode`.
مهم‌تر از همه: **هیچ state سروری persist نمی‌شود**؛ ماندگار فقط انتخاب تم و
زبان است. جزئیات: [`../09-mobile/architecture.md`](../09-mobile/architecture.md) §۳.

---

## ۷. تصمیم‌های معماری قابل‌توجه

| تصمیم | چرا | کجا |
| --- | --- | --- |
| Fastify به‌جای Express | سرعت، مسیر رسمی NestJS 11 | `main.ts` |
| بدون پیشوند `/api` در بک‌اند | Nginx مسئول rewrite است؛ سرو مستقیم هم کار می‌کند | `nginx/nginx.conf` |
| Throttler **opt-in** | `ThrottlerSkipGuard` global فقط مسیرهای دارای metadata را می‌شمارد | `common/guards/throttler-skip.guard.ts` |
| کوکی به‌جای هدر | امنیت مرورگر (httpOnly) + CORS ساده | `auth-cookie.service.ts` |
| پوشش یکسان سراسری | فرانت‌اند فقط یک شکل را تجزیه می‌کند | `common/interceptors/response.interceptor.ts` |
| تراکنش‌های تک‌سندی | بدون replica set هم کار می‌کند؛ `runAtomic()` تنها session-user | `inventory.service.ts` |
| اسنپ‌شات قیمت/نام در سفارش | ویرایش منو بعداً سفارش قدیمی را تغییر نمی‌دهد | `order.schema.ts` |
| تراکنش انبار immutable | اصلاح = سند جدید، هرگز UPDATE/DELETE | `inventory-transaction.schema.ts` |
| یک refresh مشترک در هر کلاینت | سقف `POST /auth/refresh` یک درخواست در دقیقه است | `frontend/src/libs/axios.ts` · `mobile/lib/core/network/api_client.dart` |
| Flutter برای اندروید | راست‌به‌چپ و تایپوگرافی فارسی + تحویل سریع، بدون تغییر در API | [`../09-mobile/why-flutter.md`](../09-mobile/why-flutter.md) |
| پولینگ فید، نه SSE/WebSocket | ساده و کافی؛ زیرساخت real-time وجود ندارد | `frontend/src/features/order/live-feed.ts` · `order.service.ts:482` |
| پوشش اجباری برای هر مشتری جدید | فرانت‌اند و اپ، هر دو همین قرارداد را می‌خوانند | [`../05-api/contract.md`](../05-api/contract.md) §۲ |

---

## ادامه بدهید

- نسخه‌ها و چرایی انتخاب → [`tech-stack.md`](./tech-stack.md)
- جزئیات هر ماژول → [`../03-backend/`](../03-backend/)
- قرارداد HTTP → [`../05-api/README.md`](../05-api/README.md)
- اپ اندروید → [`../09-mobile/README.md`](../09-mobile/README.md)

---

## به‌روزرسانی این سند

- افزودن/حذف پکیج در ریشه → §۱ و [`tech-stack.md`](./tech-stack.md)
- افزودن ماژول بک‌اند یا مسیر جدید → §۵ و [`../05-api/endpoints.md`](../05-api/endpoints.md)
- تغییر سرویس/volume/topology → همین سند و [`../06-infrastructure/docker.md`](../06-infrastructure/docker.md)
- تغییر مسیریابی → [`../06-infrastructure/nginx.md`](../06-infrastructure/nginx.md)
- تغییر ساختار state فرانت‌اند → §۶ · تغییر state اپ → §۶ و [`../09-mobile/architecture.md`](../09-mobile/architecture.md)

</div>
