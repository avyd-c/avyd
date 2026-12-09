# 02 — راه‌اندازی

<div dir="rtl">

| سند | چه چیزی را پوشش می‌دهد |
| --- | --- |
| [`quickstart.md`](./quickstart.md) | شروع سریع |
| [`local-development.md`](./local-development.md) | راه‌اندازی کامل backend + frontend |
| [`environment.md`](./environment.md) | متغیرهای محیطی |
| [`troubleshooting.md`](./troubleshooting.md) | خطاهای پرتکرار |

---

## پیش‌نیازها

- Node.js 22, npm 11.
- PostgreSQL 16, Redis 7.
- (اختیاری) Flutter 3.35+ برای mobile.

## شروع سریع

```bash
cd backend && cp .env.sample .env && npm install && npm run start:dev
cd frontend && npm install && npm run dev   # NEXT_PUBLIC_API_URL=http://localhost:5000
```

## به‌روزرسانی

- متغیر جدید → `environment.md`

</div>
