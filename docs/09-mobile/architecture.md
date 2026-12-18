# معماری اپ موبایل

<div dir="rtl">

ساختار `mobile/`، جریان داده، و اینکه هر تصمیم لایه‌ای از کجا آمده. برای
قواعد نوشتن کد [`../../mobile/AGENTS.md`](../../mobile/AGENTS.md) و برای دلیل
انتخاب کتابخانه‌ها [`stack.md`](./stack.md) را بخوانید.

> اصل حاکم: **منطق pure است و در `core/` می‌ماند؛ `features/` فقط آن را نشان
> می‌دهد.** هر منطقی که به `BuildContext` نیاز دارد، یعنی جای اشتباهی نوشته
> شده است.

---

## ۱. نقشهٔ بسته‌ها

```
                    ┌──────────────────────────────┐
                    │        lib/main.dart         │
                    │  ساخت ApiClient + LocalStore  │
                    │  (هر دو async → در main await)│
                    └──────────────┬───────────────┘
                                   │ ProviderScope(overrides)
       ┌───────────────────────────▼───────────────────────────┐
       │                    lib/app/                            │
       │  app.dart ── MaterialApp.router + تم + bootstrap      │
       │  router.dart ── جدول مسیرها (go_router)                │
       │  navigation.dart ── مسیرها + تصمیم مسیر (تابع خالص)     │
       │  theme_controller.dart ── تم ماندگار                    │
       │  l10n_ext.dart ── FailureKind/توکن ← متن ترجمه‌شده      │
       └───────────────────────────┬───────────────────────────┘
                                   │
       ┌───────────────────────────▼───────────────────────────┐
       │                  lib/features/                          │
       │  auth/splash_page · auth/login_screen                   │
       │  orders/orders_screen · orders/order_detail_screen      │
       │  debts/debts_screen · debts/debt_detail_screen          │
       │  assistant/assistant_screen                             │
       │  «فقط ویجت و orchestration»                             │
       └───────────────────────────┬───────────────────────────┘
                                   │ فقط رو به پایین
       ┌───────────────────────────▼───────────────────────────┐
       │                    lib/core/                            │
       │  config/    network/   auth/     realtime/             │
       │  notifications/  storage/  format/  theme/  validation/│
       │  orders/ (مدل، گذار، ادغام، مخزن) · debts/ (مدل، مبلغ، │
       │  دسترسی، صفحه‌بندی، مخزن)                               │
       │  «بدون ویجت، بدون BuildContext، تست‌پذیر»               │
       └───────────────────────────┬───────────────────────────┘
                                   │
              ┌────────────────────▼────────────────────┐
              │  HTTP: dio + CookieManager + AuthInterceptor │
              │  GET /user/me · /orders/feed · /orders ·     │
              │  /order/:id · /order/status · /order/debt* · │
              │  /auth/*                                     │
              └─────────────────────────────────────────────┘
```

| قانون | چرا |
| --- | --- |
| `core/` هرگز `features/` را import نمی‌کند | وگرنه منطق به ویجت وابسته می‌شود و دیگر pure نیست |
| `core/` هیچ ویجتی نمی‌سازد | تست بدون `testWidgets` ممکن بماند |
| یک قابلیت = یک پوشه در `features/` | هم‌سطح `frontend/src/features/` |
| فقط `lib/app/` می‌داند providerهای ریشه‌ای چیستند | نقطهٔ اتصال اسمبلی همین‌جاست |

---

## ۲. لایهٔ شبکه

سه فایل، سه مسئولیت، و یک قاعده: **تنها یک `Dio` در کل اپ.**

| فایل | مسئولیت |
| --- | --- |
| `core/network/api_client.dart` | ساخت `Dio`، ظرف کوکی، دو اینترسپتور، متدهای `get`/`post` |
| `core/network/api_response.dart` | پوشش `{statusCode, success, message, data, meta, errors}` |
| `core/network/api_failure.dart` | تبدیل `DioException` و هر خطای تجزیه/decode → `ApiFailure(kind, …)` |

### جریان یک درخواست

```
feature → repository.get(...)
   └─ ApiClient.post/get
        ├─ CookieManager      → کوکی‌های ذخیره‌شده را می‌چسباند
        ├─ AuthInterceptor     → اگر ۴۰۱ و تکرار نشده: یک refresh مشترک، بعد تکرار
        ├─ DioException?  ──→  ApiFailure.fromDioException → throw ApiFailure
        └─ بدنهٔ نامنتظر یا decode شکست‌خورده؟
                           ──→  ApiFailure.fromUnexpected → throw ApiFailure
   └─ ApiResponse<T>  (پوشش باز شده، data رمزگشایی شده)
```

**قاعدهٔ لایهٔ feature:** فقط `ApiFailure` را catch می‌کند، هرگز
`DioException`. یعنی تست UI و تست repository به شبکه وابسته نیستند.

**۲xx بدون `data`:** `requireData()` هنوز `StateError` می‌دهد (پاسخ موفق
می‌تواند داده نداشته باشد، مثل `POST /auth/send-otp`). کنترلرها جدا از
`ApiFailure` یک `on Object` هم دارند تا `busy`/`loading` در هر حال رها شود
و همان خطا به‌صورت `ApiFailure(kind: unknown)` در state بنشیند.

### تصمیم‌هایی که از رفتار واقعی سرور آمده‌اند

| تصمیم | دلیل (با مسیر) |
| --- | --- |
| ظرف کوکی، نه Bearer | `auth.controller.ts:46-49` توکن را فقط در `Set-Cookie` می‌گذارد و در بدنه نمی‌گذارد |
| `POST /auth/refresh` استثنا از retry | سقف آن ۲۰ در دقیقه است؛ ده ۴۰۱ هم‌زمان یعنی ده refresh و چند ۴۲۹ |
| یک refresh مشترک برای همهٔ ۴۰۱ها | همان الگوی `refreshPromise` در `libs/axios.ts` |
| فقط یک تکرار هر درخواست | جلوی حلقهٔ بی‌نهایت؛ `RequestOptions.extra` علامت می‌گذارد |
| بدنهٔ DTOها دقیقاً هم‌اندازهٔ DTO سرور | `forbidNonWhitelisted` هر فیلد اضافه را ۴۰۰ می‌کند (`apply-http-globals.ts`) |
| `Accept-Language: fa` ثابت | وب هم همین را می‌فرستد (`libs/api-language.ts`) و بک‌اند با آن زبان پاسخ را انتخاب می‌کند |

---

## ۳. لایهٔ state

| provider | نوع | مالک چه چیزی است |
| --- | --- | --- |
| `sessionControllerProvider` | `Notifier<SessionState>` | تنها منبع حقیقت «وارد شده یا نه» + کاربر جاری + خطای نشست |
| `sessionScopeProvider` | `Provider<void>` (ریشهٔ اپ) | با هر تغییر هویت نشست، `ordersControllerProvider.resetForSession()` را صدا می‌زند و `assistantControllerProvider` و `debtsControllerProvider` را invalidate می‌کند |
| `routerProvider` | `Provider<GoRouter>` | نگاشت مسیر→ویجت + `redirect` مبتنی بر نشست؛ فاز ۱ با `StatefulShellRoute` (شاخه‌های `orders`، `debts` و `assistant`) + زیرمسیرهای جزئیات `orders/:id` و `debts/:orderId` |
| `debtsControllerProvider` | `Notifier<DebtsState>` | فهرست صفحه‌بندی‌شده + جستجو + جزئیات + تسویه با اعتبارسنجی مبلغ و جلوگیری از ثبت دوباره؛ وابسته به محدودهٔ صندوق سمت سرور |
| `themeModeProvider` | `Notifier<ThemeMode>` | انتخاب تم کاربر (ماندگار) |
| `ordersControllerProvider` | `Notifier<OrdersState>` | فهرست + خلاصه + watermark فید + جزئیات انتخاب‌شده + پرچم تغییر وضعیت؛ پولر ۳۰ ثانیه‌ای و `NewOrderDetector` داخل همین کنترلر |
| `menuEditControllerProvider` | `Notifier<MenuEditState>` | پیش‌نویس ویرایش یک آیتم منو (قیمت/توضیحات/موجودی) + انتشار، تشخیص تعارض و بازگردانی — الگوی Draft + Publish (#304) |
| `menuCreateControllerProvider` | `Notifier<MenuCreateItemState>` | پیش‌نویس ساخت آیتم منو (دسته/نام/قیمت/توضیحات/موجودی) + انتشار multipart و تازه‌کردن درخت مرور — Draft + Publish (#305) |
| `menuCategoriesControllerProvider` | `Notifier<MenuCategoriesState>` | ساخت/تغییر نام/حذف دسته‌های منو با همان Draft + Publish و تأیید حذف (#305) |
| `notificationCenterProvider` | `Provider<NotificationCenter>` | گذرگاه اعلان درون‌برنامه‌ای سفارش تازه (تک‌نمونه، بدون state) |
| `apiClientProvider`, `localStoreProvider` | `Provider<…>` | در `main()` با `overrideWithValue` مقدار می‌گیرند |

### ماشین حالت نشست

```
   ┌──────────┐  GET /user/me  ok    ┌───────────┐
   │ unknown  │ ──────────────────→ │ signedIn  │
   │ (splash) │ ◀────────────────── │           │
   └────┬─────┘   401 / خطای شبکه  └─────┬─────┘
        │  401 (کوکی باطل)                │ logout / refresh مرد
        ↓                                 ↓
   ┌───────────┐                     ┌───────────┐
   │ signedOut │ ←───────────────── │  login    │
   │ (login)   │      خطای ورود      │           │
   └───────────┘                     └───────────┘
```

| تصمیم | چرا |
| --- | --- |
| سه حالت، نه دو | بدون `unknown`، قطع اینترنت کاربر را بی‌دلیل به صفحهٔ ورود می‌انداخت |
| خطای شبکه نشست را نمی‌بندد | فقط ۴۰۱ نشست را می‌بندد. تست `api_failure_test.dart` همین را قفل می‌کند |
| `UserProfile` immutable و از سرور | هیچ‌جا در کلاینت دستکاری نمی‌شود |
| `busy` داخل state، نه `isLoading` محلی | دکمهٔ ورود و «در حال بررسی» یک حقیقت‌اند |
| تغییر نشست، state مالک را پاک می‌کند | `sessionScopeProvider` در ریشهٔ اپ با خروج/انقضا یا کاربر تازه پولر سفارش‌ها را متوقف، `OrdersState` را خالی و گفتگوهای دستیار را invalidate می‌کند؛ وگرنه دادهٔ مالک قبلی تا ری‌استارت می‌ماند |

### چه چیزی persist می‌شود

| چیز | کجا | چرا |
| --- | --- | --- |
| تم کاربر | `SharedPreferences` | انتخاب کاربر، باید بماند (فقط این در فاز بیس) |
| توکن‌ها | ظرف کوکی در حافظهٔ خصوصی اپ | بک‌اند آن‌ها را در کوکی می‌فرستد |
| **state سرور (سفارش، منو، انبار)** | **هیچ‌جا** | دادهٔ سرور است؛ منبعش سرور می‌ماند. قاعدهٔ وب همین است (`whitelist: ["ui","auth"]`) |
| زبان (`languageKey`) | **↓ رزرو** | تعریف‌شده ولی در فاز بیس نوشته نمی‌شود؛ UI تعویض زبان در فاز سفارش‌ها/پروفایل |

---

## ۴. کانال بلادرنگ

```
FeedPoller (زنجیره‌ای، نه periodic)
  └─ هر ۳۰ ثانیه ─→ GET /orders/feed?since=<serverTime قبلی>&limit=50
        ├─ ok        → watermark = serverTime  ·  interval = ۳۰ ثانیه
        ├─ failed    → ۳۰s + ۳۰s×n           ·  سقف ۵ دقیقه
        ├─ throttled → مستقیم سقف ۵ دقیقه
        └─ hasMore=true → watermark **جلو نمی‌رود** (وگرنه سفارش گم می‌شود)
```

| تصمیم | چرا |
| --- | --- |
| پولینگ، نه SSE/WebSocket | بک‌اند هیچ‌کدام را ندارد (`known-gaps.md` §۷) و ساختنش تصمیم زیرساختی است |
| زنجیره‌ای، نه `Timer.periodic` | دو درخواست هم‌زمان سقف ۶۰/دقیقه را می‌خورد؛ وب هم زنجیره‌ای است |
| `shouldPoll` دروازه‌ای | اپ در پس‌زمینه نباید درخواست بزند (به `AppLifecycleState` وصل است و با بازگشت `poke` می‌شود)؛ آفلاین با بک‌اف و بنر + تلاش دوباره مدیریت می‌شود — بدون پکیج اتصال، رویداد سیستمی نداریم |
| اعداد ۳۰ ثانیه / ۵ دقیقه / گام ۳۰ ثانیه | عیناً از `frontend/src/features/order/live-feed.ts` — دو کلاینت رفتار یکسان داشته باشند |
| `NewOrderDetector` با گرم‌کردن | اولین پاسخ نباید ۵۰ سفارش قدیمی را «تازه» اعلام کند |

منطق خالص این‌ها در `core/realtime/orders_feed.dart` است و تست دارد؛ تایمر و
چرخهٔ عمر در `feed_poller.dart`.

---

## ۵. تم و ترجمه و سامانهٔ طراحی (DS v2)

سامانهٔ مصوب موبایل **Material 3 Expressive** است — نگاشت به توکن‌های وب، نه
سیستم جدا. ظاهر وب را تکرار نمی‌کند؛ مرجع آن
[`../04-frontend/design-system.md`](../04-frontend/design-system.md) است.

| موضوع | تصمیم | مرجع |
| --- | --- | --- |
| سامانه | M3 Expressive با رنگ پویای نگاشت‌شده به نارنجی برند (`#f97316`/`#ea580c`) و آبی تعاملی (`#3b82f6`)؛ نارنجی=برند/CTA، آبی=تعامل داشبورد | `core/theme/app_theme.dart` (`AppColors` + `ColorScheme.fromSeed`، `useMaterial3: true`) |
| توکن‌های رنگ | کپی hex دقیق Tailwind از `frontend/AGENTS.md`؛ نارنجی=برند، آبی=تعامل داشبورد | `core/theme/app_theme.dart` |
| شعاع و فاصله | همان scale وب: `8/12/16/999` و `4/8/12/16/24/32`؛ متوسط `16` معادل `rounded-2xl` وب (کارت با `lg`، دکمه با `md`) | همان فایل (`AppRadius`/`AppSpacing`) |
| نشان وضعیت سفارش | هفت جفت رنگ `features/order/constants.ts`، برای هر دو تم | `core/theme/app_theme.dart` |
| تم تیره | اجباری؛ هر رنگ جفت روشن/تیره دارد | `_baseTheme(brightness)` |
| حالت پیش‌فرض | `system` — مثل `next-themes` در وب | `app/theme_controller.dart` (`build() => ThemeMode.system`) + `app/app.dart` (`theme`/`darkTheme`/`themeMode`) |
| ماندگاری تم | برخلاف صفحهٔ `settings/appearance` وب که به `next-themes` وصل **نیست** (issue #16)، اینجا واقعاً وصل است | همان فایل |
| ناوبری | `AppShell` با `StatefulShellRoute` و `NavigationBar` پایین (شاخه‌های `orders` و `assistant` + زیرمسیر `orders/:id`)؛ `shell_page.dart` موقت در #169 حذف شد | [`roadmap.md`](./roadmap.md) ۱.۶ |
| کنش و ابزار | سفارش تازه با `FAB` (اسکرول به بالا + شمار تازه‌ها)، ابزارها با `bottom-sheet` (تازه‌کردن، دستیار، تم، پاک کردن فیلتر) | [`roadmap.md`](./roadmap.md) فاز ۱–۲ |
| فونت | Vazirmatn با وزن‌های `400`/`500`/`600`/`700`/`800` (همان پنج وزن وب)؛ `fontFamily: 'Vazirmatn'` کل `TextTheme` را می‌پوشاند | `core/theme/app_theme.dart` + [`stack.md`](./stack.md) §۴ |
| لمس و حرکت | هدف لمسی `>=48dp` (`FilledButton` با `minimumSize: 48`)؛ انیمیشن کوتاه/کم‌جابه‌جایی + رعایت `reduced-motion` (آینهٔ وب) | همان فایل + `frontend/AGENTS.md` §۶ |
| متن‌ها | `gen_l10n` از `lib/l10n/*.arb`، قالب `fa` و ترجمهٔ `en` | `l10n.yaml` |
| ویرایش منو | **Draft + Publish** (تصمیم فاز ۲، #304): تغییرات محلی با نشان «منتشرنشده» می‌مانند و فقط با انتشار به سرور می‌روند؛ انتشار اول نسخهٔ سرور را می‌خواند و اگر فیلدهای قابل ویرایش از بارگذاری عوض شده باشند هشدار تعارض می‌دهد (سرور version/`updatedAt` نمی‌فرستد). بدنه دقیقاً فیلدهای عوض‌شدهٔ `UpdateItemDto` است | `core/menu/menu_edit_draft.dart` + `features/menu/menu_edit_controller.dart`؛ [`roadmap.md`](./roadmap.md) فاز ۲ |
| ساخت آیتم و دسته | همان **Draft + Publish** (#305): فرم محلی «منتشرنشده» می‌شود و فقط با انتشار می‌رود؛ بدنه multipart با مسیر براکتی (`optionGroups[0].name`، هرگز `[]`) از `flattenMultipart`؛ حذف دسته با تأیید و بدون draft | `core/menu/menu_create_draft.dart` + `core/menu/menu_multipart.dart` + `features/menu/menu_create_controller.dart`/`menu_category_controller.dart` |
| جهت و ارقام | جهت از `locale: Locale('fa')` در `app/app.dart` (بدون `dir` دستی)؛ ارقام لاتین با `TextDirection.ltr` در input عددی، ارقام فارسی در نمایش | `app/app.dart` + `../../mobile/AGENTS.md` §۶ |
| فارسی در `core/` | فقط **توکن**، نه رشته. `l10n_ext.dart` ترجمه می‌کند | `app/l10n_ext.dart` |
| تصویر | تا فاز منو deferred است (`cached_network_image`/`image_picker`)؛ multipart با `workingDays[0]` نه `[]` | [`stack.md`](./stack.md) §۳.۳ |

استثنای آگاهانه: قالب‌های عددی و تاریخ در `core/format/` فارسی‌اند، چون آینهٔ
`libs/price.ts` و `STATUS_FA` در وب‌اند و ماهیتشان قالب است نه پیام.

---

## ۶. مرز با وب

| موضوع | وب | اپ | مشترک؟ |
| --- | --- | --- | --- |
| پوشش پاسخ | `types/api.ts` | `api_response.dart` | قرارداد یکی، مدل جدا (زبان فرق دارد) |
| کلاینت HTTP | `libs/axios.ts` | `core/network/api_client.dart` | همان الگو، نه همان کد |
| نشست | `hooks/Auth.ts` + `handleError` | `SessionController` | همان تصمیم‌ها |
| کانال بلادرنگ | `features/order/live-feed.ts` | `core/realtime/` + `core/orders/order_board.dart` (ادغام `mergeFeedRows`، فیلتر `filterBoard`) + `features/orders/orders_controller.dart` | همان اعداد و همان قوانین |
| گذار وضعیت مالک | `features/order/constants.ts` (`ownerAllowedNext`) | `core/orders/order_status.dart` (همان جدول) + دکمه‌های جزئیات | جدول یکی، برچسب از `lib/l10n` |
| توکن‌ها | کوکی `httpOnly` مرورگر | کوکی در ظرف کوکی | قرارداد سرور یکی |
| فرم‌ها | react-hook-form + zod | فرم محلی + `Validators` | قواعد یکی، ابزار فرق دارد |

**هیچ‌کدام از این‌ها را کپی نکنید.** کپی = دو جا برای خراب شدن. الگو را
کپی کنید، نه پیاده‌سازی را — دقیقاً همان قاعده‌ای که در
`documentation.md` §۶ برای مستندات نوشته شده است.

---

## ۷. به‌روزرسانی این سند

- افزودن provider یا پوشهٔ `core/` → §۱ و §۳
- تغییر منطق پولینگ یا اعداد آن → §۴ و `frontend/src/features/order/live-feed.ts`
- افزودن بسته → [`stack.md`](./stack.md)
- تغییر قاعدهٔ لایه‌بندی → §۱ و `../../mobile/AGENTS.md` §۲

</div>
