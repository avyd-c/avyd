# کیفیت (Quality)

<div dir="rtl">

## CI — GitHub Actions (`.github/workflows/ci.yml`)

هر push به `main`/`develop` و هر pull request این jobها را اجرا می‌کند؛
`ubuntu-24.04`، Node `22` و `npm@11` (همان نسخهٔ lockfile و ایمیج‌ها):

| job | چه چیزی |
| --- | --- |
| `Backend` | `prisma generate` · eslint بدون `--fix` · `npm test` · `npm run build` |
| `Frontend` | `npm run lint` · `npm run test` · `npm run build` با `NEXT_PUBLIC_API_URL=/api` |
| `Admin` | `npm run lint` · `npm run test` · `npm run build` با `VITE_API_URL=/api` |
| `Scripts` | همهٔ `scripts/tests/*.sh` با `bash`؛ harnessها ماک هستند (بدون استک زنده، deploy واقعی یا شبکه) و چند تا فقط `docker compose config` را render می‌کنند |
| `Docker images` | `docker compose -f docker-compose.yml config --quiet` · `docker compose -f docker-compose.dev.yml --env-file docker-compose.dev.env config --quiet` · build سه image تولیدی |
| `CI success` | gate نهایی و تنها check لازم برای branch protection |

CI به PostgreSQL/Redis نیاز ندارد (اسپک‌های بک‌اند unit هستند). trigger،
secretها، deploy و rollback در [`ci-cd.md`](./ci-cd.md) توضیح داده شده‌اند.
پایپلاین قدیمی (دو job روی runner با تگ `novis`) در `1356802` حذف شده بود؛
این نسخه جایش را گرفته و admin و image build را هم پوشش می‌دهد.

## دروازهٔ دستی

همین فرمان‌ها را CI روی هر push/PR هم اجرا می‌کند؛ این نسخه برای قبل از push
محلی و برای پکیجی است که در CI نیست (mobile).

```bash
cd backend && npx eslint "{src,apps,libs,test}/**/*.ts" && npm test && npm run build
cd frontend && npm run lint && npm run test && npm run build
cd admin && npm run lint && npm run test && npm run build
```

## mobile

`flutter analyze && flutter test && flutter build apk` باید دستی اجرا شود؛
mobile عمداً در CI نیست (Flutter روی runnerهای GitHub نصب نیست).

## advisoryهای پذیرفته‌شده (backend)

پس از #348 و #395، `cd backend && npm audit --omit=dev` فقط زنجیرهٔ Prisma را
گزارش می‌کند: `prisma` (مستقیم)، `@prisma/config` و `effect` (high). تنها
«fix» پیشنهادی npm، **downgrade به `prisma@6.12.0`** است (major) که نه رفع
آسیب‌پذیری است و نه با Prisma 7 + driver adapter فعلی سازگار؛ بنابراین تا
انتشار نسخهٔ patch‌شدهٔ ۷.x از سوی upstream پذیرفته و پیگیری می‌شود.
`cross-spawn` (فقط ویندوز) و `@fastify/middie` (middleware ثبت نمی‌شود) هم
پیش‌تر به همین دلیل پذیرفته شده بودند و دیگر در گزارش audit ظاهر نمی‌شوند.

## به‌روزرسانی

- job جدید → `.github/workflows/ci.yml` + این سند + [`ci-cd.md`](./ci-cd.md)
- تغییر دروازهٔ دستی → همین سند + `AGENTS.md` §11

</div>
