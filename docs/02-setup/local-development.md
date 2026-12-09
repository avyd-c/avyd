# راه‌اندازی محلی (Local Development)

<div dir="rtl">

## بک‌اند

1. `cd backend && cp .env.sample .env`، پر کردن `DATABASE_URL`, `REDIS_HOST`, `REDIS_PORT`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_*`.
2. `npm install`.
3. PostgreSQL و Redis را اجرا کنید.
4. `npx prisma migrate deploy` (اسکیما و پلن‌های اولیه).
5. `npm run start:dev` (watch mode).

## فرانت‌اند

1. `cd frontend`.
2. `NEXT_PUBLIC_API_URL=http://localhost:5000` در `.env.local`.
3. `npm install`.
4. `npm run dev`.

## نکات

- Backend Fastify روی پورت 5000.
- Frontend Next روی پورت 3000.
- CORS: `CORS_ORIGIN=http://localhost:3000`.
- کوکی: روی localhost با `secure: true` کار نمی‌کند — `COOKIE_SECURE=false` بگذارید.

## به‌روزرسانی

- متغیر جدید → `environment.md`

</div>
