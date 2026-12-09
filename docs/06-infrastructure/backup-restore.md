# بکاپ و بازگردانی (Backup & Restore)

<div dir="rtl">

> وضعیت: اسکریپت بکاپ روی استک زنده اثبات شد (بخش «اثبات» پایین)؛
> اجرای کامل بازگردانی روی dev هنوز انجام نشده (استک prod زنده بود و هر دو استک
> یک پورت را publish می‌کنند) — دستورات زیر همان مسیری‌اند که برای اثبات روی dev
> اجرا می‌شوند.

## چه چیزی بکاپ گرفته می‌شود

- `postgres-data` / `postgres-dev-data` → `postgres.dump` (داخل کانتینر `postgres` با `pg_dump -Fc`).
- `uploads-data` (پروداکشن) یا `/app/uploads` داخل کانتینر `backend` (دِو، که والیوم آپلود ندارد) → `uploads.tar.gz`.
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

خروجی هر اجرا: `postgres.dump` + `uploads.tar.gz` + `manifest.txt` (کامیت، تاریخ UTC، تارگت).

## بازگردانی (دستورات — اجرای کامل روی dev هنوز در انتظار است)

> هشدار: بازگردانی کد (rollback) داده را برنمی‌گرداند. اسکیمای فعلی از
> migrationهای Prisma می‌آید؛ اگر دیپلوی بد اسکیما را عوض کرده باشد، rollback کد +
> `prisma migrate deploy` اسکیما را برمی‌گرداند و داده باید جدا از بکاپ بالا بیاید.
> برای داده، `pg_restore` را با نسخهٔ اسکیمای همان بکاپ اجرا کنید.

استک مقصد را اول متوقف کنید — `stop` (نه `down`؛ کانتینرها و والیوم‌ها می‌مانند):

```bash
# ۰. توقف سرویس‌ها بدون حذف کانتینر/والیوم
docker compose -f docker-compose.dev.yml stop
# فقط Postgres را برای restore بالا بیاورید
docker compose -f docker-compose.dev.yml start postgres
# هرگز: docker compose down -v (والیوم‌های postgres/uploads را می‌برد)

# ۱. PostgreSQL — dev
cat backups/<ts>-prod/postgres.dump | docker compose -f docker-compose.dev.yml exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner'

# ۱ب. PostgreSQL — prod (اعتبارنامه‌ها داخل کانتینر؛ فقط با تأیید صریح انسان)
cat backups/<ts>-prod/postgres.dump | docker compose -f docker-compose.yml exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner'

# ۲. آپلودها — پروداکشن (روی والیوم مقصد؛ استک را قبلش نگه دارید، هر دو استک هم‌زمان بالا نباشند)
docker run --rm -v avyd_uploads-data:/data -v "$PWD/backups/<ts>-prod:/backup" \
  alpine sh -c 'rm -rf /data/* /data/..?* 2>/dev/null; tar xzf /backup/uploads.tar.gz -C /data'

# ۲ب. آپلودها — dev (داخل کانتینر backend، چون والیوم ندارد)
cat backups/<ts>-dev/uploads.tar.gz | docker compose -f docker-compose.dev.yml exec -T backend sh -c \
  'tar xzf - -C /app/uploads'

# ۳. بالا آوردن + سلامت + smoke (مثل deploy)
docker compose -f docker-compose.dev.yml up -d --build
./scripts/deploy.sh dev
```

## Rollback story

- باگ بد = کد بد → `scripts/rollback.sh` (کد قبلی rebuild می‌شود؛ داده دست نخورده).
- دادهٔ ازدست‌رفته/خراب = بکاپ بالا (postgres + uploads)؛ redis نیازی به restore ندارد.
- والیوم‌ها (`postgres-data`، `redis-data`، `uploads-data`) با `up -d --build` پاک نمی‌شوند؛
  تنها چیزی که نابودشان می‌کند `down -v` است — هرگز.

## اثبات (verified 2026-10-29)

- `./scripts/backup.sh prod --out /tmp/opencode/avyd-backup-test` روی استک زنده (read-only):
  `postgres.dump` + `uploads.tar.gz` ‏(۵٬۸۶۰٬۷۲۱ بایت) + `manifest.txt`، خروجی `RESULT: PASS`.
- restore کامل روی dev در این اجرا انجام نشد (استک prod زنده بود و هر دو استک یک پورت را publish می‌کنند)؛
  دستورات بالا همان مسیری‌اند که برای اثبات روی dev اجرا می‌شوند.
- drift موجود (خارج اسکوپ این ایشو): `deployment.md` به `scripts/smoke-test.sh` اشاره می‌کند که وجود ندارد —
  برای بک‌لاگ ثبت شد.

</div>
