# Docker

<div dir="rtl">

## دو استک

```bash
docker compose up -d --build                              # production
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml up --build  # development (watch + HMR)
```

## سرویس‌ها

| سرویس | تست سلامت |
| --- | --- |
| postgres | pg_isready |
| redis | redis-cli ping → PONG |
| backend | fetch('http://127.0.0.1:5000/health/ready') |
| frontend | fetch('http://127.0.0.1:3000/') |
| admin | wget --spider http://127.0.0.1:3100/ |
| nginx | wget --spider |

## نکات

- تک root `.env` (gitignored) همهٔ config production را نگه می‌دارد.
- Dev interpolation uses the committed, secret-free docker-compose.dev.env (DEV_* keys only) via --env-file; a production root .env cannot leak into dev (#7).
- Image baseها pinned: `node:22-bookworm-slim`, `postgres:16-alpine`, `redis:7-alpine`, `nginx:1.27-alpine`.
- Dockerfileها npm@11 pin می‌کنند (lockfile npm-11).
- هرگز `docker compose down -v` (drops volumes).
- `TZ` سرویس backend پیش‌فرض `Asia/Tehran` است (`${TZ:-Asia/Tehran}` (prod) / `${DEV_TZ:-Asia/Tehran}` (dev)). مرز «امروز»
  و باکت‌های ساعتی/روزانهٔ گزارش‌ها با همین تقویم ساخته می‌شوند؛ برای منطقهٔ دیگر
  فقط `TZ` را در root `.env` override کنید.

## به‌روزرسانی

- سرویس جدید → `docker-compose*.yml` + این سند

</div>
