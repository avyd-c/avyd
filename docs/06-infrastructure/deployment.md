# استقرار (Deployment)

<div dir="rtl">

## پروفایل‌ها

- `local-dev`: بدون deploy.
- `server-staging`: deploy مجاز.
- `server-production`: فقط با تأیید صریح انسان.

تشخیص: `DEPLOY_PROFILE` → compose project → checkout path.

## CI/CD

استقرار خودکار از GitHub Actions انجام می‌شود؛ جزئیات کامل (triggerها،
secretها، rollback و عیب‌یابی) در [`ci-cd.md`](./ci-cd.md):

- **CI** (`.github/workflows/ci.yml`): lint/test/build سه پکیج Node + همهٔ
  harnessهای `scripts/tests` + build سه image تولیدی روی هر push و PR.
- **Deploy** (`.github/workflows/deploy.yml`): بعد از سبز شدن CI روی push به
  `main`، با SSH روی `DEPLOY_PATH` اجرا می‌شود و همان `scripts/deploy.sh` را
  صدا می‌زند؛ سپس `GET /admin/` را smoke می‌کند و در شکست به
  `.git/avyd-last-good-sha` برمی‌گردد.

## اسکریپت‌ها

- `scripts/deploy.sh`, `scripts/rollback.sh`, `scripts/preflight.sh` (موجود و executable).
  `deploy.sh` بعد از health و قبل از smoke داخل کانتینر nginx اول template را با نسخهٔ
  mountشده مقایسه می‌کند: اگر فرق کنند (mount تک‌فایلی به inode قدیمی قفل می‌ماند و envsubst
  فقط هنگام start اجرا می‌شود، #403) nginx را force-recreate می‌کند و تا healthy شدنش صبر
  می‌کند؛ اگر یکی باشند `nginx -t` و در صورت معتبر بودن `nginx -s reload` را اجرا می‌کند تا
  تغییر `snippets` / `tls` بدون recreate اعمال شود (#251). شکست هر کدام کل deploy را fail
  می‌کند.
  `preflight.sh` در production سه متغیر `MELIPAYAMAK_USERNAME` /
  `MELIPAYAMAK_PASSWORD` / `MELIPAYAMAK_SENDER` را هم الزامی میکند (#49): بدون آنها
  adapter کنسول انتخاب میشود که «ارسال شد» میگوید ولی OTP نمیرسد.
  `MELIPAYAMAK_BASE_URL`، `MELIPAYAMAK_PATTERN_ID` و `MELIPAYAMAK_TIMEOUT_MS`
  پیشفرض دارند و الزامی نیستند. این بررسی فقط برای هدف `prod` اجرا میشود و با
  `DEPLOY_PROFILE=local-dev` میتوان از آن صرفنظر کرد.
- `scripts/backup.sh` (بکاپ pg_dump + والیوم uploads؛ جزئیات: `backup-restore.md`).
- `scripts/update.sh` برای hostهایی که با CD مدیریت **نمی‌شوند**.
- `scripts/update-with-proxy.sh [prod|dev] --proxy URL` برای hostهایی که دسترسی مستقیم به
  github/npm/docker ندارند: پروکسی را اثبات میکند، سپس به `deploy.sh` میسپارد و متغیرهای
  پروکسی را هنگام خروج پاک میکند. **پروکسی الزامی است** (`--proxy` یا `PROXY_URL`)؛ هیچ
  پیشفرضی وجود ندارد و اجرا بدون آن با خروج 2 و پیام usage متوقف میشود.

## Runbook — خودکار (مسیر معمول)

1. merge/push به `main`.
2. CI سبز می‌شود (`CI success`).
3. workflow `Deploy` همان commit را روی سرور checkout و `deploy.sh prod` را
   اجرا می‌کند.
4. health محدود + smokeها (شامل `/admin/`). healthcheck بکاند و smoke A مسیر
   `GET /api/health/ready` را میزنند (Prisma `SELECT 1` + round-trip ردیس؛ فقط 200 یعنی سالم)
   و smoke D علاوه بر envelope، کد 404 را هم assert میکند — یک 500 با envelope مشابه رد میشود (#41).
5. در شکست: rollback خودکار به آخرین commit سالم؛ گزارش در job summary.

هیچ‌کس نباید از لپ‌تاپ روی سرور SSH بزند و deploy دستی کند؛ منبع تغییر
workflow است.

## Runbook — دستی (fallback / host بدون CD)

1. `git pull --ff-only`
2. `docker compose up -d --build`
3. صبر برای healthy (healthcheckها).
4. smoke test (curl).
5. در صورت شکست: rollback به commit قبلی.

## Rollback

- خودکار: workflow در شکست، `scripts/rollback.sh prod <last-good>` را اجرا می‌کند.
- دستی: `Deploy → Run workflow` با `ref` قدیمی، یا روی سرور
  `./scripts/rollback.sh prod <good-sha>`.
- داده در volumes باقی می‌ماند (postgres-data, redis-data, uploads-data).
- migrationها forward-only هستند؛ بازگشت کد، schema را برنمی‌گرداند. برای آن
  restore از [`backup-restore.md`](./backup-restore.md) لازم است.

## به‌روزرسانی دستی (بدون logout)

- بدون دسترسی مستقیم: `./scripts/update-with-proxy.sh prod --proxy http://<proxy-host>:<port>`
  — آدرس پروکسی را اپراتور میدهد؛ هیچ پروکسی پیشفرضی وجود ندارد.
- فقط `scripts/update.sh [prod|dev]` — pull با `--ff-only` (هرگز مرج نمی‌کند) + همان
  preflight/health/smoke مربوط به `deploy.sh` + اثبات زنده‌ماندن سشن‌ها (dbsize ردیس
  و container idهای postgres/redis قبل و بعد).
- سشن‌ها زنده می‌مانند چون هیچ والیومی دست نمی‌خورد (`postgres-data`، `redis-data`،
  `uploads-data`)؛ رفرش‌توکن‌ها در Redis هستند (`refresh:<userId>`، TTL هفت‌روزه).
- هرگز `down -v`، `prune` یا `volume rm` — نابودی والیوم‌ها = logout همه.
- روی سروری که CD آن را مدیریت می‌کند از این مسیر استفاده نکنید؛ checkout در
  حالت detached HEAD است و منبع تغییر، workflow است.

## به‌روزرسانی توپولوژی

- تغییر topology → این سند + `docker.md` + `nginx.md`
- تغییر trigger/secret/رفتار deploy → [`ci-cd.md`](./ci-cd.md) + `AGENTS.md` §10

</div>
