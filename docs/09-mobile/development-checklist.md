# چک‌لیست شروع توسعهٔ نسخهٔ موبایل

<div dir="rtl">

ترتیب پیشنهادی از محیط تا اولین فیچر کاری. پیش از هر کار،
[`setup.md`](./setup.md) و [`roadmap.md`](./roadmap.md) را بخوانید.
۰ = بیس فعلی انجام شده ([`roadmap.md` §۱](./roadmap.md))؛
این چک‌لیست **بعد از آن** را دنبال می‌کند.

> دلیل قرارگیری این چک‌لیست در `docs/09-mobile/` این است که `mobile/TODO.md`
> نگه نمی‌داریم؛ همان الگوی `admin/docs/TODO.md` برای پنل ادمین، ولی با توجه به
> اینکه مستندات موبایل در `docs/09-mobile/` متمرکز است، برای موبایل اینجا نگاشت
> شده است.

---

## فاز A — محیط و اسکلت (بدون کد کاری)

- [x] A1. نصب Flutter SDK `>= 3.35` (stable) — `flutter doctor` بدون ✗
- [x] A2. نصب JDK 17 و Android SDK (API 24+) + `adb` + یک شبیه‌ساز/گوشی
- [x] A3. تولید و commit پوشهٔ `android/` (فقط در صورت حذف، دوباره تولید شود):
  ```bash
  cd mobile
  flutter create --platforms=android --org ir.avyd --project-name avyd_mobile .
  flutter pub get
  ```
  ⚠️ اگر `lib/main.dart` دست‌خورده شد: `git checkout -- lib/main.dart`.
- [x] A4. تأیید `analysis_options.yaml` همراه است و بدون warning **نگهداری** شود (اعمال هر `// ignore:` باید توضیح داشته باشد).
- [x] A5. تأیید secretها داخل git نمی‌روند (`android/key.properties`, `google-services.json`, `.env`).
- [x] A6. تکمیل چک‌لیست manifest از `setup.md` §۵:
  - [x] A6.1 `INTERNET` permission
  - [x] A6.2 `android:usesCleartextTraffic` فقط برای `http://` توسعه (در release `false`)
  - [x] A6.3 `android:allowBackup="false"`
  - [x] A6.4 خواندن `android:label` و آیکون (برندینگ فعلاً بعداً)

---

## فاز B — اتصال به بک‌اند محلی

- [ ] B1. بک‌اند + PostgreSQL + Redis طبق `docs/02-setup/local-development.md` بالا باشد.
- [ ] B2. `backend/.env`: `COOKIE_SECURE=false` و `COOKIE_SAMESITE=lax` (برای `http://localhost`).
- [ ] B3. انتخاب آدرس `API_BASE_URL`:
  - شبیه‌ساز روی همان کامپیوتر → `http://10.0.2.2:5000`
  - گوشی واقعی → `http://192.168.x.x:5000`
  - پشت Nginx → آدرس عمومی + `/api`
- [ ] B4. اجرای اپ با `--dart-define` (پیشوند `/api` را پشت Nginx نگه دارید):
  ```bash
  cd mobile
  flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000
  ```
- [ ] B5. تست دستی ورود سه‌مرحله‌ای (check-phone → OTP یا password → `GET /user/me`).
- [ ] B6. تأیید کوکی ذخیره می‌شود (۴۰۱ روی `/user/me` نشود).
- [ ] B7. اجرای دروازهٔ بیس (بدون هشدار):
  ```bash
  cd mobile
  flutter analyze
  flutter test
  flutter build apk --release
  ```
  خروجی build: `build/app/outputs/flutter-apk/app-release.apk`.

---

## فاز C — بوت‌استرپ توسعهٔ فیچر (فراتر از بیس)

قبل از کدنویسی `AGENTS.md` §۷ و playbook (`area:both` → `contract` اول):

- [ ] C1. هر تغییر wire? اول `docs/05-api/endpoints.md` را **در کد** و نه حافظه چک کنید.
- [ ] C2. مدل دامنه در `core/<domain>/` با `fromJson` خالص + تست بدون شبکه.
- [ ] C3. repository در `core/<domain>/` روی همان `ApiClient` (فقط این یک Dio).
- [ ] C4. تست pure برای منطق (پولر، نگاشت خطا، تصمیم‌گیری).
- [ ] C5. state در `features/<name>/` (FutureProvider/AsyncNotifier/Notifier).
- [ ] C6. ویجت — UI فقط نمایش، منطق در `core/`.
- [ ] C7. دروازه: `flutter analyze` → `flutter test` → `flutter build apk --release`.
- [ ] C8. به‌روزرسانی مستند (`docs/07-workflow/documentation.md` §۴) و `docs/09-mobile/` در صورت نیاز.
- [ ] C9. `flutter gen-l10n` پس از تغییر `.arb` (فایل‌های `lib/l10n/gen/` دستی ویرایش نشود).

---

## فاز D — ترتیب فازهای محصول (بر اساس `roadmap.md`)

### D1. فاز ۱ — سفارش‌ها (MVP، حداقل ارزش)
- [ ] D1.1 صفحهٔ فهرست سفارش‌ها + کارت‌های خلاصهٔ امروز
- [ ] D1.2 صفحهٔ جزئیات سفارش
- [ ] D1.3 تغییر وضعیت با گذارهای مجاز `ownerAllowedNext()`
- [ ] D1.4 اعلان درون‌برنامه‌ای روی سفارش تازه (`NotificationCenter`)
- [ ] D1.5 چرخهٔ عمر پولر: توقف در پس‌زمینه/آفلاین (`shouldPoll`)
- [ ] D1.6 `ShellPage` → `StatefulShellRoute` + نوار پایین

پذیرش:
- سفارش جدید ≤ ۳۰ ثانیه روی صفحه؛
- offline → pause، برگشت → refresh؛
- ۴۰۱ ⇒ `/login` بدون از دست رفتن فرم.

### D2. فاز ۲ — منو
⚠️ چالش: نوشتن منو **multipart** با پارامترهای آرایه‌ای به شکل `workingDays[0]`
(نه `workingDays[]`) — دقیقاً با کد بک‌اند چک شود.

- [ ] D2.1 فهرست منوها + شمارندهٔ دسته/آیتم
- [ ] D2.2 صفحهٔ یک منو با دسته/آیتم‌ها
- [ ] D2.3 ویرایش آیتم (متن، قیمت، تصویر) — `image_picker`
- [ ] D2.4 ساخت دسته/آیتم
- [ ] D2.5 کش تصویر — `cached_network_image`

### D3. فاز ۳ — انبار و رسپه
- [ ] D3.1 فهرست کالاها + کمبود + انقضا
- [ ] D3.2 ثبت ورود کالا
- [ ] D3.3 مصرف/اصلاح + دفتر تراکنش
- [ ] D3.4 رسپهٔ آیتم و هزینهٔ تمام‌شده
- [ ] D3.5 تاریخ شمسی (تصمیم باز — `stack.md` §۳.۲)

### D4. فاز ۴ — اعلان سیستم‌عاملی (پیش‌شرط بک‌اند)
پیش‌شرط: `POST /devices` + آداپتور FCM (backend.gin ۸ §۸ «🔴»).
- [ ] D4.1 پروژهٔ Firebase + `google-services.json` (خارج از git)
- [ ] D4.2 `FcmPushRegistration` پیاده‌سازی `PushRegistrationPort`
- [ ] D4.3 کانال‌های android + نمایش
- [ ] D4.4 deep link به سفارش (`orderId` در payload)
- [ ] D4.5 روشن/خاموش + لغو ثبت در logout

### D5. فاز ۵ — کیفیت و انتشار
- [ ] D5.1 گیت دستی `mobile` (`flutter analyze && flutter test && flutter build apk`)
- [ ] D5.2 امضای release + کلید بیرون از مخزن
- [ ] D5.3 نسخه‌بندی `versionCode`/`versionName`
- [ ] D5.4 آیکون، اسپلش، دربارهٔ
- [ ] D5.5 صفحهٔ خطا + ارسال گزارش
- [ ] D5.6 Sentry یا معادل

---

## کارهایی که خارج از دامنه اپ اند (ساخته نشوند)
پنل ادمین پلتفرم، مسیر عمومی منو مشتری، ثبت‌نام، پرداخت آنلاین —
`roadmap.md` §۷.

---

## دروازهٔ پایانی (هر تغییر)

```bash
cd mobile
flutter analyze     # بدون warning
flutter test
flutter build apk --release
```

`mobile` هیچ job CI ندارد (Flutter روی runner نصب نیست)؛ تا زمانی که به pipeline وصل نشده،
این دروازه به‌صورت دستی اجرا می‌شود.