
import 'package:avyd_mobile/core/auth/session_controller.dart';

/// نشانی صفحه‌ها.
///
/// الگو **کپیِ** `frontend/src/app/dashboard/layout.tsx` + `hooks/Auth.ts`: یک
/// نقطهٔ تصمیم که فقط به وضعیت نشست نگاه می‌کند و بقیهٔ اپ لازم نیست بداند
/// کاربر وارد شده یا نه.
abstract final class AppRoutes {
  static const String splash = '/splash';
  static const String login = '/login';

  /// خانهٔ مالک در فاز ۱ — فهرست سفارش‌ها.
  static const String orders = '/orders';

  /// جزئیات یک سفارش — زیرمسیر `orders` برای دیپ‌لینک اعلان.
  static String orderDetail(String id) => '$orders/$id';

  /// ساخت سفارش دستی (#225/#300). باید در `router.dart` **قبل از** `:id`
  /// اعلان شود وگرنه «new» به‌عنوان شناسهٔ سفارش خوانده می‌شود.
  static const String newOrder = '$orders/new';

  /// دفتر بدهی مشتریان (#226).
  static const String debts = '/debts';

  /// جزئیات یک بدهی — زیرمسیر `debts`؛ `orderId` کلید ردیف دفتر است.
  static String debtDetail(String orderId) => '$debts/$orderId';

  /// مرور منو (#303) — فهرست منوهای مالک.
  static const String menu = '/menu';

  /// یک منو با دسته‌ها و آیتم‌ها.
  static String menuDetail(String id) => '$menu/$id';

  /// مدیریت دسته‌های یک منو (#305)؛ زیرمسیر صفحهٔ منو.
  static String menuCategories(String menuId) =>
      '${menuDetail(menuId)}/categories';

  /// ساخت یک آیتم تازه (#305)؛ `item/new` قبل از `item/:itemId` اعلان می‌شود.
  static String menuItemCreate(String menuId) =>
      '${menuDetail(menuId)}/item/new';

  /// یک آیتم داخل منوی مشخص؛ `item` یک قطعهٔ ثابت است، پس با `:id`
  /// قاطی نمی‌شود.
  static String menuItem(String menuId, String itemId) =>
      '${menuDetail(menuId)}/item/$itemId';

  /// ویرایش یک آیتم (#304)؛ زیرمسیر صفحهٔ آیتم تا بازگشت به همان‌جا برگردد.
  static String menuItemEdit(String menuId, String itemId) =>
      '${menuItem(menuId, itemId)}/edit';

  /// صفحهٔ میزبان قدیمی (فاز بیس). نگه داشته شده تا لینک‌های قدیمی به
  /// `/orders` برگردند؛ صفحهٔ تازه همان `orders` است.
  static const String shell = '/shell';

  /// گفتگوی دستیار. کنار `orders` می‌نشیند: هر دو صفحهٔ کسب‌وکارِ
  /// احراز هویت‌شده‌اند و تصمیم مسیرشان یکی است (قاعدهٔ `signedIn` پایین).
  static const String assistant = '/assistant';
}

/// آیا این نشست اجازهٔ دیدن دستیار را دارد؟
///
/// همان قاعدهٔ بک‌اند (`@Roles('user','admin')` در
/// `backend/src/assistant/controllers/assistant.controller.ts`): دستیار فقط
/// برای صاحب کسب‌وکار و ادمین است. کارمند در API جواب `403 assistant.owner_only`
/// می‌گیرد، پس اپ نباید هیچ راه ورودی به آن نشان دهد.
bool canUseAssistant(SessionState session) {
  final role = session.user?.role;
  return role == 'user' || role == 'admin';
}

/// آیا این مسیر یکی از مقصدهای کسب‌وکار (پشت ورود) است؟
///
/// `shell` عمداً نیست: خودش بلافاصله به `orders` هدایت می‌شود.
bool isBusinessLocation(String location) =>
    location == AppRoutes.orders ||
    location.startsWith('${AppRoutes.orders}/') ||
    location == AppRoutes.menu ||
    location.startsWith('${AppRoutes.menu}/') ||
    location == AppRoutes.debts ||
    location.startsWith('${AppRoutes.debts}/') ||
    location == AppRoutes.assistant ||
    location.startsWith('${AppRoutes.assistant}/');

/// نشانی ورود، با نگه‌داشتن مقصد فعلی برای بازگشت بعد از ورود.
///
/// مقصد در query می‌ماند (نه در state) تا با هر redirect دوباره ارزیابی شود
/// و بعد از ورود یک‌بار مصرف شود.
String loginLocationFor(String location) => isBusinessLocation(location)
    ? Uri(
        path: AppRoutes.login,
        queryParameters: <String, String>{'from': location},
      ).toString()
    : AppRoutes.login;

/// مقصد بازگشت بعد از ورود — فقط اگر نشست اجازهٔ دیدنش را داشته باشد.
String? returnAfterLogin(SessionState session, String? from) {
  if (from == null || !isBusinessLocation(from)) {
    return null;
  }
  final isAssistant = from == AppRoutes.assistant ||
      from.startsWith('${AppRoutes.assistant}/');
  if (isAssistant && !canUseAssistant(session)) {
    return null;
  }
  return from;
}

/// تصمیم مسیر — **تابع خالص**، بدون go_router و بدون ویجت، تا مستقیم تست شود.
///
/// | وضعیت | مقصد |
/// | --- | --- |
/// | `unknown` | splash، تا وقتی جواب `/user/me` برسد |
/// | `signedOut` | login |
/// | `signedIn` | orders، مگر همین حالا آنجا باشد |
/// | `signedIn` کارمند + `assistant` | orders (دستیار ممنوع) |
///
/// یعنی صفحه‌های کسب‌وکار (`orders`، `menu`، `debts` و `assistant`) **پشت
/// همین یک قاعده**‌اند: کاربر واردشده مستقیم به آن‌ها می‌رسد و هر وضعیت دیگری
/// به `login`/`splash` برمی‌گردد. صفحهٔ قدیمی `shell` هم به `orders` هدایت
/// می‌شود.
String? redirectFor(String location, SessionState session) {
  final status = session.status;
  final isAtLogin = location == AppRoutes.login;
  final isAtSplash = location == AppRoutes.splash;
  final isAtShell = location == AppRoutes.shell;
  final isAtOrders = location == AppRoutes.orders ||
      location.startsWith('${AppRoutes.orders}/');
  final isAtMenu = location == AppRoutes.menu ||
      location.startsWith('${AppRoutes.menu}/');
  final isAtDebts = location == AppRoutes.debts ||
      location.startsWith('${AppRoutes.debts}/');
  final isAtAssistant = location == AppRoutes.assistant ||
      location.startsWith('${AppRoutes.assistant}/');
  final isAtBusiness =
      isAtOrders || isAtMenu || isAtDebts || isAtAssistant || isAtShell;

  return switch (status) {
    SessionStatus.unknown => isAtSplash ? null : AppRoutes.splash,
    SessionStatus.signedOut => isAtLogin ? null : AppRoutes.login,
    SessionStatus.signedIn => isAtLogin || isAtSplash
        ? AppRoutes.orders
        : isAtShell
            ? AppRoutes.orders
            : isAtAssistant && !canUseAssistant(session)
                ? AppRoutes.orders
                : isAtBusiness
                    ? null
                    : AppRoutes.orders,
  };
}

/// شاخه‌های ثابت `StatefulShellRoute` در `app/router.dart` و `app_shell.dart`.
///
/// ترتیب همان ترتیب مقصدهای نوار پایین است (به‌جز دستیار که برای کارمند
/// ساخته نمی‌شود): ۰ سفارش‌ها، ۱ منو، ۲ بدهی‌ها، ۳ دستیار. دستیار آخر است
/// تا پنهان‌شدنش برای کارمند ایندکس بقیه را جابه‌جا نکند.
abstract final class AppShellBranch {
  static const int orders = 0;
  static const int menu = 1;
  static const int debts = 2;
  static const int assistant = 3;
}

/// شاخه‌ای که نوار پایین باید انتخاب‌شده نشان دهد.
///
/// تب دستیار برای کارمند وجود ندارد؛ اگر به هر دلیلی روی شاخهٔ دستیار مانده
/// باشد، سفارش‌ها انتخاب‌شده دیده می‌شود (redirect همان لحظه هم او را به
/// سفارش‌ها می‌برد). بدون این، `NavigationBar` با ایندکس بی‌مقصد assert
/// می‌شکند.
int shellSelectedBranch(int branchIndex, {required bool showAssistant}) =>
    !showAssistant && branchIndex == AppShellBranch.assistant
        ? AppShellBranch.orders
        : branchIndex;
