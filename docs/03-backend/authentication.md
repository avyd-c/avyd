# احراز هویت

<div dir="rtl">

## مسیرها (`/auth`)

| مسیر | متد | توضیح |
| --- | --- | --- |
| `/auth/login` | POST | ورود با رمز یا OTP |
| `/auth/refresh` | POST | تمدید توکن (throttle 20/min، فقط کوکی) |
| `/auth/logout` | POST | خروج (پاک کردن کوکی) |
| `/auth/logout-all` | POST | خروج از همهٔ نشست‌ها |
| `/auth/forgot-password` | POST | بازیابی رمز |
| `/auth/verify-otp` | POST | تأیید OTP |
| `/auth/resend-otp` | POST | ارسال مجدد OTP |

## توکن و کوکی

- هر دو توکن (access + refresh) `httpOnly: true` (`auth/services/auth-cookie.service.ts`).
- `secure` ← `COOKIE_SECURE === 'true'`؛ `sameSite` ← `COOKIE_SAMESITE` (پیش‌فرض `lax`).
- توکن در کوکی، نه هدر. JS سمت کلاینت هرگز به آن‌ها دسترسی ندارد.
- refresh token در Redis نگهداری می‌شود (per-user session store — issue #94).

## OTP

- آداپتورهای SMS/Email (کنسولی در dev، Melipayamak/SMTP در prod).
- OTP در لاگ چاپ نمی‌شود (issue #31/#78 بسته شده).

## بازیابی رمز

- `/auth/forgot-password` با OTP، یا `/auth/set-password` برای تغییر رمز.
- پس از موفقیت، همهٔ نشست‌های کاربر باطل می‌شوند (`revokeAllSessions`): توکن refresh قبلی
  رد می‌شود و access tokenهای صادرشده پیش از تغییر هم تا پنجرهٔ ۱۵ دقیقه‌ای blacklist
  نامعتبرند. کلاینت با رمز جدید دوباره وارد می‌شود؛ ورود تازه بلافاصله معتبر است
  (پنجرهٔ blacklist یک «لحظهٔ قطع» است، نه پرچم رد همه).

## به‌روزرسانی

- مسیر جدید → این جدول + `05-api/endpoints.md`

</div>
