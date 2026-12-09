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

---

## ۱. مغایرت‌های مستندشده — مستندات دروغ می‌گویند

### ۱.۱ «CI وجود ندارد» — **اصلاح شد**

| فایل | ادعا | وضعیت |
| --- | --- | --- |
| `AGENTS.md` | «No CI workflows or pre-commit hooks exist» | **اصلاح شد** — §۱۰ اکنون `ci.yml` و `deploy.yml` را توضیح می‌دهد |
| `README.md` (ریشه) | «هیچ CI یا pre-commit hookی وجود ندارد» | **اصلاح شد** — badge و بخش «تست و کنترل کیفیت» به CI اشاره می‌کنند |

> pre-commit hook واقعاً وجود ندارد. CI اما از ۲۰۲۶-۱۲-۱۰ در `.github/workflows/ci.yml`
> هست: lint/test/build سه پکیج Node + build سه image؛ `Deploy` هم بعد از سبز شدن CI روی
> `main` اجرا می‌شود.

**مرجع:** [`../06-infrastructure/quality.md`](../06-infrastructure/quality.md) و
[`../06-infrastructure/ci-cd.md`](../06-infrastructure/ci-cd.md).

### ۱.۲ «`scripts/*.sh` وجود ندارد» — **اصلاح شد**

`AGENTS.md` (§۱ و §۷) و `README.md` (بخش «وضعیت فعلی»، حدود خط ۴۱۷) دیگر انکار نمی‌کنند:
`AGENTS.md` در §۱ سطر `scripts/` را با `preflight · deploy · rollback · backup · update ·
next-batch` می‌آورد و در §۷ به `scripts/deploy.sh`، `scripts/preflight.sh`،
`scripts/backup.sh` و `scripts/update.sh` ارجاع می‌دهد؛ `README.md` هم هر پنج اسکریپت
`scripts/deploy.sh`، `scripts/rollback.sh`، `scripts/preflight.sh`، `scripts/backup.sh` و
`scripts/update.sh` را صریحاً فهرست می‌کند. خود فایل‌ها هم موجود و executable هستند
(`ls -l scripts/*.sh`).

**مرجع:** [`../06-infrastructure/deployment.md`](../06-infrastructure/deployment.md) §۱.

### ۱.۳ شمارش تست‌ها — **۱۱۳** (اصلاح شد)

| فایل | خط | ادعا | واقعیت |
| --- | --- | --- | --- |
| `README.md` (ریشه) | ۷۹ | «۲۱ فایل» | **اصلاح شد** — اکنون `find backend/src -name '*.spec.ts' \| wc -l` → **۱۱۳** (بازشماری ۲۰۲۶-۱۱-۳۰) |
| `README.md` (ریشه) | ۳۶۴ | «Jest — ۱۰۸ فایل *.spec.ts» | **اصلاح شد** — اکنون **۱۱۳** |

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
| «deploy خودکار نیست» | **دیگر درست نیست** — CI سبز روی `main` باعث اجرای `Deploy` (SSH + `scripts/deploy.sh`) می‌شود؛ مسیر دستی برای host بدون CD می‌ماند | [`../06-infrastructure/ci-cd.md`](../06-infrastructure/ci-cd.md) |
| «TLS نیست» | **درست است** — `nginx.conf` فقط `listen 80` | issue #22/#25 |

### ۱.۶ بازبینی ۲۰۲۶-۱۰-۲۷ — مغایرت‌های تازه (و اصلاح‌شده)

این موارد با اجرای فرمان روی همین چک‌اوت تأیید شده‌اند. موارد علامت‌خوردهٔ «اصلاح شد» در
`AGENTS.md` تصحیح شده‌اند؛ بقیه آگاهانه تصحیح **نشده‌اند** چون تصمیم انسانی‌اند.

| ادعا | واقعیت تأییدشده | تأیید |
| --- | --- | --- |
| `docs/05-api/endpoints.md` «جدول کامل مسیرها» | جدول روی **۱۱۲ مسیر / ۱۸ کنترلر** است (بخش `subscription` در ۲۰۲۶-۱۲-۰۱ همگام شد)؛ کد امروز **۱۳۸ مسیر / ۲۴ کنترلر** دارد و `audit`, `complaint`, `ratings`, `recommendations`, `reports` در جدول نیستند. **نیازمند بازسازی** | مقایسهٔ اسکریپتی `@Controller`/`@Get…` با جدول سند |
| `AGENTS.md` §CI: «پایپلاین CI روی هر push و PR اجرا می‌شود» | **اصلاح شد** — `.github/workflows/ci.yml` از ۲۰۲۶-۱۲-۱۰ روی هر push/PR اجرا می‌شود؛ پایپلاین قدیمی در `1356802` حذف شده بود | `ls .github/workflows/` · `gh workflow list` |
| `AGENTS.md`: «`scripts/deploy.sh`، اسکریپت rollback و CI … هنوز وجود ندارند» | **اصلاح شد** — `AGENTS.md` §۱/§۷ و `README.md` اسکریپت‌ها را فهرست می‌کنند (§۱.۲) | `ls -l scripts/` |
| `AGENTS.md` §Multi-agent: «`orchestrator` همان `default_agent` است» + ردیف `agent/orchestrator.md` | `orchestrator` در `8a0a756` حذف شده؛ اکنون یک `lead` اصلی + ۸ subagent (`recon`, `contract`, `backend`, `frontend`, `admin`, `verify`, `review`, `deploy`) وجود دارد | `cat .opencode/opencode.json` · `ls .opencode/agents/` |
| `AGENTS.md`: «کانفیگ hot-reload نمی‌شود، opencode را ری‌استارت کنید» | V2 کانفیگ و agent/skill را روی save دوباره بارگذاری می‌کند (`/reload` اجباری) | مستندات V2 + مشاهدهٔ زنده |
| `AGENTS.md`: مدل‌های `opencode/space-bunny-free` و `opencode/muse-spark-1.3-contributor-free` | **هیچ‌کدام در کاتالوگ این حساب نیستند**؛ agent پین‌شده به آن‌ها اجرا نمی‌شود. شناسه‌های رایگانِ موجود در `AGENTS.md` فهرست شده‌اند | `opencode models \| grep -E 'space-bunny\|contributor-free'` |
| `subagent_depth` در سطح بالای `opencode.json` | V2 این فیلد V1 را **نادیده می‌گیرد**؛ جای درست `experimental.subagent_depth` است (پیش‌فرض هم ۱ است، پس رفتار امروز یکی است) | راهنمای مهاجرت V2 |
| `docs/README.md`: «۳۴ صفحهٔ `page.tsx`» | **۳۶** | `find frontend/src/app -name 'page.tsx' \| wc -l` |
| `docs/README.md`: «۱۴ ماژول در `backend/src/app.module.ts`» | در `app.module.ts` ۱۳ ورودی ثبت شده و `PushModule` از `order.module.ts` می‌آید؛ ۱۴ **پوشهٔ** ماژول وجود دارد | `grep -n Module backend/src/app.module.ts` · `grep -rn PushModule backend/src` |
| `AGENTS.md`: «`gh` v2.46.0، احراز هویت‌شده» | تأیید شد (`gh auth status` سبز، ۲۰۲۶-۱۰-۲۹) | `gh --version` · `gh auth status` |
| `AGENTS.md` §GitHub issues: tracker همان GitHub است | `git remote -v` اکنون `git@github-avyd:avyd-c/avyd.git` (`github.com/avyd-c/avyd`) را نشان می‌دهد و `gh` احراز هویت‌شده است ⇒ **قطعی: GitHub** | `git remote -v` · `gh auth status` |

> **تصمیم‌های باز (انسان باید بگیرد):** مدل کدام agentها به کدام شناسهٔ رایگان تغییر کند.
> tracker **GitHub** است و در `AGENTS.md` ثبت شده — ابهام قبلی (GitLab در برابر GitHub) حل شد.

---

## ۲. فضاهای خالیِ بزرگ — قابلیت‌های ناتمام

| قابلیت | وضعیت | issue |
| --- | --- | --- |
| **اپ اندروید** | پکیج `mobile/` در فاز **بیس**: هسته، ورود متصل به API، تم، ترجمه و پولر فید آماده. **هیچ صفحهٔ کسب‌وکاری ندارد** و **در CI نیست** | فاز ۱ به بعد در [`../09-mobile/roadmap.md`](../09-mobile/roadmap.md) |
| **پوشش‌دهی فید برای اپ** | پولر ۳۰ ثانیه‌ای همیشه اجرا می‌شود؛ اتصال به چرخهٔ عمر اپ در فاز ۱ | فاز ۱ · ۱.۵ |
| **اشتراک/پلن** | controller و مسیرها پیاده شده‌اند؛ آنچه مانده **اعمال/اجرای محدودیت پلن** است، نه خود API | **#28** (`size:L`) |
| **پیام‌رسانی مشتری** | `messaging.service.ts` هست، **controller و route ندارد** | **#29** (`size:L`) |
| **تاریخچهٔ نسخهٔ رسپه + هزینهٔ غذا** | بک‌اند هر دو را دارد، **UI ندارد** | **#31** (`size:M`) |
| **جستجو/فیلتر منوی عمومی + گزینه‌های آیتم** | وجود ندارد | **#33** (`size:L`) |
| **تایم‌لاین وضعیت + یادداشت مشتری + ETA** | وجود ندارد | **#34** (`size:L`) |
| **i18n فرانت‌اند** | بک‌اند i18n دارد، **UI فارسی hardcode است** | **#37** (`size:L`) |
| **کش منوی عمومی برای آفلاین** | وجود ندارد | **#38** |
| **نوار پیشرفت آپلود + وضعیت پردازش سمت سرور** | انجام شد (آپلود با پروگرس، لغو با AbortController، پاک‌سازی orphan در interceptor) | — |
| **کتابخانهٔ رسانه per-user** | بک‌اند کامل (`/media` + `stats`/`update` + سهمیهٔ پلن + `StorageService` با درایور local/S3) و UI دارد (صفحهٔ `dashboard/media` + گالری‌پیکر در فیلدهای منو/دسته/آیتم/لوگو) | — |
| **ورود/خروج CSV انبار + شمارش** | وجود ندارد | **#32** (`size:L`) |
| **دستیار هوشمند** | موج ۰ کامل است: بکاند نوشتن تراکنشی/post-verify با `AuditLog`، binding پیشنهاد، analytics واحد، resolve نام، refund سهمیه و snapshot صادق دارد؛ وب با idempotency و بدون عدد ساختگی؛ موبایل قرارداد موج ۰ را رعایت میکند (gate موبایل در این محیط بهدلیل نبود Flutter SDK اجرا نشد). باقی: موجهای ۱–۴ (حافظه/حلقه/RAG/streaming). | موج ۱ به بعد |
| **پوشش‌دهی رخدادهای push** | push فقط روی **سفارش جدید**؛ تغییر وضعیت و انبار ندارد | فاز ۴ |
| **درگاه پرداخت** | متصل نیست — فقط فیلد `payment_methods` در پروفایل | — |

---

## ۳. بدهی فنی (tech-debt)

| مورد | وضعیت | issue |
| --- | --- | --- |
| **۱۲ سرویس/repository بدون spec colocated** (از ۲۳) | شامل `menu.service.ts` | **#17** (`size:L`, `priority:high`) |
| **`@tanstack/react-query` وابستهٔ مرده** | نصب، بلااستفاده، با قاعدهٔ پروژه در تضاد | **#18** (`size:S`) |
| **سه فرم بدون zod/resolver** | `useForm` خام | **#13** |
| **`img` به‌جای `next/image`** + سه سرکوب eslint | — | **#15** |
| **توست‌های خطا `message` را object فرض می‌کنند** | خطاهای validation خالی رندر می‌شوند | **#12** |
| **`fs` همزمان در مسیر درخواست آپلود** + بلعیدن خطاها | رفع شد: `UploadService` ناهمگام است، خطای دیسک `upload.save_failed` می‌دهد و پاک‌سازی orphan در هر دو مسیر throw انجام می‌شود | — |

---

## ۴. امنیت

| مورد | وضعیت | issue |
| --- | --- | --- |
| **بدون TLS** | `COOKIE_SECURE=true` روی این استک **کار نمی‌کند** — cookie auth تولید می‌شکند | **#22** (`priority:high`) |
| **کوکی access/refresh در فایل متن ساده** | ظرف کوکی اپ روی `FileStorage` است؛ توکن refresh یک هفته زندگی می‌کند. راه سخت‌کارشده: `Storage` سفارشی روی `flutter_secure_storage` | فاز ۵ |
| **نشست مشترک به‌ازای هر کاربر** | کلید `refresh:<userId>` در Redis ⇒ ورود از دستگاه دوم، اول را باطل می‌کند (`token.service.ts:12`) | پیشنهاد در [`../09-mobile/auth-and-api.md`](../09-mobile/auth-and-api.md) §۶ |
| **refresh فقط با کوکی** | DTO بی‌استفادهٔ `refreshTokenDto` وجود دارد ولی هیچ کنترلری از آن استفاده نمی‌کند؛ کلاینت بومی ناچار است کوکی مدیریت کند | همان بالا |
| بررسی مالکیت دوباره unscoped خوانده می‌شود | شکاف check-then-act در repositoryهای منو | **#9** |
| پایانه‌های عمومی سفارش وجود سفارش را لو می‌دهند | 404 (موجود) در برابر 401 (توکن غلط) → oracle | **#44** |
| ریفرش روی مسیرهای عمومی شلیک می‌شود | بازدیدکننده logout می‌شود | **#45** |
| کارت و تاریخچه در localStorage | — | **#19** |
| **`MessagingService` شماره/ایمیل کامل را log می‌کند** | سطح debug | **#47** |
| **مکانیزم migration دیتابیس** | **حل شد** — PostgreSQL + Prisma؛ `prisma/migrations/` نسخه‌دار و `prisma migrate deploy` در CMD بک‌اند. | #27 (بسته) |

---

## ۵. زیرساخت و UX

| مورد | وضعیت | issue |
| --- | --- | --- |
| **dev از production جا زده** | بدون restart policy، بدون log rotation، بدون حجم `uploads` | **#24** |
| **healthcheck پورت را hardcode می‌کند**، ایمیج‌های unpinned، هر دو استک `8080` | — | **#25** |
| **لینک‌های شکسته 404** | `/demo` — `/register` و `/dashboard/analytics` حالا redirect هستند | **#6** |
| **صفحهٔ امنیت داشبورد ساختگی** | 2FA فیک، دستگاه‌های فیک، دکمهٔ مرده | **#11** |
| **آمار صفحهٔ خانهٔ داشبورد hardcode** | **حل شد** — Daily Pulse از `GET /reports/overview` می‌خواند | **#16** |
| **متن انگلیسی hardcode در UI فارسی** + مشکل bidi | — | **#14** |
| **پیجینیشن ادمین بدون اعتبارسنجی/سقف** | query پارامتر | **#10** |
| **نمایش قیمت استاندارد نیست** | جداکنندهٔ هزارگان | **#42** (`priority:high`) |

---

## ۶. خلاصهٔ آماری (لحظهٔ نگارش)

| دسته | تعداد (باز) |
| --- | --- |
| کل issueهای باز | ~۳۶ |
| `priority:high` | ۸ |
| `size:L` (غیرقابل خودکار در یک نوبت) | ۱۳ |
| `area:both` (نیازمند contract) | ۱۰ |
| `in-progress` | ۲ (`#20`، `#23` — هر دو عملاً انجام شده) |

---

## ۷. چیزهایی که **عمداً** وجود ندارد (نه باگ)

| مورد | دلیل |
| --- | --- |
| تست فرانت‌اند | بدون درخواست صریح اضافه نمی‌شود |
| تست ویجت در اپ | فقط تست pure؛ بدون درخواست صریح اضافه نمی‌شود |
| React Query | وضعیت سرور در Redux است — قاعدهٔ آگاهانه |
| WebSocket/SSE | `setInterval` — آگاهانه ساده نگه داشته شده |
| **push برای اندروید** | بک‌اند فقط Web Push مرورگر دارد؛ مسیر ثبت توکن دستگاه ساخته نشده — [`../09-mobile/notifications.md`](../09-mobile/notifications.md) |
| **تبدیل تاریخ شمسی در اپ** | تصمیم باز؛ هیچ بستهٔ دارتی با Dart 3 سازگار نیست — [`../09-mobile/stack.md`](../09-mobile/stack.md) §۳.۲ |
| `middleware.ts` فرانت | محافظت سمت کلاینت + **authorization سمت سرور** |
| `PUT`/`PATCH` | قاعدهٔ مسیر `POST /update` |
| پیشوند `/api` در بک‌اند | Nginx پیشوند را برمی‌دارد — اضافه کردن = مسیرهای دوبل |
| deploy از CI | **هرگز** — فقط agent/انسان روی سرور |
| merge خودکار PR | انسان |
| TLS | **نه عمدی** — پیاده‌نشده، issue #22 |

---

## ۸. مغایرت‌هایی که این سند اصلاح کرد

| سند | ادعای قدیمی | واقعیت |
| --- | --- | --- |
| `05-api/endpoints.md` | «۵۵ مسیر در ۱۱ کنترلر» | **۱۳۸ مسیر در ۲۴ کنترلر** — جدول سند هنوز ۱۰۹/۱۸ است و باید بازسازی شود |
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
