# راه‌اندازی اپ

<div dir="rtl">

از صفر تا اجرای اول روی دستگاه. فرض: بک‌اند و فرانت‌اند طبق
[`../02-setup/local-development.md`](../02-setup/local-development.md) بالا
هستند.

---

## ۱. پیش‌نیازها

| ابزار | نسخه | چرا لازم است | نصب |
| --- | --- | --- | --- |
| Flutter SDK | `>= 3.35` (کانال stable) | ابزار `flutter`، رانر Dart و موتور Gradle | [docs.flutter.dev/get-started/install](https://docs.flutter.dev/get-started/install) |
| JDK | 17 (پیش‌فرض Android Gradle Plugin 8.x) | `flutter build apk` | همراه Android Studio |
| Android SDK + یک شبیه‌ساز یا گوشی | API 24+ | اجرا | Android Studio → SDK Manager |
| `adb` | همراه Android SDK | نصب روی گوشی واقعی | `platform-tools` |

بررسی:

```bash
flutter doctor        # هر چیزی که ✗ است، همان‌جا دردسر بعدی است
flutter --version
```

---

## ۲. پوشهٔ `android/` (commit شده)

پوشهٔ `android/` در git هست — در فاز A تولید و commit شد تا manifestهای
سخت‌شده و شناسهٔ بسته نسخه‌بندی شوند (دلیل در
[`stack.md`](./stack.md) §۵). پس برای شروع فقط کافی است:

```bash
cd mobile
flutter pub get
```

فقط اگر پوشهٔ `android/` حذف شده باشد، با همین فرمان دوباره بسازید:

```bash
cd mobile
flutter create --platforms=android --org ir.avyd --project-name avyd_mobile .
flutter pub get
```

| آرگومان | چرا |
| --- | --- |
| `--platforms=android` | iOS/web/desktop نسازیم — تصمیم نیست |
| `--org ir.avyd` | شناسهٔ بسته می‌شود `ir.avyd.avyd_mobile` |
| `--project-name avyd_mobile` | باید با `name:` در `pubspec.yaml` یکی باشد وگرنه build شکست می‌خورد |

> اگر بعد از تولیدِ دوباره `lib/main.dart` دست خورد: `git checkout -- lib/main.dart`.
> محتوای commitشدهٔ `android/` (manifestها، شناسهٔ بسته) را دستی نگه دارید؛
> فایل‌های محلی و secret (`android/local.properties`، `android/key.properties`،
> `*.jks`/`*.keystore`) همچنان در `.gitignore` هستند و **هرگز commit نمی‌شوند**.

---

## ۳. پیکربندی آدرس API

**هیچ `.env`ای وجود ندارد و نباید ساخته شود.** مقادیر با `--dart-define`
در زمان کامپایل داخل باینری می‌روند — همان رفتار `NEXT_PUBLIC_API_URL` در وب.

```bash
# شبیه‌ساز اندروید روی همان کامپیوتر
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000

# گوشی واقعی روی همان شبکهٔ Wi-Fi
flutter run --dart-define=API_BASE_URL=http://192.168.1.20:5000

# سرور، پشت Nginx — پیشوند /api را نگه دارید
flutter run --dart-define=API_BASE_URL=https://avyd.ir/api
```

| متغیر | پیش‌فرض | کجا مصرف می‌شود |
| --- | --- | --- |
| `API_BASE_URL` | `http://10.0.2.2:5000` | `core/config/app_config.dart` |
| `API_LANGUAGE` | `fa` | هدر `Accept-Language` |

| اشتباه رایج | نتیجه |
| --- | --- |
| `localhost` | یعنی خودِ شبیه‌ساز، نه کامپیوتر شما |
| فراموش کردن `/api` پشت Nginx | ۴۰۴ — Nginx مسیر `/orders/feed` را به بک‌اند می‌فرستد که پیشوند نمی‌شناسد |
| انتهای `http://host:5000/` | بی‌خطر است؛ `joinApiUrl` یک اسلش اضافه را حذف می‌کند |
| `https` روی سروری که TLS فعال ندارد | ارتباط قطع می‌شود (قالب TLS اختیاری است؛ پیش‌فرض HTTP است) |

### بک‌اند محلی از شبیه‌ساز

| اگر بک‌اند… | یعنی |
| --- | --- |
| روی کامپیوتر شما (`localhost:5000`) | `http://10.0.2.2:5000` |
| داخل Docker | `http://10.0.2.2:8080` (پورت Nginx) یا پورتی که publish کرده‌اید |
| روی سرور دیگر | آدرس عمومی آن + `/api` اگر پشت Nginx است |

`CORS` برای اپ بی‌معناست (کلاینت بومی مرورگر نیست)، ولی
`COOKIE_SECURE=true` روی `http` باعث می‌شود کوکی ذخیره نشود و اپ بی‌صدا
وارد نشود.

---

## ۴. اجرا و دروازه

```bash
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000

flutter analyze          # ۱ — باید بدون warning باشد
flutter test             # ۲ — تست‌های pure
flutter build apk --release   # ۳
```

خروجی `build/app/outputs/flutter-apk/app-release.apk` است. برای Play Store،
`flutter build appbundle` لازم است (`.aab`).

> **دروازه اجباری هنوز گیت خودکار ندارد.** mobile در CI نیست؛ این سه فرمان را
> دستی اجرا کنید. جزئیات: [`../06-infrastructure/quality.md`](../06-infrastructure/quality.md).

---

## ۵. چک‌لیست بعد از `flutter create`

| # | کار | چرا |
| --- | --- | --- |
| ۱ | `minSdk` را دست نزنید | پکیج‌های امنیتی و Firebase کف بالاتری می‌خواهند؛ پیش‌فرض Flutter پایین‌تر است و بعداً دردسر می‌شود |
| ۲ | `INTERNET` permission | بدون آن هیچ درخواستی نمی‌رود |
| ۳ | `android:usesCleartextTraffic` فقط برای `http://` توسعه | در production باید `false` باشد |
| ۴ | `android:allowBackup="false"` | پشتیبان‌گیری دستگاه کوکی‌های نشست را جابه‌جا می‌کند |
| ۵ | برچسب و آیکون اپ | `flutter_launcher_icons` در فاز برندینگ |
| ۶ | نام نمایشی فارسی | `android:label` |
| ۷ | کلید امضا در `android/key.properties` | **هرگز commit نشود** — در `.gitignore` است |

---

## ۶. گوشی واقعی

```bash
adb devices                      # باید دستگاه را ببیند
flutter devices
flutter run --dart-define=API_BASE_URL=http://192.168.1.20:5000
```

| مشکل | راه‌حل |
| --- | --- |
| دستگاه در `adb devices` نیست | USB debugging روشن، کابل داده، تأیید fingerprint |
| اپ نصب می‌شود ولی همه‌چیز `offline` | آدرس API با IP همان شبکه باشد، نه `localhost` |
| کوکی ذخیره نمی‌شود | `COOKIE_SECURE=true` روی `http://` |
| نسخهٔ قدیمی بالا می‌آید | `flutter clean && flutter pub get` |

---

## ۷. عیب‌یابی

| علامت | علت محتمل | بررسی |
| --- | --- | --- |
| `Unsupported operation: Platform._version` | نسخهٔ Flutter قدیمی | `flutter --version` |
| `Gradle build failed` با `minSdk` | پکیجی که کف بالاتری می‌خواهد | پیام خطا، `mobile/pubspec.yaml` |
| ۴۰۱ روی `/user/me` درست بعد از ورود | کوکی ذخیره نشده | لاگ dio و `COOKIE_SECURE` |
| ۴۲۹ روی `/auth/refresh` | بیش از یک refresh در دقیقه | `AuthInterceptor._refreshOnce` را بررسی کنید |
| «همین حالا» روی همهٔ سفارش‌ها | `since` به‌جای `serverTime` قبلی ارسال می‌شود | `nextWatermark` و `hasMore` |
| متن انگلیسی از سرور می‌آید | هدر `Accept-Language` گم شده | `AppConfig.apiLanguage` |

---

## ۸. به‌روزرسانی این سند

- تغییر نسخهٔ حداقل Flutter/SDK → §۱ و `pubspec.yaml`
- افزودن متغیر `--dart-define` → §۳ و `app_config.dart`
- افزودن مرحلهٔ CI → §۴ و [`../06-infrastructure/quality.md`](../06-infrastructure/quality.md)
- تغییر چک‌لیست manifest → §۵

</div>
