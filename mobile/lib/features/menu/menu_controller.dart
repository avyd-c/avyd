import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

// ─────────────────────────────────────────────────────────────────────────────
// مرور منو (#303) — فهرست منوها → یک منو → یک آیتم.
//
// * state سرور در همین کنترلر است؛ هیچ‌چیز روی دیسک نمی‌رود
//   (mobile/AGENTS.md §۳).
// * ویرایش آیتم در `menu_edit_controller.dart` است (#304، Draft + Publish)؛
//   بعد از انتشار موفق، درخت تازه با [MenuBrowseController.adoptMenu] اینجا
//   جایگزین می‌شود.
// ─────────────────────────────────────────────────────────────────────────────

/// وضعیت مرور منو: فهرست منوها، منوی باز و آیتم انتخاب‌شده.
///
/// مثل `OrdersState` و `DebtsState` عمداً `copyWith` ندارد: هر انتقال از نو
/// ساخته می‌شود تا خطای کهنه جا نماند.
class MenuBrowseState extends Equatable {
  const MenuBrowseState({
    this.menus = const <MenuSummary>[],
    this.menusLoading = false,
    this.menusLoaded = false,
    this.menusFailure,
    this.menuId = '',
    this.menu,
    this.menuLoading = false,
    this.menuFailure,
    this.itemId = '',
  });

  /// منوهای مالک از `GET /menu` (صفحهٔ اول، تا سقف ۱۰۰).
  final List<MenuSummary> menus;
  final bool menusLoading;

  /// حداقل یک پاسخ موفق فهرست آمده (حتی خالی)؛ فریم اول تا آن لحظه
  /// «منویی نیست» نشان نمی‌دهد.
  final bool menusLoaded;
  final ApiFailure? menusFailure;

  /// منوی باز (یا درخواست‌شده) از `GET /menu/:id`.
  final String menuId;
  final MenuDetail? menu;
  final bool menuLoading;
  final ApiFailure? menuFailure;

  /// آیتم انتخاب‌شده داخل [menu]؛ خالی یعنی صفحهٔ آیتم باز نیست.
  final String itemId;

  /// آیتم انتخاب‌شده در منوی بارگذاری‌شده، یا `null` (شاید حذف شده).
  MenuItem? get item => menu?.itemById(itemId);

  /// دستهٔ آیتم انتخاب‌شده، برای زمینهٔ «کجای منو».
  MenuCategory? get itemCategory => menu?.categoryOfItem(itemId);

  @override
  List<Object?> get props => <Object?>[
    menus,
    menusLoading,
    menusLoaded,
    menusFailure,
    menuId,
    menu,
    menuLoading,
    menuFailure,
    itemId,
  ];
}

final menuBrowseControllerProvider =
    NotifierProvider<MenuBrowseController, MenuBrowseState>(
      MenuBrowseController.new,
    );

/// بارگذاری فهرست، درخت منو و آیتم انتخاب‌شده.
///
/// قرارداد مثل `ManualOrderController` و `DebtsController`: متدها `bool`
/// برمی‌گردانند (`false` یعنی شکست و علتش در state است)، UI هیچ‌وقت
/// `try/catch` نمی‌بیند.
class MenuBrowseController extends Notifier<MenuBrowseState> {
  /// سقف یک صفحهٔ فهرست منو؛ فهرست کامل یک کسب‌وکار کوچک در یک صفحه می‌آید.
  static const int menusLimit = 100;

  /// نسل درخواست فهرست؛ پاسخ دیررس روی بارگذاری تازه نمی‌نشیند.
  int _menusEpoch = 0;

  /// نسل درخواست منو/آیتم؛ باز کردن منوی تازه پاسخ کهنه را باطل می‌کند.
  int _menuEpoch = 0;

  @override
  MenuBrowseState build() => const MenuBrowseState();

  /// فهرست منوهای مالک (ورود به صفحه، pull-to-refresh، تلاش دوباره).
  Future<bool> loadMenus() async {
    final request = ++_menusEpoch;
    state = _with(menusLoading: true);
    try {
      final result = await ref
          .read(menuRepositoryProvider)
          .list(limit: menusLimit);
      if (!ref.mounted || request != _menusEpoch) {
        return false;
      }
      state = _with(
        menus: result.items,
        menusLoading: false,
        menusLoaded: true,
      );
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _menusEpoch) {
        return false;
      }
      state = _with(menusLoading: false, menusFailure: failure);
      return false;
    }
  }

  /// باز کردن یک منو و گرفتن درخت کاملش.
  ///
  /// همان درختِ بارگذاری‌شده دوباره خوانده نمی‌شود؛ [force] (دکمهٔ تازه‌کردن،
  /// pull-to-refresh، تلاش دوباره) همیشه از سرور می‌خواند.
  ///
  /// درخت منوی **دیگر** همان لحظه پاک می‌شود: آیتم‌های منوی کهنه نباید زیر
  /// نام منوی تازه دیده شوند. در تازه‌سازی همان منو، درخت قبلی می‌ماند تا اگر
  /// درخواست شکست خورد محتوا خالی نشود.
  Future<bool> openMenu(String id, {bool force = false}) async {
    final hasTree = state.menu?.id == id;
    if (!force && hasTree && state.menuFailure == null) {
      state = _with(menuId: id, itemId: '');
      return true;
    }
    final request = ++_menuEpoch;
    state = _with(
      menuId: id,
      itemId: '',
      menuLoading: true,
      clearMenu: !hasTree,
    );
    try {
      final menu = await ref.read(menuRepositoryProvider).detail(id);
      if (!ref.mounted || request != _menuEpoch) {
        return false;
      }
      state = _with(menu: menu, menuLoading: false);
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _menuEpoch) {
        return false;
      }
      state = _with(menuLoading: false, menuFailure: failure);
      return false;
    }
  }

  /// باز کردن یک آیتم (از صفحهٔ منو یا دیپ‌لینک).
  ///
  /// اگر همان منو از قبل در state است، درخواست دوم زده نمی‌شود؛ وگرنه درخت
  /// با [MenuRepository.itemDetail] خوانده می‌شود. `false` یعنی درخواست
  /// شکست خورد **یا** آیتم در منو نبود — صفحه با [MenuBrowseState.item] و
  /// [MenuBrowseState.menuFailure] این دو را از هم جدا می‌کند.
  Future<bool> openItem(String menuId, String itemId) =>
      _loadItem(menuId, itemId, force: false);

  /// تلاش دوباره برای همان منو/آیتم باز. برخلاف [openItem] همیشه از سرور
  /// می‌خواند تا «آیتم پیدا نشد» بعد از تغییر منو هم قابل بازبینی باشد.
  Future<bool> reload() {
    final id = state.menuId;
    if (id.isEmpty) {
      return Future<bool>.value(false);
    }
    final itemId = state.itemId;
    if (itemId.isEmpty) {
      return openMenu(id, force: true);
    }
    return _loadItem(id, itemId, force: true);
  }

  Future<bool> _loadItem(
    String menuId,
    String itemId, {
    required bool force,
  }) async {
    if (!force && state.menu?.id == menuId && state.menuFailure == null) {
      state = _with(itemId: itemId);
      return state.item != null;
    }
    final request = ++_menuEpoch;
    state = _with(
      menuId: menuId,
      itemId: itemId,
      menuLoading: true,
      clearMenu: true,
    );
    try {
      final result = await ref
          .read(menuRepositoryProvider)
          .itemDetail(menuId, itemId);
      if (!ref.mounted || request != _menuEpoch) {
        return false;
      }
      state = _with(menu: result.menu, menuLoading: false);
      return result.item != null;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _menuEpoch) {
        return false;
      }
      state = _with(menuLoading: false, menuFailure: failure);
      return false;
    }
  }

  /// بستن بنر خطای منو/آیتم بدون درخواست تازه.
  void clearMenuFailure() {
    state = _with();
  }

  /// جایگزینی درخت با نسخهٔ تازهٔ سرور، بدون درخواست.
  ///
  /// بعد از انتشار ویرایش آیتم صدا زده می‌شود: پاسخ `POST /item/update` کل
  /// درخت تازه است و صفحه‌های آیتم/منو نباید مقدار قبل از ویرایش را نشان دهند.
  /// `_menuEpoch` هم جلو می‌رود تا پاسخ دیررس درخواست قدیمی روی این درخت
  /// ننشیند.
  void adoptMenu(MenuDetail menu) {
    _menuEpoch += 1;
    state = _with(menuId: menu.id, menu: menu, menuLoading: false);
  }

  /// نگه‌داشتن فیلدهای فعلی و تغییر فقط همان‌هایی که داده شده‌اند.
  ///
  /// مثل `ManualOrderController._with`: خطاها بدون «حفظ مقدار» هستند؛ برای
  /// نگه‌داشتن، صریحاً همان مقدار را بدهید.
  MenuBrowseState _with({
    List<MenuSummary>? menus,
    bool? menusLoading,
    bool? menusLoaded,
    ApiFailure? menusFailure,
    String? menuId,
    MenuDetail? menu,
    bool clearMenu = false,
    bool? menuLoading,
    ApiFailure? menuFailure,
    String? itemId,
  }) {
    return MenuBrowseState(
      menus: menus ?? state.menus,
      menusLoading: menusLoading ?? state.menusLoading,
      menusLoaded: menusLoaded ?? state.menusLoaded,
      menusFailure: menusFailure,
      menuId: menuId ?? state.menuId,
      menu: clearMenu ? null : (menu ?? state.menu),
      menuLoading: menuLoading ?? state.menuLoading,
      menuFailure: menuFailure,
      itemId: itemId ?? state.itemId,
    );
  }
}

/// آیا درخت مرور برای [menuId] از [cached] جلوتر است؟
///
/// هر نوشتن درخت مرور را با [MenuBrowseController.adoptMenu] جایگزین می‌کند؛
/// کنترلرهایی که درخت را برای فرم کش می‌کنند با همین مقایسه می‌فهمند کششان
/// کهنه است و باید دوباره از سرور بخوانند. اگر درخت مرور برای این منو
/// بارگذاری نشده باشد چیزی برای مقایسه نیست و کش کهنه حساب نمی‌شود.
bool isMenuTreeStale(Ref ref, String menuId, MenuDetail? cached) {
  final browse = ref.read(menuBrowseControllerProvider);
  if (browse.menuId != menuId) {
    return false;
  }
  final tree = browse.menu;
  return tree != null && tree != cached;
}
