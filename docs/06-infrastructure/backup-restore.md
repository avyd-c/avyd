# بکاپ و بازگردانی (Backup & Restore)

<div dir="rtl">

> وضعیت: اسکریپت بکاپ روی استک زنده اثبات شد (بخش «اثبات» پایین). مسیر بازگردانی
> پروداکشن بازنویسی شد تا فقط از compose پروداکشن استفاده کند، کل استک را متوقف
> کند و بازگردانی را به دیتابیس موقتی (scratch) ببرد — نه دیتابیس زنده. تمرین
> کامل روی dev مستند است؛ اجرای واقعی restore در این محیط انجام نشد (هیچ استک
> زندهای در اختیار نیست و دستورات مخرب عمداً اجرا نشدند).

## چه چیزی بکاپ گرفته می‌شود

- `postgres-data` / `postgres-dev-data` → `postgres.dump` (داخل کانتینر `postgres` با `pg_dump -Fc`).
- `uploads-data` (پروداکشن) یا `/app/uploads` داخل کانتینر `backend` (دِو، که والیوم آپلود ندارد) → `uploads.tar.gz`.
- `minio-data` (پروداکشن) / `minio-dev-data` (دِو) → `minio.tar.gz` → اشیاء. وقتی
  `STORAGE_DRIVER=s3` است یا سرویس `minio` بالاست **الزامی** است: نبود سرویس، نبود
  والیوم، خطای تار یا خالی بودن آرشیو → `RESULT: FAIL` و خروج غیرصفر. روی استک محلی
  (`local`) بدون مین‌یو عمداً «skipped» نوشته میشود. چون ایمیج `minio/minio` فاقد
  `tar` است، آرشیو از روی والیوم با کانتینر موقت `alpine` و مونت `:ro` گرفته میشود؛
  هیچ اعتبارنامهٔ MinIO خوانده یا چاپ نمیشود.
- `redis` عمداً خارج اسکوپ است: فقط سشن/OTP، قابل بازسازی.

## گرفتن بکاپ

```bash
./scripts/backup.sh prod                  # -> ./backups/<ts>-prod/
./scripts/backup.sh dev --out /tmp/bak    # استک dev
./scripts/backup.sh --help
```

اسکریپت فقط می‌خواند: `pg_dump`، تار با مونت `:ro`. هیچ کانتینری stop/remove/rebuild نمی‌شود؛
`down -v`، `prune` و `volume rm` در آن نیست. اعتبارنامه‌ها از env داخل کانتینر (`POSTGRES_*`)
خوانده می‌شوند و هرگز در شل هاست چاپ/export نمی‌شوند.

خروجی هر اجرا: `postgres.dump` + `postgres.list.txt` + `uploads.tar.gz` + `manifest.txt` (کامیت، تاریخ UTC، تارگت)
و روی استک s3 `minio.tar.gz`. اسکریپت مثل `deploy.sh` به طور خودکار
`COMPOSE_PROFILES=storage` را از `STORAGE_DRIVER=s3` فعال میکند تا سرویس مین‌یو دیده
شود. manifest وضعیت واقعی را مینویسد: `object storage via <volume>` در حالت s3 و
`skipped — local driver` فقط در حالت محلی. بکاپ ناقص هرگز `PASS` نمیشود: هر خطا
`RESULT: FAIL` و خروج غیرصفر میدهد (postgres، آپلودها یا اشیاء)؛ استک محلی تحت تأثیر نیست.

## بازگردانی (Restore) — مسیر امن

> هشدار: بازگردانی کد (rollback) داده را برنمیگرداند. اسکیمای فعلی از
> migrationهای Prisma میآید و `prisma migrate deploy` موقع بوت اجرا میشود
> (forward-only): rollback کد، اسکیمای قدیمی یا داده را برنمیگرداند. برای داده
> فقط از بکاپی استفاده کنید که با همان اسکیما ساخته شده است.

قواعد غیرقابل مذاکره (پیش از هر دستور):

- هر target با compose file همان target کار میکند: پروداکشن `docker-compose.yml`
  (پروژهٔ `avyd`) و دِو `docker-compose.dev.yml` (پروژهٔ `avyd-dev`). هرگز compose
  فایل دیگری را برای target دیگری به کار نبرید.
- ⛔ گزینهٔ `--clean` (drop/recreate اشیای موجود) را روی دیتابیس زنده به کار نبرید.
  بازگردانی فقط به دیتابیس موقتی انجام میشود تا چیزی حذف/بازسازی نشود.
- والیومها (`postgres-data`، `uploads-data`، `minio-data`) را حذف نکنید: نه
  `down -v` و نه `volume rm`. `stop` کافی است؛ کانتینرها و والیومها میمانند.
- `<ts>` برچسب زمانی پوشهٔ بکاپ است (مثلاً `20261211T120000Z-prod`)؛ قبل از کپی،
  نام پوشهٔ واقعی را جایگزین کنید.

<!-- RESTORE-PROD:START -->

### پروداکشن — بازگردانی امن

صفر. اسنپشات ایمنی از وضعیت فعلی (فقط خواندن؛ مسیر برگشت شماست):

```bash
./scripts/backup.sh prod --out "backups/pre-restore-$(date -u +%Y%m%dT%H%M%SZ)"
```

یک. اعتبارسنجی آرشیو پیش از توقف — `pg_restore --list` فقط فهرست محتویات آرشیو
را میخواند و به DB زنده دست نمیزند (همان کاری که `backup.sh` موقع بکاپ انجام
میدهد و در `postgres.list.txt` مینویسد):

```bash
docker compose -f docker-compose.yml exec -T postgres sh -c 'pg_restore --list' \
  < backups/<ts>-prod/postgres.dump | head -n 20
# خروجی خالی یا خطا = متوقف شوید؛ از این بکاپ استفاده نکنید.
```

دو. کل استک پروداکشن را متوقف کنید تا نویسندهٔ دیگری نماند (همهٔ سرویسها، نه فقط
postgres؛ کانتینرها و والیومها میمانند):

```bash
docker compose -f docker-compose.yml stop
docker compose -f docker-compose.yml start postgres
docker compose -f docker-compose.yml ps   # فقط postgres باید Active باشد
```

سه. بازگردانی به دیتابیس موقتی (scratch)، **نه** دیتابیس زنده:

```bash
docker compose -f docker-compose.yml exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d postgres \
    -c "DROP DATABASE IF EXISTS avyd_restore_scratch;" \
    -c "CREATE DATABASE avyd_restore_scratch;"'

cat backups/<ts>-prod/postgres.dump | docker compose -f docker-compose.yml exec -T postgres \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d avyd_restore_scratch --no-owner'
```

چهار. تأیید صریح دیتابیس موقتی پیش از هر جابهجایی — تعداد ردیفها را با اعداد ثبتشده
قبل از حادثه مقایسه کنید؛ هر جدول خالی یا خطا = توقف:

```bash
docker compose -f docker-compose.yml exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d avyd_restore_scratch \
    -c "SELECT count(*) FROM users;" \
    -c "SELECT count(*) FROM orders;" \
    -c "SELECT count(*) FROM menus;" \
    -c "SELECT count(*) FROM inventory_items;"'
```

پنج. ارتقای دیتابیس موقتی به دیتابیس زنده با جابهجایی نام (rename). چون استک متوقف
است هیچ کانکشنی به دیتابیس زنده باقی نمانده و `POSTGRES_DB` تغییری نمیکند. نام دیتابیس
زنده را از داخل کانتینر میخوانیم (نه حدس، نه چاپ اسرار):

```bash
LIVE_DB="$(docker compose -f docker-compose.yml exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d postgres -Atc \
   "SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY 1 LIMIT 1"')"
[ -n "$LIVE_DB" ] || { printf 'live DB name not resolved\n' >&2; exit 1; }

docker compose -f docker-compose.yml exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "ALTER DATABASE $1 RENAME TO ${1}_pre_restore;" \
    -c "ALTER DATABASE avyd_restore_scratch RENAME TO $1;"' sh "$LIVE_DB"
```

دیتابیس قدیمی (`<live-db>_pre_restore`) را تا زمانی که کل استک سالم شود نگه دارید؛
فقط پس از تأیید نهایی حذفش کنید. `ON_ERROR_STOP=1` تضمین میکند که اگر rename اول
شکست خورد، دومی اجرا نشود؛ اگر rename دوم شکست خورد، بلافاصله با
`ALTER DATABASE <live-db>_pre_restore RENAME TO <live-db>;` وضعیت را برگردانید.

شش. آپلودها و اشیاء (استک هنوز متوقف است؛ حذف فقط روی والیوم مقصد). اگر بکاپ
`minio.tar.gz` ندارد (driver محلی)، سه خط مین‌یو را رد کنید:

```bash
docker run --rm -v avyd_uploads-data:/data -v "$PWD/backups/<ts>-prod:/backup" \
  alpine sh -c 'rm -rf /data/* /data/..?* 2>/dev/null; tar xzf /backup/uploads.tar.gz -C /data'

docker compose -f docker-compose.yml --profile storage stop minio
docker run --rm -v avyd_minio-data:/data -v "$PWD/backups/<ts>-prod:/backup" \
  alpine:3.21 sh -c 'rm -rf /data/* /data/..?* 2>/dev/null; tar xzf /backup/minio.tar.gz -C /data'
docker compose -f docker-compose.yml --profile storage start minio
```

هفت. بالا آوردن + سلامت + smoke (همان مسیر deploy):

```bash
docker compose -f docker-compose.yml up -d --build
./scripts/deploy.sh prod
```

<!-- RESTORE-PROD:END -->

<!-- RESTORE-DEV:START -->

### دِو — تمرین کامل بازگردانی (restore drill)

روی دِو میشود کل مسیر را تمرین کرد چون دادهٔ آن قابل بازسازی است. همان قواعد بالا
را رعایت کنید، فقط compose و پروژهٔ دِو (`avyd-dev`، دیتابیس `avyd_dev`) جایگزین
میشود:

صفر. بکاپ دِو + بررسی آرشیو:

```bash
./scripts/backup.sh dev --out "backups/<ts>-dev"
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml exec -T postgres \
  sh -c 'pg_restore --list' < backups/<ts>-dev/postgres.dump | head -n 20
```

یک. stop کل استک دِو و start فقط postgres:

```bash
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml stop
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml start postgres
```

دو. بازگردانی به دیتابیس موقتی دِو:

```bash
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d postgres \
    -c "DROP DATABASE IF EXISTS avyd_dev_scratch;" \
    -c "CREATE DATABASE avyd_dev_scratch;"'
cat backups/<ts>-dev/postgres.dump | docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml exec -T postgres \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d avyd_dev_scratch --no-owner'
```

سه. تأیید صریح (همان جدولها):

```bash
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d avyd_dev_scratch \
    -c "SELECT count(*) FROM users;" -c "SELECT count(*) FROM orders;"'
```

چهار. ارتقا با rename:

```bash
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "ALTER DATABASE avyd_dev RENAME TO avyd_dev_pre_restore;" \
    -c "ALTER DATABASE avyd_dev_scratch RENAME TO avyd_dev;"'
```

پنج. اشیاء، سپس بالا آوردن استک دِو و اعتبارسنجی نهایی. آپلودها داخل کانتینر
backendاند و فقط وقتی کانتینر بالاست قابل بازنویسیاند، بنابراین پس از `up` میآیند:

```bash
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml --profile storage stop minio
docker run --rm -v avyd-dev_minio-dev-data:/data -v "$PWD/backups/<ts>-dev:/backup" \
  alpine:3.21 sh -c 'rm -rf /data/* /data/..?* 2>/dev/null; tar xzf /backup/minio.tar.gz -C /data'
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml --profile storage start minio
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml up -d --build
cat backups/<ts>-dev/uploads.tar.gz | docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml exec -T backend sh -c 'tar xzf - -C /app/uploads'
./scripts/deploy.sh dev
```

پس از اتمام، نتیجهٔ تمرین (تاریخ، commit، تعداد ردیفها و خروجی deploy) را در
بخش «اثبات» ثبت کنید.

<!-- RESTORE-DEV:END -->

## Rollback story

- باگ بد = کد بد → `scripts/rollback.sh` (کد قبلی rebuild میشود؛ داده دست نخورده).
  migrationها forward-onlyاند و `prisma migrate deploy` موقع بوت اجرا میشود؛
  rollback کد اسکیما/داده را عقب نمیبرد.
- دادهرفته/خراب = بکاپ بالا (postgres + uploads + در استک s3 اشیاء MinIO)؛
  بازگردانی کد اشیاء را برنمیگرداند — مرحلهٔ شش مسیر مربوطه را اجرا کنید؛
  redis نیازی به restore ندارد.
- والیومها (`postgres-data`، `redis-data`، `uploads-data`، `minio-data`/`minio-dev-data`)
  با `up -d --build` پاک نمیشوند؛ تنها چیزی که نابودشان میکند `down -v` است — هرگز.
## اثبات (verified 2026-10-29)

- `./scripts/backup.sh prod --out /tmp/opencode/avyd-backup-test` روی استک زنده (read-only):
  `postgres.dump` + `uploads.tar.gz` ‏(۵٬۸۶۰٬۷۲۱ بایت) + `manifest.txt`، خروجی `RESULT: PASS`.
- restore کامل روی استک زنده در این اجرا انجام نشد (هیچ استک زندهای در محیط نیست و
  دستورات مخرب عمداً اجرا نشدند). مسیر متنی دقیق و قابل تکرار در بالا مستند است.

## اثبات هارنس (2026-12-11، ایشو #47)

- `bash scripts/tests/restore-runbook-safety.spec.sh` — فقط متن/grep، بدون اجرای
  هیچ دستور بازگردانی: ۲۴/۲۴. پیش از اصلاح ۴/۲۴ بود (کد `pg_restore` با گزینهٔ
  drop/recreate، compose دِو در مسیر پروداکشن، نبود scratch/تأیید و نبود
  `pg_restore --list`).
- `bash scripts/tests/backup-s3.spec.sh` — ۷/۷، بدون تغییر (ماک docker/git، بدون استک زنده).
- `bash -n` روی اسکریپتهای تغییریافته و `git diff --check` — تمیز.
- بکاپ/راستور واقعی روی MinIO زنده در این اجرا اجرا نشد (هیچ استک زنده یا سرویس
  مین‌یو در محیط نیست)؛ دستورات مسیر دِو همانهاییاند که باید روی استک dev با profile
  `storage` اثبات شوند.
- drift موجود (خارج از اسکوپ این ایشو): `deployment.md` به `scripts/smoke-test.sh`
  اشاره میکند که وجود ندارد — برای بکلاگ ثبت شد.
</div>
