# محدودیت‌های شناخته‌شده و مغایرت‌ها

<div dir="rtl">

دو بخش:

1. **§۱ مغایرت‌های مستندشده** — جایی که مستندات با کد ناسازگارند (**کد درست
   است**). این‌ها باید اصلاح شوند.
2. **§۲–§۵ نقشهٔ فضاهای خالی** — چه چیزی هنوز پیاده نشده، با شمارهٔ issue.

> ⚠️ **شماره issueها را از GitHub بگیرید.** قبل از اتکا، خودتان بگیرید:
> ```bash
> gh issue list --state open --limit 200
> ```

> بازبینی **۲۰۲۶-۱۲-۱۲**: ردیف‌هایی که در این درخت حل شده بودند حذف شدند و
> شماره‌های issue که به موضوع دیگری اشاره می‌کردند (همه بسته شده بودند) پاک
> شدند. فقط issueهای بازِ تأییدشده پیوند دارند.

---

## ۱. مغایرت‌های مستندشده — مستندات دروغ می‌گویند

### ۱.۱ «CI وجود ندارد» — **اصلاح شد**

| فایل | ادعا | وضعیت |
| --- | --- | --- |
| `AGENTS.md` | «No CI workflows or pre-commit hooks exist» | **اصلاح شد** — §۱۰ اکنون `ci.yml` و `deploy.yml` را توضیح می‌دهد |
| `README.md` (ریشه) | «هیچ CI یا pre-commit hookی وجود ندارد» | **اصلاح شد** — badge و بخش «تست و کنترل کیفیت» به CI اشاره می‌کنند |

> pre-commit hook واقعاً وجود ندارد. CI اما از ۲۰۲۶-۱۲-۱۰ در `.github/workflows/ci.yml`
> هست: lint/test/build سه پکیج Node + همهٔ harnessهای `scripts/tests` + build سه image؛
> `Deploy` هم بعد از سبز شدن CI روی `main` اجرا می‌شود.

**مرجع:** [`../06-infrastructure/quality.md`](../06-infrastructure/quality.md) و
[`../06-infrastructure/ci-cd.md`](../06-infrastructure/ci-cd.md).

### ۱.۲ «`scripts/*.sh` وجود ندارد» — **اصلاح شد**

`AGENTS.md` (§۱ و §۷) و `README.md` (بخش «وضعیت فعلی»، حدود خط ۴۱۷) دیگر انکار نمی‌کنند:
`AGENTS.md` در §۱ سطر `scripts/` را با `preflight · deploy · rollback · backup · update ·
next-batch` می‌آورد و در §۷ به `scripts/deploy.sh`، `scripts/preflight.sh`، `scripts/backup.sh`
و `scripts/update.sh` ارجاع می‌دهد؛ `README.md` هم هر پنج اسکریپت
`scripts/deploy.sh`، `scripts/rollback.sh`، `scripts/preflight.sh`، `scripts/backup.sh` و
`scripts/update.sh` را صریحاً فهرست می‌کند. خود فایل‌ها هم موجود و executable هستند
(`ls -l scripts/*.sh`).

**مرجع:** [`../06-infrastructure/deployment.md`](../06-infrastructure/deployment.md) §۱.

### ۱.۳ شمارش تست‌ها — **بازشماری ۲۰۲۶-۱۲-۱۹**

| فایل | ادعا | واقعیت |
| --- | --- | --- |
| `README.md` (ریشه) | «۱۴۵ فایل `*.spec.ts`» | **اصلاح شد** — اکنون ۲۴۲ در `backend/src` (به‌علاوهٔ ۲ اسپک e2e در `backend/test`): `find backend/src -name '*.spec.ts' \| wc -l` |
| `AGENTS.md` | «213 backend specs, 125 frontend specs, 29 admin specs, 49 mobile test files» | **اصلاح شد** — ۲۴۲ بک‌اند، ۱۵۱ فرانت‌اند، ۳۶ ادمین، ۵۸ فایل تست موبایل (۷۴۳ کیس، `flutter test` در ۲۰۲۶-۱۲-۱۹ سبز) |

### ۱.۴ READMEهای زیرپوشه‌ای — boilerplate قدیمی

| فایل | وضعیت |
| --- | --- |
| `backend/README.md` | **بویلرپلیت NestJS** — badgeهای CircleCI، لینک Discord، پاراگراف‌های `nestjs.com`. هیچ‌چیز از این پروژه نمی‌گوید. |
| `frontend/README.md` | **بویلرپلیت `create-next-app`** — حتی `yarn`/`pnpm`/`bun` را هم پیشنهاد می‌دهد (پروژه npm است). |

> هیچ‌کدام نباید به‌عنوان مرجع استفاده شوند. مرجع:
> [`../03-backend/README.md`](../03-backend/README.md) و
> [`../04-frontend/README.md`](../04-frontend/README.md).

### ۱.۵ مغایرت‌های ریزترِ شناخته‌شده

| ادعا | واقعیت | مرجع |
| --- | --- | --- |
| «TLS نیست» | **پیش‌فرض درست است** — `nginx.conf` فقط `listen 80` دارد؛ اما مسیر TLS در `nginx/nginx-tls.conf` موجود است و فقط صدور گواهی/DNS و فعال‌سازی (`NGINX_CONF_FILE`) باقی مانده است (تصمیم عملیاتی، نه باگ) | `nginx/nginx.conf` · `nginx/nginx-tls.conf` |

### ۱.۶ بازبینی ۲۰۲۶-۱۰-۲۷ — مغایرت‌های تازه (و اصلاح‌شده)

این موارد با اجرای فرمان روی همین چک‌اوت تأیید شده‌اند. موارد علامت‌خوردهٔ «اصلاح شد» در
`AGENTS.md` تصحیح شده‌اند؛ بقیه آگاهانه تصحیح **نشده‌اند** چون تصمیم انسانی‌اند.

| ادعا | واقعیت تأییدشده | تأیید |
| --- | --- | --- |
| `docs/05-api/endpoints.md` «جدول کامل مسیرها» | **اصلاح شد (۲۰۲۶-۱۲-۱۲)** — جدول از کنترلرها بازسازی شد: **۱۴۴ مسیر / ۲۴ کنترلر** | مقایسهٔ اسکریپتی `@Controller`/`@Get…` با جدول سند |
| `AGENTS.md` §CI: «پایپ‌لاین CI روی هر push و PR اجرا می‌شود» | **اصلاح شد** — `.github/workflows/ci.yml` از ۲۰۲۶-۱۲-۱۰ روی هر push/PR اجرا می‌شود؛ پایپ‌لاین قدیمی در `1356802` حذف شده بود | `ls .github/workflows/` · `gh workflow list` |
| `AGENTS.md`: «`scripts/deploy.sh`، اسکریپت rollback و CI … هنوز وجود ندارند» | **اصلاح شد** — `AGENTS.md` §۱/§۷ و `README.md` اسکریپت‌ها را فهرست می‌کنند (§۱.۲) | `ls -l scripts/` |
| `AGENTS.md` §Multi-agent: «`orchestrator` همان `default_agent` است» + ردیف `agent/orchestrator.md` | `orchestrator` در `8a0a756` حذف شده؛ اکنون یک `lead` اصلی + ۸ subagent (`recon`, `contract`, `backend`, `frontend`, `admin`, `verify`, `review`, `deploy`) وجود دارد | `cat .opencode/opencode.json` · `ls .opencode/agents/` |
| `AGENTS.md`: «کانفیگ hot-reload نمی‌شود، opencode را ری‌استارت کنید» | V2 کانفیگ و agent/skill را روی save دوباره بارگذاری می‌کند (`/reload` اجباری) | مستندات V2 + مشاهدهٔ زنده |
| `AGENTS.md`: مدل‌های `opencode/space-bunny-free` و `opencode/muse-spark-1.3-contributor-free` | **هیچ‌کدام در کاتالوگ این حساب نیستند**؛ agent پین‌شده به آن‌ها اجرا نمی‌شود. شناسه‌های رایگانِ موجود در `AGENTS.md` فهرست شده‌اند | `opencode models \| grep -E 'space-bunny\|contributor-free'` |
| `subagent_depth` در سطح بالای `opencode.json` | V2 این فیلد V1 را **نادیده می‌گیرد**؛ جای درست `experimental.subagent_depth` است (پیش‌فرض هم ۱ است، پس رفتار امروز یکی است) | راهنمای مهاجرت V2 |
| `docs/README.md`: «۳۴ صفحهٔ `page.tsx`» | **۴۷** | `find frontend/src/app -name 'page.tsx' \| wc -l` |
| `docs/README.md`: «۱۴ ماژول در `backend/src/app.module.ts`» | در `app.module.ts` ۱۳ ورودی ثبت شده و `PushModule` از `order.module.ts` می‌آید؛ ۱۴ **پوشهٔ** ماژول وجود دارد | `grep -n Module backend/src/app.module.ts` · `grep -rn PushModule backend/src` |
| `AGENTS.md`: «`gh` v2.46.0، احراز هویت‌شده» | تأیید شد (`gh auth status` سبز) | `gh --version` · `gh auth status` |
| `AGENTS.md` §GitHub issues: tracker همان GitHub است | `git remote -v` اکنون `git@github-avyd:avyd-c/avyd.git` (`github.com/avyd-c/avyd`) را نشان می‌دهد و `gh` احراز هویت‌شده است ⇒ **قطعی: GitHub** | `git remote -v` · `gh auth status` |

> بازشماری ۲۰۲۶-۱۲-۱۹: `page.tsx` اکنون ۶۴، endpointها اکنون ۲۲۹ مسیر در ۳۹ کنترلر و پوشه‌های ماژول ۲۳ دامنه + `common` است؛ ردیف‌های بالا لحظهٔ بازبینی ۲۰۲۶-۱۰-۲۷ را ثبت می‌کنند.

---

## ۲. فضاهای خالیِ بزرگ — قابلیت‌های ناتمام

| قابلیت | وضعیت | issue |
| --- | --- | --- |
| **اپ اندروید** | پکیج `mobile/` ورود، سفارش، منو، بدهی و دستیار دارد؛ **صفحه‌های انبار و push سیستم‌عاملی ساخته نشده‌اند** و **در CI نیست** | فاز بعدی در [`../09-mobile/roadmap.md`](../09-mobile/roadmap.md) |
| **جستجو/فیلتر منوی عمومی** | وجود ندارد | — |
| **تایم‌لاین وضعیت + یادداشت مشتری + ETA** | وجود ندارد | — |
| **i18n فرانت‌اند** | بک‌اند i18n دارد، **UI فارسی hardcode است** | — |
| **کش منوی عمومی برای آفلاین** | وجود ندارد (فقط سبد خرید در `localStorage`) | — |
| **دستیار هوشمند** | موج ۰ کامل است: بک‌اند نوشتن تراکنشی/post-verify با `AuditLog`، binding پیشنهاد، analytics واحد، resolve نام، refund سهمیه و snapshot صادق دارد؛ وب با idempotency و بدون عدد ساختگی؛ موبایل قرارداد موج ۰ را رعایت می‌کند. باقی: موج‌های ۱–۴ (حافظه/حلقه/RAG/streaming). | موج ۱ به بعد |
| **پوشش‌دهی رخدادهای push** | بک‌اند رخدادها را پوشش می‌دهد (سفارش جدید، تغییر وضعیت، کمبود موجودی، انقضای نزدیک) و ثبت دستگاه هم دارد؛ ارسال FCM و deep-link در کلاینت باقی است | فاز ۴ |
| **خرج کردن امتیاز در checkout عمومی** | عمداً ساخته نشد (#324): مسیر عمومی هویت مشتری را تأیید نمی‌کند و با شماره تلفن خودگفته هر کسی می‌توانست امتیاز دیگری را خرج کند؛ `POST /order/public/:slug` فیلد `pointsToRedeem` را ۴۰۰ می‌کند. خرج امتیاز فقط در `POST /order/create` پنل کارکنان است | نیازمند احراز هویت مشتری |
| **گزارش جمع امتیازهای مانده (بدهی باشگاه)** | فقط خواندن به‌ازای هر مشتری (`GET /customer/:id/points`) وجود دارد؛ جمع کل امتیازهای یک کسب‌وکار endpoint ندارد. UI در تب امتیازهای مشتری مانده/نزدیک‌انقضا/ارزش را نشان می‌دهد | بک‌اند |

---

## ۳. بدهی فنی (tech-debt)

| مورد | وضعیت | issue |
| --- | --- | --- |
| **`@tanstack/react-query` وابستهٔ مرده** | نصب، در `frontend/src` استفاده نمی‌شود | — |
| **`img` به‌جای `next/image`** | دو مورد در `frontend/src/app/dashboard/menus/[id]/qr/page.tsx` و `frontend/src/components/menus/RecommendationStrip.tsx` | — |

---

## ۴. امنیت

| مورد | وضعیت | issue |
| --- | --- | --- |
| **TLS پیش‌فرض خاموش** | مسیر TLS آماده است: `nginx/nginx-tls.conf` با 443، HSTS و mount گواهی، به‌همراه overlay پورت در `docker-compose.tls.yml`؛ فقط صدور گواهی/DNS و تنظیم `NGINX_CONF_FILE=nginx-tls.conf` + `COOKIE_SECURE=true` باقی است. تا فعال‌نشدن، `COOKIE_SECURE=true` روی HTTP **cookie auth را می‌شکند** | تصمیم عملیاتی (بخش ۷) |
| **کوکی access/refresh در فایل متن ساده** | ✅ رفع شد (#224): ظرف کوکی اپ روی `flutter_secure_storage` است، فایل قدیمی پس از مهاجرت پاک می‌شود و `shared_preferences` فقط تم را نگه می‌دارد | فاز ۵ |
| **refresh فقط با کوکی** | `POST /auth/refresh` فقط `req.cookies['refreshToken']` را می‌خواند؛ کلاینت بومی ناچار است کوکی مدیریت کند | [`../09-mobile/auth-and-api.md`](../09-mobile/auth-and-api.md) §۶ |
| **کارت و تاریخچه در localStorage** | صفحهٔ سفارش‌های عمومی (`frontend/src/app/orders/page.tsx`) سفارش‌ها را از `localStorage` می‌خواند | — |
| **Zarinpal sandbox در production** می‌تواند پلن پولی را رایگان فعال کند | ✅ رفع شد (#4): `preflight.sh` برای `DEPLOY_PROFILE=server-production` اجباری است، compose پیش‌فرض ندارد (`${ZARINPAL_SANDBOX:?}`) و startup در `NODE_ENV=production` با sandbox خطای صریح لاگ می‌کند | **#4** |

---

## ۵. زیرساخت و UX

> مورد بازی در این دسته ثبت نشده است.

> dev stack دیگر «از production جا زده» نیست: `docker-compose.dev.yml` restart policy،
> log rotation، volume برای uploads و healthcheck برای nginx دارد و imageهای اصلی (postgres،
> redis، nginx) با digest پین شده‌اند.

---

## ۶. خلاصهٔ آماری (لحظهٔ نگارش، ۲۰۲۶-۱۲-۱۲؛ در ۲۰۲۶-۱۲-۱۹ بازشماری نشد)

| دسته | تعداد (باز) |
| --- | --- |
| کل issueهای باز | ۲۱ |
| `priority:high` | ۲ |
| `size:L` | ۰ |
| `area:both` | ۳ |
| `status:in-progress` | ۱ (`#50`) |

> این اعداد لحظه‌ای‌اند و در ۲۰۲۶-۱۲-۱۲ گرفته شده‌اند؛ در بازبینی ۲۰۲۶-۱۲-۱۹ بدون دسترسی شبکه بازشماری نشدند. برای گرفتن دوباره:
> `gh issue list --state open --limit 500 --json labels --jq '[.[] | .labels[].name] | group_by(.) | map({label: .[0], count: length})'`

---

## ۷. چیزهایی که **عمداً** وجود ندارد (نه باگ)

| مورد | دلیل |
| --- | --- |
| تست DOM/کامپوننت در فرانت‌اند | فقط تست pure؛ بدون درخواست صریح اضافه نمی‌شود |
| تست ویجت در اپ | فقط تست pure؛ بدون درخواست صریح اضافه نمی‌شود |
| React Query | وضعیت سرور در Redux است — قاعدهٔ آگاهانه |
| WebSocket/SSE | `setInterval` — آگاهانه ساده نگه داشته شده |
| **push برای اندروید** | ثبت/ابطال دستگاه در بک‌اند هست؛ ارسال FCM و اتصال اپ باقی است — [`../09-mobile/notifications.md`](../09-mobile/notifications.md) |
| **تبدیل تاریخ شمسی در اپ** | تصمیم باز؛ هیچ بستهٔ دارتی با Dart 3 سازگار نیست — [`../09-mobile/stack.md`](../09-mobile/stack.md) §۳.۲ |
| `middleware.ts` فرانت | محافظت سمت کلاینت + **authorization سمت سرور** |
| `PUT`/`PATCH` | قاعدهٔ مسیر `POST /update` |
| لغو/کاهش پلن اشتراک | تصمیم محصول (۲۰۲۶-۱۲-۱۲): لغو وجود ندارد و تمدید از همان مسیر خرید انجام می‌شود — [`../05-api/endpoints.md`](../05-api/endpoints.md) |
| پیشوند `/api` در بک‌اند | Nginx پیشوند را برمی‌دارد — اضافه کردن = مسیرهای دوبل |
| merge خودکار PR | انسان |
| **TLS پیش‌فرض** | عمداً خاموش است تا رفتار استک فعلی و smoke روی HTTP حفظ شود؛ فعال‌سازی اختیاری است — [`../06-infrastructure/nginx.md`](../06-infrastructure/nginx.md) §TLS |

> **deploy از CI دیگر در این فهرست نیست:** `.github/workflows/deploy.yml` بعد از سبز
> شدن CI روی `main` با SSH دیپلوی می‌کند (و `workflow_dispatch` مسیر دستی است). این
> تصمیم در [`../06-infrastructure/ci-cd.md`](../06-infrastructure/ci-cd.md) ثبت شده است.

---

## ۸. مغایرت‌هایی که این سند اصلاح کرد

| سند | ادعای قدیمی | واقعیت |
| --- | --- | --- |
| `05-api/endpoints.md` | «۵۵ مسیر در ۱۱ کنترلر» | **۱۴۴ مسیر در ۲۴ کنترلر** — جدول سند در ۲۰۲۶-۱۲-۱۲ از کنترلرها بازسازی شد |
| `01-overview/architecture.md` | «هفت slice در فرانت‌اند» | **۲۰ slice** — `assistant`, `push`, `subscription`, `employee`, `complaint`, `customerDebt`, `media`, `messaging`, `rating`, `recommendations`, `reports`, `stockProposal`, `cashRegister`, `shift` هم وجود دارند |
| `01-overview/architecture.md` | «دو بستهٔ مستقل npm» | **چهار بسته** — `admin/` و `mobile/` اضافه شده‌اند |
| `06-infrastructure/quality.md` | «فرانت‌اند هیچ فریم‌ورک تستی ندارد» | vitest دارد، ولی فقط برای توابع pure |

---

## ۹. روال به‌روزرسانی

- **gap بسته شد** → §۲–§۵ را به‌روز کنید و ردیف را حذف کنید
- **مغایرت اصلاح شد** → §۱ را به‌روز کنید (و اگر کل §۱.۱ ترمیم شد، آن را
  خالی کنید — خالی بودن خبر خوب است)
- **issue جدید باز شد** → به دستهٔ درست §۲–§۵ اضافه کنید
- شمارش‌ها را از `gh api` بگیرید، نه از حافظه

</div>
