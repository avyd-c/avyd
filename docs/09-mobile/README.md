# اپ اندروید (Flutter)

<div dir="rtl">

مستندات اپ اندروید **آوید**: پنل صاحب کسب‌وکار برای مدیریت منو، سفارش و
انبار روی اندروید.

> **وضعیت: فاز ۱ (سفارش‌ها) انجام شده (#169).** تابلوی زندهٔ سفارش‌ها
> (فهرست + خلاصهٔ امروز، جزئیات، دکمه‌های «قدم بعدی مجاز»، اعلان
> درون‌برنامه‌ای، توقف پولر در پس‌زمینه، `NavigationBar` + `FAB` +
> `bottom-sheet`) پیاده است؛ فهرست دقیقِ هست/نیست و فازهای بعدی:
> [`roadmap.md`](./roadmap.md).

---

## نقشهٔ این پوشه

| سند | موضوع | برای چه کسی |
| --- | --- | --- |
| [`why-flutter.md`](./why-flutter.md) | چرا Flutter و نه RN/بومی/Wrapper — ماتریس امتیاز و ریسک‌ها | تصمیم‌گیرنده و تازه‌وارد |
| [`stack.md`](./stack.md) | هر کتابخانه: چرا هست، چرا بقیه نه، نسخه‌ها | توسعه‌دهنده |
| [`architecture.md`](./architecture.md) | لایه‌ها، state، کانال بلادرنگ، مرز با وب | توسعه‌دهنده |
| [`auth-and-api.md`](./auth-and-api.md) | کوکی، تمدید نشست، خطاها، کارهای لازم روی سرور | توسعه‌دهنده + بک‌اند |
| [`notifications.md`](./notifications.md) | چرا فعلاً پولینگ، و push چه چیزی لازم دارد | توسعه‌دهنده + بک‌اند |
| [`setup.md`](./setup.md) | نصب، اجرا، manifest، امضا، عیب‌یابی | هر کسی که می‌خواهد اجرا کند |
| [`roadmap.md`](./roadmap.md) | فازبندی، معیار پذیرش، کارهای بک‌اندی | برنامه‌ریز |

**قواعد نوشتن کد** در این پوشه نیست: [`../../mobile/AGENTS.md`](../../mobile/AGENTS.md)
(هم‌نقش `frontend/AGENTS.md` برای وب).

---

## ۱. تصمیم در یک صفحه

| موضوع | تصمیم |
| --- | --- |
| فناوری | Flutter (Dart)، اندروید در فاز اول |
| نگه‌داری | یک provider واقعی (Riverpod)، `core/` خالص، `features/` ویجت‌دار |
| HTTP | یک `Dio` + ظرف کوکی، الگوی refresh تک‌پرواز کپی‌شده از وب |
| نشست | کوکی `httpOnly` + بررسی با `GET /user/me` در هر باز شدن |
| بلادرنگ | پولینگ `/orders/feed` هر ۳۰ ثانیه — اعداد عیناً مثل وب |
| اعلان | پولینگ = کانال اصلی؛ push یک لایهٔ روی آن (FCM هنوز نیست) |
| پیکربندی | فقط `--dart-define`، بدون `.env` |
| طراحی | Material 3 Expressive نگاشت‌شده به توکن‌های وب (نارنجی `#f97316`/`#ea580c` + آبی `#3b82f6`، شکل متوسط `16`، `NavigationBar`/`FAB`/`bottom-sheet`) — جزئیات در [`architecture.md`](./architecture.md) §۵؛ ظاهر وب در [`../04-frontend/design-system.md`](../04-frontend/design-system.md) |
| متن | `gen_l10n` با قالب `fa` و ترجمهٔ `en`؛ فونت Vazirmatn با وزن‌های `400`/`500`/`600`/`700`/`800`؛ جهت از `locale: fa`، ارقام لاتین در input عددی |
| تست | pure فقط، در `test/` آینهٔ `lib/` |
| CI | ❌ mobile در CI نیست (Flutter روی runner نصب نیست)؛ دروازه دستی [`quality.md`](../06-infrastructure/quality.md) |

---

## ۲. چهار نکته که باید بدانید

### ۲.۱ اپ هیچ‌چیز از قرارداد HTTP سرور را تغییر نمی‌دهد

سرور ۱۴۴ مسیر دارد و پوشش پاسخ یکسانی می‌دهد. اپ همان مصرف‌کنندهٔ دومی است
که کنار وب وجود دارد. اگر روزی لازم شد چیزی تغییر کند، اول
[`../05-api/contract.md`](../05-api/contract.md) به‌روز می‌شود، بعد دو طرف.

### ۲.۲ مهم‌ترین محدودیت: توکن فقط در کوکی است

`POST /auth/refresh` فقط کوکی می‌خواند و پاسخ ورود توکن را در **بدنه**
نمی‌گذارد. پس اپ ناچار است ظرف کوکی داشته باشد. این محدودیت سرور است، نه
سلیقهٔ ما — و در [`auth-and-api.md`](./auth-and-api.md) §۱ با مسیر فایل آمده.

### ۲.۳ push امروز شدنی نیست

`POST /push/subscribe` برای مرورگر است (Web Push با VAPID)، نه برای اندروید.
برای اپ باید مسیر ثبت توکن FCM در بک‌اند ساخته شود. تا آن روز کانال بلادرنگ
اپ **پولینگ** است و کار می‌کند. جزئیات: [`notifications.md`](./notifications.md).

### ۲.۴ ریسک بزرگ‌تر: FCM روی شبکهٔ ایران قابل اتکا نیست

برای همین معماری «پولینگ اصلی، push مکمل» است: اگر سرویس‌های Google قطع
شد، اپ هنوز سفارش‌ها را نشان می‌دهد. تحلیل کامل در
[`why-flutter.md`](./why-flutter.md) §۴.

---

## ۳. خواندن پیشنهادی

**تازه‌وارد (۳۰ دقیقه):**
[`why-flutter.md`](./why-flutter.md) → [`architecture.md`](./architecture.md) →
[`setup.md`](./setup.md) → اجرای اول

**افزودن قابلیت:**
[`../../mobile/AGENTS.md`](../../mobile/AGENTS.md) §۷ →
[`stack.md`](./stack.md) → [`auth-and-api.md`](./auth-and-api.md) →
[`roadmap.md`](./roadmap.md)

**رفع باگ اپ:**
[`setup.md`](./setup.md) §۷ → `mobile/test/` → لاگ dio

**کار روی push:**
[`notifications.md`](./notifications.md) → §۳ (کارهای بک‌اند) →
[`../03-backend/messaging-and-uploads.md`](../03-backend/messaging-and-uploads.md)

---

## ۴. مرز این پوشه با مراجع دیگر

| سؤال | جواب در |
| --- | --- |
| «چرا Flutter؟» | همین پوشه، §۱ |
| «کد اپ را چطور بنویسم؟» | [`../../mobile/AGENTS.md`](../../mobile/AGENTS.md) |
| «سرور چه مسیرهایی دارد؟» | [`../05-api/endpoints.md`](../05-api/endpoints.md) |
| «پوشش پاسخ چه شکلی است؟» | [`../05-api/contract.md`](../05-api/contract.md) |
| «UI وب چه شکلی است؟» | [`../04-frontend/design-system.md`](../04-frontend/design-system.md) |
| «چطور deploy می‌شود؟» | [`../06-infrastructure/deployment.md`](../06-infrastructure/deployment.md) |

**این پوشه جایگزین هیچ‌کدام از آن‌ها نیست.** خلاصه می‌دهد و پیوند می‌دهد.

---

## ۵. به‌روزرسانی این سند

- افزودن/حذف سند در این پوشه → نقشهٔ بالا و درخت
  [`../README.md`](../README.md)
- تغییر تصمیم معماری → §۱ و سند تخصصی مربوطه
- بسته شدن یک فاز → §۰ و [`roadmap.md`](./roadmap.md)

</div>
