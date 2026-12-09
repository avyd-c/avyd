# admin — پنل ادمین جدا (آوید)

SPA داخلی، جدا از فرانت‌اند مشتری. فرانت‌اند Next.js می‌ماند (SEO + منوی عمومی)؛
ادمین نیازی به SSR ندارد پس با استک سبک ساخته شده.

## چرا این استک؟ (تأیید پیشنهاد شما)

| انتخاب | چرا | جایگزین ردشده |
|---|---|---|
| **Vite + React 19** | بیلد ~۱۰ برابر سریع‌تر از Next، ایمیج نهایی فقط استاتیک + nginx (~۵۰MB) به‌جای ران‌تایم Node (~۳۰۰MB). برای پنل داخلی بدون SEO کافی است | Next جدید: SSR/ISR/RSC برای ادمین overhead است |
| **Tailwind v4** (`@tailwindcss/vite`) | همان نسخه فرانت‌اند؛ توکن‌های `frontend/AGENTS.md` بدون تغییر قابل استفاده‌اند | جدا کردن سیستم دیزاین جدید: هزینه نگهداری دوگانه |
| **Zustand + persist** | ~۱KB در برابر ~۲۰KB ریداکس + صفر boilerplate؛ استیت ادمین ساده است (کاربر، سایدبار، فیلتر). `ui-store` رفتار `uiSlice.isSidebarFull` را ۱:۱ نگه می‌دارد | Redux Toolkit: برای ۸ صفحه CRUD توجیه ندارد |
| **react-router-dom v7** | روت‌های `/users`, `/plans`... نگاشت ۱:۱ با `dashboard/admin/*` | App Router: فقط با Next می‌آید |
| **axios تکی (`src/libs/api.ts`)** | همان قرارداد فرانت‌اند: `withCredentials` + `Accept-Language: fa` + رفرش ۴۰۱ + unwrap انولوپ `{success,data,message}` | fetch خام / اینستنس چندگانه ممنوع (مثل قانون §۸ فرانت‌اند) |
| **react-hook-form + zod** | همان الگوی فرم‌های فرانت‌اند | — |
| **lucide-react** | همان آیکون‌ها | — |

تصمیم آگاهانه حذف‌شده: **TanStack Query** فعلاً اضافه نشده تا بیس سبک بماند؛
اگر کش سرور دردسر شد (invalidation بین صفحات)، اضافه‌اش می‌کنیم — Zustand فقط برای client state.

## شروع

```bash
cd admin && npm install && npm run dev     # :3100, /api -> :5000 (proxy)
VITE_API_URL=/api npm run build            # خروجی dist/
```

## ساختار

```
admin/
  src/
    main.tsx + App.tsx + index.css   # entry, routes, tokens
    libs/api.ts                      # تنها HTTP client (envelope unwrap)
    stores/ui-store.ts               # سایدبار (persist)
    stores/users-store.ts            # نمونه client-state کاربران
    pages/UsersPage.tsx              # تنها صفحه سیم‌کشی‌شده (مرجع پورت)
    pages/PlaceholderPage.tsx        # جای ۷ صفحه باقی‌مانده
  Dockerfile + nginx-admin.conf      # build استاتیک + SPA fallback
  docs/TODO.md                       # کارهای باقی‌مانده (مرجع اصلی)
  AGENTS.md                          # قوانین این پوشه
```

## قوانین (خلاصه AGENTS.md)

1. فارسی RTL، `lang="fa" dir="rtl"`، فونت وزیرمتن.
2. توکن‌های رنگ/شعاع/شدو فقط از `frontend/AGENTS.md` — چیز جدید اختراع نکن.
3. `dark:` برای هر رنگ اجباری.
4. بدنه درخواست دقیقاً مطابق DTO بک‌اند (`whitelist + forbidNonWhitelisted`).
5. فقط `POST /create` و `POST /update` و `DELETE /:id` — `PUT/PATCH` نداریم (CORS).
6. گیت: `cd admin && npm run lint && npm run test && npm run build`.
