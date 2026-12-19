# نشست، کوکی و API

<div dir="rtl">

این سند هر چیزی است که یک کلاینت بومی باید دربارهٔ احراز هویت آوید بداند،
و مهم‌تر: **کدام بخشش انتخاب طراحی است و کدام بخشش نتیجهٔ محدودیت سرور.**
تفکیک این دو، دلیل اصلی این است که «چرا این‌قدر پیچیده؟» جواب دارد.

قرارداد کامل سرور: [`../05-api/contract.md`](../05-api/contract.md).

---

## ۱. خلاصهٔ مسئله

| واقعیت سرور | مسیر | اثر روی اپ |
| --- | --- | --- |
| توکن‌ها **فقط** در کوکی `httpOnly` می‌آیند، نه در بدنه | `auth.controller.ts:46-49` و `:75-79` | اپ باید کوکی را مدیریت کند؛ Bearer کافی نیست |
| `POST /auth/refresh` فقط `req.cookies['refreshToken']` را می‌خواند | `auth.controller.ts:89-94` | refresh بدون کوکی **غیرممکن** است |
| عمر access ۱۵ دقیقه (پیش‌فرض؛ با `JWT_ACCESS_EXPIRES_IN` قابل تنظیم)، refresh ۷ روز | `token.service.ts:41-55` | نشست باید تمدید شود وگرنه کاربر وسط کار بیرون می‌افتد |
| سقف refresh: **۲۰ درخواست در دقیقه** | `auth.controller.ts:134-136` | چند ۴۰۱ هم‌زمان نباید چند refresh بزند و ۴۲۹ بگیرد ⇒ یک refresh مشترک |
| **نشست per-device**: هر دستگاه کلید `refresh:<userId>:<sessionId>` خودش را دارد؛ `GET /auth/sessions` فهرست می‌دهد و لغو یکی بقیه را باطل نمی‌کند (#224) | `token.service.ts:54` | ورود از گوشی دوم، گوشی اول را باطل نمی‌کند |
| CSRF و `helmet` وجود ندارند | — | کلاینت بومی هیچ محدودیتی از سمت مرورگر ندارد |
| CORS بی‌اثر است | — | اپ روی `http://` می‌تواند حرف بزند (در production فقط با TLS اختیاری فعال: `NGINX_CONF_FILE=nginx-tls.conf`) |

**نتیجهٔ طراحی:** ظرف کوکی + الگوی refresh تک‌پرواز. این تنها راه بدون تغییر
در بک‌اند است.

---

## ۲. جریان ورود

همان سه‌قدمی که وب دارد (`frontend/src/app/login/page.tsx`) و همان دلیل را:
**تصمیم قدم بعدی را سرور می‌گیرد، نه کلاینت.**

```
  ۱) POST /user/check-phone  { phonenumber }
        → { exists, hasPassword }
  ┌────────────────────────────┴────────────────────────────┐
  │ !exists || !hasPassword                                 │ exists && hasPassword
  ▼                                                         ▼
  ۲) POST /auth/send-otp  { phonenumber }                   ۳) POST /auth/login-with-password
     (سقف ۶ در ۳ دقیقه)                                       { phonenumber, password }
  ۴) POST /auth/login-with-otp { phonenumber, code }        (سقف ۵ در دقیقه)
     (سقف ۶ در ۳ دقیقه)
        └──────────────┬─────────────────────────────────────┘
                       ▼
        Set-Cookie: accessToken · refreshToken   (httpOnly)
                       ▼
        ظرف کوکی اپ ذخیره می‌کند → GET /user/me برای پروفایل
```

| مورد | مقدار |
| --- | --- |
| کد OTP | ۶ رقم، اعتبار ۳ دقیقه، یک‌بارمصرف، فقط SMS |
| کانال OTP | SMS — در توسعه `ConsoleSmsAdapter` فقط طول کد را لاگ می‌کند |
| پاسخ ورود | `{ user: {...} }`؛ توکن در **بدنه نیست** |
| شکل `user` | `_id`, `name`, `phonenumber`, `businessName`, `businessType`, `role`, `logo`, … |

پیاده‌سازی: `core/auth/auth_repository.dart` و جریان UI در
`features/auth/login_screen.dart`.

---

## ۳. تمدید نشست (قلب `api_client.dart`)

```
درخواست A ─┐
درخواست B ─┼── 401 ──→ _refreshing ??= refresh() ──→ POST /auth/refresh (یک‌بار)
درخواست C ─┘                     │
                                 ▼
                   A و B و C هر کدام یک‌بار تکرار می‌شوند ──→ 200
```

| قاعده | پیاده‌سازی | دلیل |
| --- | --- | --- |
| یک refresh مشترک | `Future<void>? _refreshing` | سقف ۲۰/دقیقه |
| ۴۰۱ مسیرهای auth هرگز refresh/retry نمی‌شود | `Endpoints.authEndpoints.contains(request.path)` در `shouldRetryAfter401` | ۴۰۱ آن‌ها خودِ پاسخ است (رمز/کد اشتباه)، نه نشست کهنه؛ هم از حلقه جلوگیری می‌کند و هم سهمیهٔ refresh را نمی‌سوزاند |
| هر درخواست فقط یک تکرار | `RequestOptions.extra['avyd.retried']` | جلوگیری از حلقه |
| refresh ۴۰۱/۴۰۳ خورد ⇒ نشست بسته می‌شود | `ApiClient.clearCookies()` + `onSessionExpired` | کوکی معیوب پاک می‌شود، `SessionController` به `signedOut` می‌رود و router به `/login` |
| تکرارِ بعد از refresh موفق هم ۴۰۱ خورد ⇒ نشست بسته می‌شود | `AuthInterceptor._endSessionOnce` | توکن تازه هم پذیرفته نشد؛ تمدید دوباره فقط حلقه می‌سازد (#387) |
| refresh ۴۲۹/تایم‌اوت/۵xx ⇒ گذرا، بدون logout | `AuthInterceptor._recoverAfterRefresh` | خطای refresh همان‌طور به UI می‌رسد و نشست دست‌نخورده می‌ماند |
| درخواست ۴۰۱ هرگز معلق نمی‌ماند | `_recoverAfterRefresh` همیشه `handler.resolve`/`next` را صدا می‌زند | صفحه اسپینر نمی‌ماند و `FeedPoller` زنجیرهٔ ۳۰ ثانیه‌ای را حفظ می‌کند |
| ترتیب اینترسپتورها | `CookieManager` **قبل** از `AuthInterceptor` | وگرنه خودِ درخواست refresh کوکی نمی‌برد |

`Endpoints.authEndpoints` = `check-phone`، `send-otp`، `login-with-password`،
`login-with-otp` و `refresh`. ۴۰۱ از هرکدام بدون refresh و بدون تکرار به UI
می‌رسد؛ فقط ۴۰۱ یک درخواست عادی (و غیرتکراری) refresh مشترک و یک تکرار
می‌گیرد. `logout` عمداً بیرون است (همان رفتار وب).

الگوی single-flight کپیِ عیناً `libs/axios.ts` است (`refreshPromise` + `_retry`)
— نه کدش.

---

## ۴. نگه‌داری توکن

| قالب | وضعیت | دلیل |
| --- | --- | --- |
| `DefaultCookieJar` (فقط حافظه) | ❌ | با کشته شدن پروسه توسط سیستم، کاربر بیرون می‌افتد |
| **`PersistCookieJar` + `SecureCookieStorage`** ✅ | استفاده شده | کوکی‌ها در `flutter_secure_storage` (Keystore/Keychain) بین اجراها می‌مانند؛ مهاجرت یک‌باره از `FileStorage` قدیمی و حذف فایل متن ساده (#224) |
| `FileStorage` قدیمی | ✅ مهاجرت شد | فقط برای خواندن دادهٔ قدیمی هنگام ارتقا، سپس پاک می‌شود |

| نکته | چرا مهم است |
| --- | --- |
| `ignoreExpires: true` | کوکی منقضی‌شده را نگه می‌دارد تا خودمان پاکش کنیم؛ رفتار تمیزتر از پاک شدن بی‌صداست |
| روی `http://` کوکی `Secure` ذخیره نمی‌شود | در توسعه `COOKIE_SECURE` باید `false` باشد — همان هشدار `AGENTS.md` برای وب |
| **نشست per-device** ✅ | هر دستگاه نشست مستقل دارد (#224)؛ لغو یکی بقیه را باطل نمی‌کند و `GET /auth/sessions` فهرست را می‌دهد. UI فهرست دستگاه‌ها در اپ هنوز نیامده |

---

## ۵. خطاها

| HTTP | `FailureKind` | UI چه می‌کند |
| --- | --- | --- |
| ۴۰۱ | `unauthorized` | نشست بسته می‌شود → `/login` |
| ۴۲۹ | `throttled` | پیام «کمی بعد» + شمارش معکوس (در OTP) |
| ۴۰۰ | `invalidRequest` | پیام سرور + خطای per-field زیر input |
| ۵xx | `server` | پیام «بعداً تلاش کن» |
| تایم‌اوت | `timeout` | پیام + امکان تلاش دوباره |
| قطع اینترنت | `offline` | **نشست را نمی‌بندد** — splash پیام خطا نشان می‌دهد |
| لغو | `cancelled` | بی‌صدا؛ معمولاً صفحه ترک شده |
| بدنهٔ نامنتظر / decode شکست‌خورده | `unknown` | بنر خطا؛ `busy`/`loading` رها می‌شود |

**نکتهٔ refresh:** اگر `POST /auth/refresh` با ۴۲۹/تایم‌اوت/۵xx شکست بخورد،
نشست بسته نمی‌شود و همان خطا به UI می‌رسد؛ فقط ۴۰۱/۴۰۳ واقعیِ refresh یعنی
«نشست منقضی» و کوکی‌ها را پاک می‌کند. اگر refresh موفق شود ولی درخواستِ
تکرارشده هم ۴۰۱ بگیرد، همان بستن نشست یک‌بار اجرا می‌شود (۴۰۱های هم‌زمان یک
موج‌اند و فقط یک اعلام می‌دهند). در هر حالت، درخواستِ ۴۰۱ منتظر
سرانجام می‌گیرد و معلق نمی‌ماند.

**اولویت متن:** اول `failure.serverMessage` (خودش از `backend/src/i18n/fa`
آمده)، بعد متن داخلی برای خطاهایی که سرور ندارد
(`app/l10n_ext.dart`).

---

## ۶. چیزهایی که سرور باید عوض کند (تصمیم انسان)

این‌ها **پیشنهاد** هستند، نه کار انجام‌شده. هرکدام issue می‌خواهد.

| # | پیشنهاد | چه چیزی را آزاد می‌کند | هزینه |
| --- | --- | --- | --- |
| ۱ | `POST /devices` — ثبت توکن FCM | push واقعی برای اپ | ماژول push جدید + ایندکس device |
| ۲ | توکن‌ها در بدنهٔ پاسخ ورود | حذف ظرف کوکی از اپ؛ Bearer ساده‌تر و امن‌تر برای کلاینت بومی | تغییر مشترک با وب |
| ۳ | refresh از بدنه یا هدر هم پذیرفته شود (`refreshTokenDto` از قبل وجود دارد ولی استفاده نشده) | refresh بدون مدیریت کوکی | کم — DTO نوشته شده |
| ۴ | ✅ انجام شد (#224) — نشست per-device با `session:<sessionId>` + ایندکس `sessions:set:<userId>` | ورود چند دستگاه بدون کشتن بقیه | — |
| ۵ | push شامل `orderId` (الان فقط شمارهٔ سفارش و متن است) | باز کردن مستقیم سفارش از اعلان | تغییر payload |

تا وقتی ۱ و ۳ انجام نشده، اپ **عمداً** با محدودیت‌های فعلی زندگی می‌کند.

---

## ۷. endpointهایی که اپ مصرف می‌کند

| متد | مسیر | نقش | سقف |
| --- | --- | --- | --- |
| POST | `/user/check-phone` | تصمیم قدم بعدی ورود | ۳/دقیقه |
| POST | `/auth/send-otp` | ارسال کد | ۶/۳دقیقه |
| POST | `/auth/login-with-otp` | ورود با کد | ۶/۳دقیقه |
| POST | `/auth/login-with-password` | ورود با رمز | ۵/دقیقه |
| POST | `/auth/refresh` | تمدید (داخلی) | **۲۰/دقیقه** |
| POST | `/auth/logout` | خروج | — |
| GET | `/user/me` | پروفایل و بررسی نشست | — |
| GET | `/orders/feed` | کانال بلادرنگ | ۶۰/دقیقه |

فهرست کامل: [`../05-api/endpoints.md`](../05-api/endpoints.md).

---

## ۸. به‌روزرسانی این سند

- تغییر نحوهٔ ارسال/دریافت توکن در بک‌اند → §۱، §۴ و `mobile/lib/core/network/api_client.dart`
- افزودن/تغییر سقف throttle → §۲ و §۷ و [`../05-api/errors.md`](../05-api/errors.md)
- اضافه شدن مسیر device/push → §۶ و [`notifications.md`](./notifications.md)
- تغییر شکل پوشش پاسخ → §۵ و [`../05-api/contract.md`](../05-api/contract.md)

</div>
