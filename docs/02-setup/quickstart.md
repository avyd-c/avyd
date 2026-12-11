# شروع سریع (Quickstart)

<div dir="rtl">

## بک‌اند

```bash
cd backend
cp .env.sample .env   # پر کردن secretها
npm install
npx prisma migrate deploy   # PostgreSQL schema + seed plans
npm run start:dev     # http://localhost:5000
```

نیاز: PostgreSQL + Redis.

## فرانت‌اند

```bash
cd frontend
echo "NEXT_PUBLIC_API_URL=http://localhost:5000" > .env.local
npm install
npm run dev           # http://localhost:3000
```

## Docker (هر دو با هم)

```bash
docker compose --env-file docker-compose.dev.env -f docker-compose.dev.yml up --build
```

## به‌روزرسانی

- فرمان جدید → این سند

</div>
