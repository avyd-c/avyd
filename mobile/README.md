# آوید — اپ اندروید (Flutter)

پنل **صاحب کسب‌وکار** برای سامانهٔ آوید: منو، سفارش، بدهی و دستیار، روی اندروید.

> **این مخزن در «فاز سفارش‌ها»ست، نه هنوز محصول.** هستهٔ زیرساختی آماده است
> (شبکه، نشست، تم، ترجمه، کانال بلادرنگ) و صفحه‌های کسب‌وکاری سفارش، منو، بدهی
> و دستیار هم پیاده شده‌اند؛ انبار و push سیستم‌عاملی هنوز نیستند.
> فهرست دقیقِ «هست / نیست» و فازهای بعدی:
> [`docs/09-mobile/roadmap.md`](../docs/09-mobile/roadmap.md).

---

## ۱. راه‌اندازی اولیه

پیش‌نیازها: **Flutter SDK** (کانال stable، نسخهٔ `>= 3.35`) و یک شبیه‌ساز یا
گوشی اندروید. نسخهٔ دقیق ابزارها و چرایی هر کدام:
[`docs/09-mobile/stack.md`](../docs/09-mobile/stack.md).

پوشهٔ `android/` در git هست (برخلاف `.dart_tool/` و `build/`)، پس برای شروع فقط
کافی است:

```bash
cd mobile
flutter pub get
```

فقط اگر پوشهٔ `android/` حذف شده باشد، با این فرمان دوباره بسازید:

```bash
cd mobile
flutter create --platforms=android --org ir.avyd --project-name avyd_mobile .
flutter pub get
```

> `flutter create` روی پروژهٔ موجود، فایل‌های موجود را **نمی‌نویسد** مگر الگویش
> فرق کند. اگر `lib/main.dart` را دست زد: `git checkout -- lib/main.dart`.

### اجرا

```bash
# شبیه‌ساز اندروید: 10.0.2.2 یعنی «کامپیوتر من» (نه خود دستگاه)
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000

# گوشی واقعی روی همان شبکه: IP واقعی کامپیوتر
flutter run --dart-define=API_BASE_URL=http://192.168.1.20:5000

# پشت Nginx (سرور): پیشوند /api را نگه دارید، بک‌اند پیشوند ندارد
flutter run --dart-define=API_BASE_URL=https://avyd.ir/api
```

| متغیر | پیش‌فرض | توضیح |
| --- | --- | --- |
| `API_BASE_URL` | `http://10.0.2.2:5000` | آدرس پایهٔ API، بدون پسوند `/` |
| `API_LANGUAGE` | `fa` | هدر `Accept-Language` |

هیچ `.env`‌ای در اپ نیست و نباید ساخته شود — مقادیر در زمان کامپایل با
`--dart-define` داخل باینری می‌روند، مثل `NEXT_PUBLIC_API_URL` در وب.

### دروازهٔ کیفیت

```bash
cd mobile
flutter analyze          # باید بدون هیچ warning تمام شود
flutter test             # تست‌های pure در test/
flutter build apk --release
```

همان ترتیبی که بک‌اند و فرانت‌اند دارند (`lint → test → build`). **دروازه
اجباری هنوز در CI نیست** — چرا و چه YAML‌ای لازم دارد:
[`docs/06-infrastructure/quality.md`](../docs/06-infrastructure/quality.md) §۸.

---

## ۲. ساختار

```
mobile/
├── lib/
│   ├── main.dart                  ← bootstrap: کلاینت + انبار، بعد runApp
│   ├── app/                       ← لایهٔ اپ: مسیر، تم، ترجمهٔ خطا
│   │   ├── app.dart               MaterialApp.router
│   │   ├── app_shell.dart         پوستهٔ NavigationBar پایین
│   │   ├── router.dart            جدول مسیرها (go_router)
│   │   ├── navigation.dart        مسیرها + تصمیم مسیر (تابع خالص، تست‌شده)
│   │   ├── session_scope.dart     ریست state بین نشست‌ها
│   │   ├── theme_controller.dart  تم ماندگار
│   │   └── l10n_ext.dart          FailureKind/توکن اعتبارسنجی ← متن
│   ├── core/                      ← بدون ویجت، بدون رنگ، قابل تست
│   │   ├── assistant/             مدل/تاریخچه/بدنهٔ درخواست دستیار
│   │   ├── auth/                  مدل کاربر، repository، نشست
│   │   ├── config/                آدرس‌ها و --dart-define
│   │   ├── debts/                 مدل و repository بدهی
│   │   ├── device/                شناسه/اطلاعات دستگاه
│   │   ├── format/                ارقام فارسی، جداکننده، تاریخ
│   │   ├── menu/                  مدل و repository منو (+ multipart)
│   │   ├── network/               تنها کلاینت HTTP dio + کوکی + خطا + پوشش
│   │   ├── notifications/         رویداد اعلان + پورت ثبت push (فعلاً غیرفعال)
│   │   ├── orders/                مدل و repository سفارش‌ها
│   │   ├── realtime/              فید سفارش (منطق خالص) + پولر
│   │   ├── storage/               آنچه persist می‌شود (فقط تنظیمات کاربر)
│   │   ├── theme/                 توکن‌های رنگ/شعاع/فاصله + تم
│   │   └── validation/            الگوهای کپی‌شده از DTOهای بک‌اند
│   ├── features/                  ← هر قابلیت یک پوشه، ویجت‌ها اینجا
│   │   ├── assistant/             دستیار
│   │   ├── auth/                  splash + ورود سه‌مرحله‌ای
│   │   ├── debts/                 دفتر بدهی مشتری
│   │   ├── menu/                  فهرست/جزئیات/ویرایش و ساخت آیتم
│   │   └── orders/                فید، جزئیات و ثبت سفارش
│   └── l10n/                      ‎*.arb و خروجی تولیدی gen_l10n
├── test/                          تست‌های pure، آینهٔ ساختار lib/
├── assets/fonts/                  Vazirmatn (۵ وزن)
├── analysis_options.yaml          lint سخت‌گیرانه
├── l10n.yaml                      پیکربندی gen_l10n
└── pubspec.yaml                   وابستگی‌ها — هر کدام یک دلیل، در فایل کامنت شده
```

**قاعدهٔ لایه‌بندی:** `core/` هرگز `features/` را import نمی‌کند و هرگز ویجت
نمی‌سازد. اگر منطقی در `core/` جا نمی‌شود چون به `BuildContext` نیاز دارد،
یعنی منطقِ اشتباهی نوشته‌ایم، نه اینکه لایه‌بندی را بشکنیم.

---

## ۳. چه چیزی هست و چه چیزی نیست

| هست | نیست (عمداً) |
| --- | --- |
| کلاینت HTTP با کوکی و تمدید نشست | صفحه‌های انبار |
| پوشش پاسخ و طبقه‌بندی خطا | push سیستم‌عاملی (FCM) |
| ورود سه‌مرحله‌ای متصل به API واقعی | ثبت‌نام (بک‌اند هم ندارد) |
| پولر فید سفارش با عقب‌نشینی | تبدیل تاریخ شمسی |
| تم روشن/تیره با توکن‌های وب | انتخاب/آپلود تصویر |
| ترجمهٔ `fa`/`en` با `gen_l10n` | تست ویجت / golden |
| نوار پایین (`NavigationBar`) و مسیریابی تب‌ها | |
| صفحه‌های سفارش، منو، بدهی و دستیار | |
| multipart برای ساخت/ویرایش منو | |
| تست‌های pure برای هر منطق | |

---

## ۴. ادامه بدهید

- چرا Flutter → [`docs/09-mobile/why-flutter.md`](../docs/09-mobile/why-flutter.md)
- کتابخانه‌ها و گزینه‌های رد‌شده → [`docs/09-mobile/stack.md`](../docs/09-mobile/stack.md)
- معماری و لایه‌ها → [`docs/09-mobile/architecture.md`](../docs/09-mobile/architecture.md)
- نشست و کوکی → [`docs/09-mobile/auth-and-api.md`](../docs/09-mobile/auth-and-api.md)
- اعلان → [`docs/09-mobile/notifications.md`](../docs/09-mobile/notifications.md)
- قواعد توسعه → [`AGENTS.md`](./AGENTS.md)
