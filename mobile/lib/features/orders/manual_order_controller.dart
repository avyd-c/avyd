import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:avyd_mobile/core/orders/orders_repository.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// نتیجهٔ یک تلاش ثبت سفارش دستی.
enum ManualOrderSubmitOutcome {
  /// سفارش ساخته شد و [ManualOrderState.created] پر است.
  success,

  /// اعتبارسنجی کلاینت رد کرد؛ خطاها در [ManualOrderState.validationErrors].
  invalid,

  /// درخواست رفت و شکست خورد؛ فرم دست‌نخورده می‌ماند و دوباره قابل ارسال است.
  failed,

  /// درخواست قبلی هنوز در جریان است؛ این یکی اصلاً فرستاده نشد.
  busy,
}

/// وضعیت صفحهٔ سفارش دستی (#225).
///
/// فقط دادهٔ سرور و وضعیت درخواست‌ها اینجاست؛ مقدار فیلدهای فرم
/// (`TextEditingController`ها و سبد خطوط) در `State` ویجت می‌ماند
/// (`mobile/AGENTS.md` §۳) تا شکست شبکه یا بازگشت از ۴۰۱ چیزی را پاک نکند.
class ManualOrderState extends Equatable {
  const ManualOrderState({
    this.menus = const <MenuSummary>[],
    this.menusLoading = false,
    this.menusLoaded = false,
    this.menusFailure,
    this.menuId = '',
    this.menu,
    this.menuLoading = false,
    this.menuFailure,
    this.submitting = false,
    this.submitFailure,
    this.validationErrors = const <ManualOrderValidationError>[],
    this.created,
  });

  /// منوهای مالک از `GET /menu` (صفحهٔ اول، تا سقف ۱۰۰).
  final List<MenuSummary> menus;
  final bool menusLoading;

  /// حداقل یک پاسخ موفق فهرست آمده (حتی خالی)؛ فریم اول تا آن لحظه
  /// «منویی نیست» نشان نمی‌دهد.
  final bool menusLoaded;
  final ApiFailure? menusFailure;

  final String menuId;
  final MenuDetail? menu;
  final bool menuLoading;
  final ApiFailure? menuFailure;

  final bool submitting;
  final ApiFailure? submitFailure;

  /// خطاهای اعتبارسنجی بدنه از آخرین تلاش ثبت.
  final List<ManualOrderValidationError> validationErrors;

  /// سفارش ساخته‌شده؛ صفحه با دیدنش به جزئیات می‌رود.
  final OrderCreated? created;

  bool get hasMenus => menus.isNotEmpty;
  bool get menuReady => menu != null;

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
    submitting,
    submitFailure,
    validationErrors,
    created,
  ];
}

final manualOrderControllerProvider =
    NotifierProvider<ManualOrderController, ManualOrderState>(
      ManualOrderController.new,
    );

/// بارگذاری منوها/درخت منو و ثبت سفارش دستی.
///
/// قرارداد مثل `OrdersController` و `DebtsController`: متدها نتیجه برمی‌گردانند
/// و علت شکست در state است؛ UI هیچ‌وقت `try/catch` نمی‌بیند.
class ManualOrderController extends Notifier<ManualOrderState> {
  /// سقف یک صفحهٔ فهرست منو؛ فهرست کامل یک کسب‌وکار کوچک در یک صفحه می‌آید.
  static const int menusLimit = 100;

  /// نسل درخواست فهرست؛ پاسخ دیررس روی بارگذاری تازه نمی‌نشیند.
  int _menusEpoch = 0;

  /// نسل درخواست جزئیات منو؛ انتخاب تازه، پاسخ کهنه را باطل می‌کند.
  int _menuEpoch = 0;

  /// نسل درخواست ثبت؛ `reset` آن را جلو می‌برد تا پاسخ دیررس نشست قبلی
  /// `created` را ننشاند و صفحه را به سفارش کهنه نبرد.
  int _submitEpoch = 0;

  @override
  ManualOrderState build() => const ManualOrderState();

  /// شروع تازهٔ صفحه: هیچ خطا یا سفارش ساخته‌شدهٔ صفحهٔ قبل نمی‌ماند.
  ///
  /// فیلدهای فرم در ویجت‌اند و با ساخت دوبارهٔ صفحه خودشان از نو می‌شوند.
  void reset() {
    _menusEpoch += 1;
    _menuEpoch += 1;
    _submitEpoch += 1;
    state = const ManualOrderState();
  }

  /// فهرست منوها و سپس درخت منوی انتخاب‌شده.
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
      final menus = result.items;
      final keep = menus.any((menu) => menu.id == state.menuId);
      final selectedId = keep
          ? state.menuId
          : (menus.isEmpty ? '' : menus.first.id);
      state = _with(
        menus: menus,
        menusLoading: false,
        menusLoaded: true,
        menuId: selectedId,
      );
      if (selectedId.isEmpty) {
        state = _with(clearMenu: true);
        return true;
      }
      if (state.menu?.id == selectedId) {
        return true;
      }
      return await selectMenu(selectedId);
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _menusEpoch) {
        return false;
      }
      state = _with(menusLoading: false, menusFailure: failure);
      return false;
    }
  }

  /// انتخاب یک منو و گرفتن درخت کاملش.
  ///
  /// درخت قبلی همان لحظه پاک می‌شود: آیتم‌های منوی کهنه نباید با `menuId`
  /// تازه به سرور بروند.
  Future<bool> selectMenu(String id) async {
    final request = ++_menuEpoch;
    state = _with(menuId: id, menuLoading: true, clearMenu: true);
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

  /// تلاش دوباره برای همان منوی انتخاب‌شده.
  Future<bool> reloadMenu() => state.menuId.isEmpty
      ? Future<bool>.value(false)
      : selectMenu(state.menuId);

  /// ثبت سفارش.
  ///
  /// * گارد دوبار-ارسال: تا وقتی [ManualOrderState.submitting] است، فراخوانی
  ///   دوم [ManualOrderSubmitOutcome.busy] برمی‌گرداند و درخواستی نمی‌رود.
  /// * ورودی نامعتبر هیچ درخواستی نمی‌فرستد؛ خطاها در state می‌نشینند تا UI
  ///   زیر همان فیلدها نشان دهد.
  /// * شکست شبکه فرم را دست نمی‌زند (فیلدها در ویجت‌اند)، پس تلاش دوباره با
  ///   همان ورودی ممکن است.
  Future<ManualOrderSubmitOutcome> submit(ManualOrderInput input) async {
    if (state.submitting) {
      return ManualOrderSubmitOutcome.busy;
    }
    final built = buildManualOrderBody(input);
    if (!built.isValid) {
      state = _with(validationErrors: built.errors);
      return ManualOrderSubmitOutcome.invalid;
    }
    final epoch = _submitEpoch;
    state = _with(
      submitting: true,
      validationErrors: const <ManualOrderValidationError>[],
    );
    try {
      final created = await ref
          .read(ordersRepositoryProvider)
          .createManualOrder(built.body!);
      // پاسخ نشست قبلی (بعد از reset) نه در state می‌نشیند نه ناوبری می‌سازد.
      if (!ref.mounted || epoch != _submitEpoch) {
        return ManualOrderSubmitOutcome.failed;
      }
      state = _with(submitting: false, created: created);
      return ManualOrderSubmitOutcome.success;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || epoch != _submitEpoch) {
        return ManualOrderSubmitOutcome.failed;
      }
      state = _with(submitting: false, submitFailure: failure);
      return ManualOrderSubmitOutcome.failed;
    }
  }

  void clearSubmitFailure() {
    state = _with();
  }

  /// بعد از ویرایش فرم: خطاهای تلاش قبلی نباید زیر فیلد عوض‌شده بمانند.
  void clearValidationErrors() {
    if (state.validationErrors.isEmpty) {
      return;
    }
    state = _with(validationErrors: const <ManualOrderValidationError>[]);
  }

  /// نگه‌داشتن فیلدهای فعلی و تغییر فقط همان‌هایی که داده شده‌اند.
  ///
  /// مثل `OrdersController._with`: خطاها بدون «حفظ مقدار» هستند؛ برای
  /// نگه‌داشتن، صریحاً همان مقدار را بدهید. `created` برعکس با `clearCreated`
  /// پاک می‌شود تا `clearSubmitFailure` سفارش ساخته‌شده را از دست ندهد.
  ManualOrderState _with({
    List<MenuSummary>? menus,
    bool? menusLoading,
    bool? menusLoaded,
    ApiFailure? menusFailure,
    String? menuId,
    MenuDetail? menu,
    bool clearMenu = false,
    bool? menuLoading,
    ApiFailure? menuFailure,
    bool? submitting,
    ApiFailure? submitFailure,
    List<ManualOrderValidationError>? validationErrors,
    OrderCreated? created,
    bool clearCreated = false,
  }) {
    return ManualOrderState(
      menus: menus ?? state.menus,
      menusLoading: menusLoading ?? state.menusLoading,
      menusLoaded: menusLoaded ?? state.menusLoaded,
      menusFailure: menusFailure,
      menuId: menuId ?? state.menuId,
      menu: clearMenu ? null : (menu ?? state.menu),
      menuLoading: menuLoading ?? state.menuLoading,
      menuFailure: menuFailure,
      submitting: submitting ?? state.submitting,
      submitFailure: submitFailure,
      validationErrors: validationErrors ?? state.validationErrors,
      created: clearCreated ? null : (created ?? state.created),
    );
  }
}
