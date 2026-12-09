# AGENTS.md — پکیج موبایل (`mobile/`)

قواعد کار در پکیج Flutter. هم‌سطح [`frontend/AGENTS.md`](../frontend/AGENTS.md)
برای وب. اگر تناقضی بود، **قواعد مخزن** (`../AGENTS.md`) مقدم است و این فایل
فقط جزئیات دارت را اضافه می‌کند.

> قاعدهٔ طلایی این پوشه مثل بقیهٔ مخزن است: **کد درست است، مستندات باید اصلاح
> شود.** ادعای بی‌مسیر ننویسید.

---

## ۱. چه چیزی را نباید انجام داد

| ممنوع | چرا |
| --- | --- |
| ساختن `Dio` جدید | `core/network/api_client.dart` تنها کلاینت HTTP است — دقیقاً مثل قاعدهٔ `libs/axios.ts` در وب |
| خواندن یا نوشتن توکن در کد | توکن‌ها در ظرف کوکی می‌مانند؛ اپ فقط `Set-Cookie` را می‌بیند. الگوی وب را کپی کنید، نه یک لایهٔ جدید بسازید |
| `print()` و `debugPrint()` برای داده | `avoid_print` فعال است؛ برای لاگ از `dart:developer` استفاده کنید |
| فایل `.env` | فقط `--dart-define`. دلیل: [`docs/09-mobile/setup.md`](../docs/09-mobile/setup.md) §۳ |
| افزودن پکیج بدون سطر دلیل در `pubspec.yaml` | همان قاعدهٔ فرانت‌اند («بستهٔ جدید بدون پرسش اضافه نکنید») |
| `dart:io` در `core/` مگر `api_client.dart` | تست‌های pure باید روی هر ماشینی بدون شبکه اجرا شوند |
| ویجت در `core/` | `core/` منطق دارد؛ `features/` ویجت دارد |
| کد تولیدی دستی‌ویرایشی | `lib/l10n/gen/` تولید `flutter gen-l10n` است؛ دستی ویرایشش نکنید |
| `google-services.json` در git | secret است؛ در `.gitignore` هست |

---

## ۲. ساختار لایه‌ها

```
features/  →  core/  →  (dart:async, http)
    ↓          ↑
  ویجت      منطق خالص
```

- `features/*` می‌تواند `core/*` را import کند. برعکس **هرگز**.
- یک قابلیت = یک پوشه = یک feature. فایل‌ها داخلش: `*_screen.dart`,
  `*_state.dart`، و `widget`s. اگر پوشه از ۸ فایل بزرگ‌تر شد، وقتی‌اش است.
- نام‌گذاری: فایل‌ها `snake_case`، کلاس‌ها `PascalCase`، ثابت‌ها `camelCase`
  برای Dart و `SCREAMING_SNAKE` فقط برای ثابت‌های سراسری `const`.

---

## ۳. state

| نوع | کجا | مثال |
| --- | --- | --- |
| وضعیت سرور | `FutureProvider` یا `AsyncNotifier` | سفارش‌ها، منو، انبار |
| وضعیت نشست | `Notifier` | `SessionController` |
| وضعیت فرم | `StatefulWidget` محلی | `_LoginScreenState` |

**state سرور هرگز روی دیسک نپریزد.** در فاز بیس، تنها **تم کاربر** ماندگار است
(زبان در قرارداد `fa` ثابت است و UI تعویض زبان فعلاً وجود ندارد — به فاز سفارش‌ها موکول شده). این قاعدهٔ وب است (`whitelist: ["ui","auth"]`) با یک تفاوت:
در اپ حتی پرچم «وارد شده» هم ذخیره نمی‌شود — نشست از کوکی‌ها می‌آید و هر بار
با `/user/me` راستی‌آزمایی می‌شود.

---

## ۴. تست

- **همهٔ منطق، pure است و تست دارد.** منطق را در `core/` بنویسید، نه داخل
  `build()`. تابعی که فقط با ورودی/خروجی معنا دارد، تست می‌نویسد.
- تست‌ها در `test/` هستند و **آینهٔ ساختار `lib/`**: تستِ
  `lib/core/realtime/orders_feed.dart` می‌شود `test/core/realtime/orders_feed_test.dart`.
  (این تنها جایی است که قرارداد مخزن فرق می‌کند: وب و بک‌اند تست را کنار کد
  می‌گذارند، ابزار Dart فقط `test/` را می‌بیند.)
- نام تست‌ها **رفتار** را توصیف کند، نه پیاده‌سازی را: «وقتی `hasMore`
  است نشانه جلو نمی‌رود»، نه «تابع `nextWatermark` درست است».
- تست ویجت/golden فعلاً ممنوع است — دروازهٔ پروژه `analyze + test + build`
  است و تست DOM در وب هم به همین دلیل وجود ندارد. اگر لازم شد، **اول
  تصمیم بگیر و همین بخش را به‌روز کن** (و در صورت لزوم
  [`docs/09-mobile/README.md`](../docs/09-mobile/README.md) را هم).

---

## ۵. دروازه

```bash
cd mobile
flutter analyze      # بدون warning — CI شما `--fix` اجرا نمی‌کند
flutter test
flutter build apk --release
```

`analysis_options.yaml` عمداً سخت‌گیر است (`strict-casts`,
`strict-inference`, `strict-raw-types` + یازده قاعدهٔ صریح). هر
`// ignore:` که اضافه کنید باید در review توضیح داشته باشد.

---

## ۶. متن و RTL و سامانهٔ طراحی (DS v4)

- سامانهٔ مصوب موبایل **Material 3 Expressive** است — نگاشت به توکن‌های وب،
  نه سیستم جدا. رنگ پویا از Espresso برند (`#6f4a32`/`#5c3d29`، متن روی آن سفید)
  و اسپرسوی تیره تعاملی (`#2b1b13`/`#1f140e`) با کرم سافت (`#f0e1ce`) و
  سنگ گرم (`#7a6350`) در `core/theme/app_theme.dart` (`AppColors.brand`/
  `brandStrong`/`dashboard`/`sage`/`cream`) می‌آید؛ جزئیات وب را در
  [`docs/04-frontend/design-system.md`](../docs/04-frontend/design-system.md)
  بخوانید و اینجا تکرار نکنید.
- شکل متوسط `16` معادل `rounded-2xl` وب است (`AppRadius.lg` در همان فایل؛
  کارت با `lg`، دکمه با `md`). جزئیات شعاع/فاصله همان فایل است، نه این سند.
- ناوبری فازها: `features/shell/shell_page.dart` موقت و بدون قابلیت کسب‌وکار
  است و در فاز ۱ با `NavigationBar` پایین جایگزین می‌شود
  ([`roadmap.md`](../docs/09-mobile/roadmap.md) ۱.۶). سفارش تازه با `FAB` و
  ابزارها با `bottom-sheet` (مثل شیت ابزارهای دستیار وب) سطح‌بندی می‌شوند.
- فونت `Vazirmatn` با همان پنج وزن وب (`400`/`500`/`600`/`700`/`800` —
  [`stack.md`](../docs/09-mobile/stack.md) §۴) و `fontFamily: 'Vazirmatn'` در
  همان تم. نگاشت نقش‌ها آینهٔ وب است (پرتکرارترین وزن‌ها: `600` دکمه/کارت،
  `700` تیتر).
- هیچ رشتهٔ فارسیِ نمایشی در `core/` نیست. `core/` **توکن** برمی‌گرداند
  (`'required'`, `'invalid'`) و `app/l10n_ext.dart` آن را با
  `AppLocalizations` ترجمه می‌کند. استثنا: قالب‌های عددی/تاریخ
  (`core/format/`) که آینهٔ `libs/price.ts` وب‌اند.
- متن‌های ثابت UI در `lib/l10n/*.arb`، نه در ویجت. کلید `action…` برای دکمه،
  `error…` برای پیام خطا.
- ارقام **لاتین** در inputهای عددی (شماره، کد، رمز) با
  `TextDirection.ltr`؛ ارقام **فارسی** در نمایش. همان عدم‌تقارنِ عمدی وب.
- `dir="rtl"` را دستی ست نکنید — از `locale: Locale('fa')` در `app/app.dart`
  می‌آید. زبان ثابت `fa` است و UI تعویض زبان فعلاً وجود ندارد (§۳).
- تم پیش‌فرض `ThemeMode.system` است (`app/theme_controller.dart`) و هر دو تم
  در `app/app.dart` (`theme`/`darkTheme`) وصل‌اند — مثل `defaultTheme="system"`
  وب.
- هدف لمسی `>=48dp` است (`FilledButton` با `minimumSize: 48` در همان تم).
  انیمیشن‌ها کوتاه و کم‌جابه‌جایی باشند و حرکت‌کاهش‌یافته (`reduced-motion`)
  رعایت شود — آینهٔ قاعدهٔ وب در `frontend/AGENTS.md` §۶.
- تصویر تا فاز منو deferred است (`cached_network_image`/`image_picker` در
  [`stack.md`](../docs/09-mobile/stack.md) §۳.۳). هنگام ارسال multipart،
  آرایه‌ها `workingDays[0]` باشند نه `workingDays[]` — وگرنه سرور ۴۰۰ می‌دهد.

---

## ۷. افزودن قابلیت جدید — ترتیب کار

1. **endpoint را در کد بک‌اند چک کنید**، نه در حافظه. جدول کامل:
   [`docs/05-api/endpoints.md`](../docs/05-api/endpoints.md) — و اگر مسیر
   تازه‌ای اضافه شد، همان‌جا را هم به‌روز کنید.
2. اگر پوشش/بدنه عوض می‌شود، **اول `contract`**: قاعدهٔ `area:both` در
   [`../.opencode/docs/PLAYBOOK.md`](../.opencode/docs/PLAYBOOK.md).
3. مدل دامنه در `core/<domain>/` با `fromJson` خالص — قابل تست بدون شبکه.
4. repository در `core/<domain>/` روی همان `ApiClient`.
5. تست pure برای مدل و هر تصمیم (پولر، عقب‌نشینی، نگاشت خطا).
6. state در `features/<name>/`.
7. ویجت با توکن‌های `core/theme/app_theme.dart` (سامانهٔ §۶: M3 Expressive،
  شکل `16`، لمس `>=48dp`، `NavigationBar`/`FAB`/`bottom-sheet` در فازها) —
  بدون توکن/شعاع/رنگ دستی.
8. دروازه: `analyze` → `test` → `build`.
9. مستندات: جدول §۴ در
   [`docs/07-workflow/documentation.md`](../docs/07-workflow/documentation.md)
   را نگاه کنید و سند(های) متأثر را به‌روز کنید.

---

## ۸. مرجع

| موضوع | سند |
| --- | --- |
| چرا Flutter و نه گزینه‌های دیگر | [`docs/09-mobile/why-flutter.md`](../docs/09-mobile/why-flutter.md) |
| هر کتابخانه و گزینه‌های رد‌شده | [`docs/09-mobile/stack.md`](../docs/09-mobile/stack.md) |
| معماری، لایه‌ها، جریان داده | [`docs/09-mobile/architecture.md`](../docs/09-mobile/architecture.md) |
| نشست، کوکی، تمدید، خطاها | [`docs/09-mobile/auth-and-api.md`](../docs/09-mobile/auth-and-api.md) |
| اعلان: چرا فعلاً polling | [`docs/09-mobile/notifications.md`](../docs/09-mobile/notifications.md) |
| راه‌اندازی، امضا، manifest | [`docs/09-mobile/setup.md`](../docs/09-mobile/setup.md) |
| فازبندی و پذیرش | [`docs/09-mobile/roadmap.md`](../docs/09-mobile/roadmap.md) |
| قرارداد HTTP | [`docs/05-api/`](../docs/05-api/) |
| قواعد کلی مخزن | [`../AGENTS.md`](../AGENTS.md) |
