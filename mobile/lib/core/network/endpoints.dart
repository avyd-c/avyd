/// مسیرهای HTTP که اپ لازم دارد.
///
/// قاعده: هر مسیر باید دقیقاً همان چیزی باشد که کنترلر بک‌اند دارد
/// (`backend/src/**\/*.controller.ts`). فهرست کامل و شماره‌گذاری‌شده در
/// [`docs/05-api/endpoints.md`](../../../docs/05-api/endpoints.md).
///
/// قاعدهٔ `/api` **اینجا نیست**: `API_BASE_URL` از `--dart-define` می‌آید و
/// وقتی از Nginx رد می‌شود باید پیشوند `/api` را خودش داشته باشد
/// ([`docs/09-mobile/auth-and-api.md`](../../../docs/09-mobile/auth-and-api.md)).
/// این فایل فقط مسیر نسبی را نگه می‌دارد و Dio `baseUrl` را به آن می‌چسباند.
///
/// هر مسیر با `@Throttle` صریح سقف دارد؛ سقف‌های اپ پایین آمده‌اند چون پولینگ
/// بلندمدت دارد. مسیرهای بدون سقف صریحاً علامت خورده‌اند.
abstract final class Endpoints {
  /// `POST /user/check-phone` → `{ exists, hasPassword }` — تصمیم ماشین حالت
  /// ورود را سرور می‌دهد، نه کلاینت (همان کاری که صفحهٔ login وب می‌کند).
  static const String checkPhone = '/user/check-phone';

  /// `POST /auth/send-otp` — سقف ۶ در ۳ دقیقه.
  static const String sendOtp = '/auth/send-otp';

  /// `POST /auth/login-with-password` — سقف ۵ در دقیقه.
  static const String loginWithPassword = '/auth/login-with-password';

  /// `POST /auth/login-with-otp` — سقف ۶ در ۳ دقیقه.
  static const String loginWithOtp = '/auth/login-with-otp';

  /// `POST /auth/refresh` — **سقف ۲۰ در دقیقه**. عضو [authEndpoints] است؛
  /// ۴۰۱ از خودش هرگز retry نمی‌شود (وگرنه حلقه).
  static const String refresh = '/auth/refresh';

  /// `POST /auth/logout` — blacklist در Redis + پاک کردن کوکی‌ها.
  static const String logout = '/auth/logout';

  /// مسیرهایی که ۴۰۱ از آن‌ها **خودِ پاسخ** است، نه نشانهٔ نشست کهنه:
  /// اعتبارنامهٔ اشتباه، کد اشتباه، شمارهٔ ناشناس یا شکست خود refresh.
  ///
  /// `AuthInterceptor.shouldRetryAfter401` برای این‌ها refresh/retry نمی‌زند تا
  /// خطای اصلی به UI برسد و سهمیهٔ ۲۰/دقیقه‌ای refresh نسوزد.
  ///
  /// شبیه `AUTH_ENDPOINTS` در `frontend/src/libs/axios.ts` است، ولی دقیقاً همان
  /// نیست: `checkPhone` هم اینجاست (issue #39 صریحاً check-phone را نام برده،
  /// هرچند وب آن را در مجموعهٔ auth ندارد) و `logout` عمداً بیرون مانده است
  /// (همان رفتار وب).
  static const Set<String> authEndpoints = <String>{
    checkPhone,
    sendOtp,
    loginWithPassword,
    loginWithOtp,
    refresh,
  };

  /// `GET /user/me` — تنها بررسی هویت اپ. (وب همین را صدا می‌زند، نه `/auth/me`.)
  static const String userMe = '/user/me';

  /// `GET /orders/feed?since=&cursorUpdatedAt=&cursorId=&limit=` — کانال
  /// بلادرنگ فعلی اپ: پولینگ اختلافی با قدم صفحه‌به‌صفحه. سقف ۶۰ در دقیقه،
  /// یعنی یک درخواست در ۳۰ ثانیه.
  static const String ordersFeed = '/orders/feed';

  /// `GET /orders?page=&limit=&status=&type=&search=` — فهرست صفحه‌ای مالک.
  /// بدون سقف صریح (گارد `ThrottlerSkipGuard` آن را رد می‌کند).
  static const String orders = '/orders';

  /// `GET /orders/summary` — شمار امروز/فعال/درآمد + پنج پرفروش. بدون سقف.
  static const String ordersSummary = '/orders/summary';

  /// `GET /order/:id` — یک سفارش کامل مالک. بدون سقف.
  static String orderOf(String id) =>
      '/order/${Uri.encodeComponent(id)}';

  /// `POST /order/status` — `{ orderId, to, note? }`. سقف ۳۰ در دقیقه.
  /// فقط گذارهای `ownerAllowedNext` دکمه می‌شوند؛ سرور دوباره چک می‌کند.
  static const String orderStatus = '/order/status';

  /// `POST /order/create` — سفارش دستی مالک/کارمند (#225). سقف ۳۰ در دقیقه.
  /// بدنه دقیقاً `CreateManualOrderDto` است و فیلد اضافه ۴۰۰ می‌شود؛ فقط
  /// `ManualOrderBody.toJson` ساخته شود، نه map دستی.
  static const String createOrder = '/order/create';

  // ── منو ──────────────────────────────────────────────────────────────────
  // خواندن‌های منو برای انتخابگر سفارش دستی و مرور، و نوشتن‌های این برش‌ها:
  // ویرایش یک آیتم (#304)، ساخت آیتم و مدیریت دسته‌ها (#305). حذف آیتم هنوز
  // در اپ نیست.

  /// `GET /menu?page=&limit=&search=` — فهرست صفحه‌ای منوهای مالک. بدون سقف.
  static const String menus = '/menu';

  /// `GET /menu/:id` — درخت منوی مالک: دسته‌ها → آیتم‌ها → گروه‌های گزینه.
  /// بدون سقف صریح. `id` روی سیم UUID است ولی encode می‌شود (مثل بقیه).
  static String menuOf(String id) => '/menu/${Uri.encodeComponent(id)}';

  /// `POST /item/update` — ویرایش یک آیتم (`UpdateItemDto`). سقف ۳۰ در دقیقه.
  /// بدنه فقط از `MenuEditDraft.buildUpdateItemBody` بیاید: سرور
  /// `whitelist + forbidNonWhitelisted` دارد و هر کلید اضافه ۴۰۰ است. پاسخ
  /// کل درخت منوی تازه است (هم‌شکل `GET /menu/:id`).
  static const String updateMenuItem = '/item/update';

  /// `POST /item/create` — ساخت آیتم (`CreateItemDto`). سقف ۳۰ در دقیقه.
  /// مسیر multipart است (`@UploadForm` روی کنترلر)؛ بدنه فقط از
  /// `MenuItemCreateDraft.buildCreateItemBody` و به شکل `toMultipart` بیاید.
  /// پاسخ کل درخت منوی تازه است.
  static const String createMenuItem = '/item/create';

  /// `POST /category/create` — ساخت دسته (`CreateCategoryDto`). سقف ۳۰ در
  /// دقیقه. multipart؛ بدنه فقط از `MenuCategoryDraft.buildCreateCategoryBody`.
  static const String createMenuCategory = '/category/create';

  /// `POST /category/update` — تغییر نام دسته (`UpdateCategoryDto`).
  /// multipart؛ بدنه فقط از `MenuCategoryDraft.buildUpdateCategoryBody`.
  static const String updateMenuCategory = '/category/update';

  /// `DELETE /category/:id` — حذف دسته و آیتم‌هایش. `id` روی سیم UUID است
  /// ولی مثل بقیه encode می‌شود. پاسخ کل درخت منوی تازه است.
  static String menuCategoryOf(String id) =>
      '/category/${Uri.encodeComponent(id)}';

  // ── دفتر بدهی مشتری (#226) ───────────────────────────────────────────────
  // سه مسیر از `OrderController`: فهرست و جزئیات با قابلیت `debts:read` و
  // تسویه با `debts:write`. مالک/ادمین از دروازهٔ قابلیت رد نمی‌شوند؛ کارمند
  // بدون قابلیت ۴۰۳ می‌گیرد و بدهی کس دیگر ۴۰۴ است (هرگز ۴۰۳).

  /// `GET /order/debt?page=&limit=&search=` — فهرست صفحه‌ای دفتر بدهی.
  /// `search` حداکثر ۸۰ کاراکتر است (`ListDebtDto`). بدون سقف صریح.
  static const String debts = '/order/debt';

  /// `GET /order/debt/:orderId` — یک ردیف دفتر + خلاصهٔ سفارش + تاریخچه.
  /// بدون سقف. `orderId` روی سیم UUID است ولی encode می‌شود (مثل بقیه).
  static String debtOf(String orderId) =>
      '$debts/${Uri.encodeComponent(orderId)}';

  /// `POST /order/debt/settle` — بدنه دقیقاً `{ orderId, amount }`
  /// (`SettleDebtDto`؛ فیلد اضافه ۴۰۰ است). سقف ۳۰ در دقیقه.
  static const String settleDebt = '$debts/settle';

  // ── دستیار ──────────────────────────────────────────────────────────────────
  // شش مسیر، چهار ثابت: هر دو route گفتگو یک مسارند و با **متد** فرق دارند،
  // و ثابت فقط مسیر نگه می‌دارد (مثل بقیهٔ همین فایل).

  /// `POST /assistant/message` — سقف ۲۰ در دقیقه به تفکیک کاربر. هر نوبت یک
  /// فراخوانی بالادستی هزینه دارد، برای همین از سقف پیش‌فرض سخت‌گیرانه‌تر است.
  static const String assistantMessage = '/assistant/message';

  /// `POST /assistant/execute` — سقف ۱۰ در دقیقه؛ همان مسیر با متد نوشتن.
  static const String assistantExecute = '/assistant/execute';

  /// `GET /assistant/conversations?page=&limit=` — بدون سقف. `POST` روی همین
  /// مسیر (بدون بدنه) یک گفتگوی تازه باز می‌کند و سقف ۲۰ در دقیقه دارد.
  static const String assistantConversations = '/assistant/conversations';

  /// `GET /assistant/conversations/:id` — بدون سقف. `DELETE` روی همین مسیر
  /// سقف ۲۰ در دقیقه دارد. گفتگوی کس دیگر `404` است، هرگز `403`.
  static const String assistantConversation = '/assistant/conversations/:id';

  /// مسیر یک گفتگوی مشخص. `id` هم encode می‌شود، چون مقدار آن روی سیم یک
  /// UUID است و نباید فرض کنیم که امن است.
  static String conversationOf(String id) =>
      assistantConversation.replaceAll(':id', Uri.encodeComponent(id));
}
