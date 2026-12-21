import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

// ─────────────────────────────────────────────────────────────────────────────
// ساخت یک آیتم منو (#305) — Draft + Publish.
//
// * پیش‌نویس خالص در `core/menu/menu_create_draft.dart` است؛ این کنترلر فقط
//   بارگذاری دسته‌ها، ساخت، خطاها و تازه‌کردن درخت مرور را orchestrate می‌کند.
// * «انتشار» = `POST /item/create`؛ پاسخ کل درخت منوی تازه است و همان در
//   `MenuBrowseController.adoptMenu` می‌نشیند تا صفحه‌های زیر مسیر مقدار
//   قدیمی را نشان ندهند.
// ─────────────────────────────────────────────────────────────────────────────

/// نتیجهٔ یک تلاش انتشار (ساخت).
enum MenuCreateOutcome {
  /// ساخته شد و درخت مرور تازه شد.
  published,

  /// فرم ناقص است؛ بدنهٔ هیچ درخواستی فرستاده نشد.
  invalid,

  /// سرور ۴۰۰ با خطاهای فیلد داد؛ زیر همان فیلدها نشان داده می‌شوند.
  invalidFields,

  /// درخواست رفت و شکست خورد؛ پیش‌نویس دست‌نخورده است.
  failed,

  /// درخواست قبلی در جریان است؛ این یکی فرستاده نشد.
  busy,

  /// چیزی برای فرستادن نیست.
  unchanged,
}

/// وضعیت صفحهٔ ساخت آیتم.
class MenuCreateItemState extends Equatable {
  const MenuCreateItemState({
    this.menuId = '',
    this.menu,
    this.draft,
    this.loading = false,
    this.loadFailure,
    this.publishFailure,
  });

  /// نگه‌داشتن مقدار وقتی copyWith آن را نمی‌دهد (فیلدهای nullable).
  static const Object _keep = Object();

  final String menuId;

  /// درخت منوی بارگذاری‌شده؛ دسته‌های انتخاب‌پذیر از همین می‌آیند.
  final MenuDetail? menu;

  /// پیش‌نویس فرم؛ `null` تا وقتی بارگذاری تمام نشود.
  final MenuItemCreateDraft? draft;

  final bool loading;

  /// شکست خواندن اولیهٔ منو.
  final ApiFailure? loadFailure;

  /// شکست ساخت که به فیلد مشخصی نمی‌رسد.
  final ApiFailure? publishFailure;

  MenuCreateItemState copyWith({
    String? menuId,
    Object? menu = _keep,
    Object? draft = _keep,
    bool? loading,
    Object? loadFailure = _keep,
    Object? publishFailure = _keep,
  }) => MenuCreateItemState(
    menuId: menuId ?? this.menuId,
    menu: identical(menu, _keep) ? this.menu : menu as MenuDetail?,
    draft: identical(draft, _keep) ? this.draft : draft as MenuItemCreateDraft?,
    loading: loading ?? this.loading,
    loadFailure: identical(loadFailure, _keep)
        ? this.loadFailure
        : loadFailure as ApiFailure?,
    publishFailure: identical(publishFailure, _keep)
        ? this.publishFailure
        : publishFailure as ApiFailure?,
  );

  @override
  List<Object?> get props => <Object?>[
    menuId,
    menu,
    draft,
    loading,
    loadFailure,
    publishFailure,
  ];
}

final menuCreateControllerProvider =
    NotifierProvider<MenuCreateController, MenuCreateItemState>(
      MenuCreateController.new,
    );

/// بارگذاری دسته‌ها و ساخت یک آیتم؛ UI هیچ‌وقت `try/catch` نمی‌بیند.
class MenuCreateController extends Notifier<MenuCreateItemState> {
  /// نسل درخواست‌ها؛ باز کردن دوباره یا ساخت تازه پاسخ کهنه را باطل می‌کند.
  int _epoch = 0;

  @override
  MenuCreateItemState build() => const MenuCreateItemState();

  /// باز کردن فرم برای یک منو.
  ///
  /// اگر همان منو از قبل با پیش‌نویس **تمیز** در state باشد و درخت مرور هم
  /// عوض نشده باشد دوباره نمی‌خواند؛ [force] (تلاش دوباره، بازگشت از صفحهٔ
  /// دسته‌ها)، درخت کهنه ([isMenuTreeStale]) و پیش‌نویسِ دارای تغییر همیشه از
  /// سرور می‌خوانند. پیش‌نویسِ دارای تغییر روی خواندن دوباره می‌ماند تا کار
  /// نیمه‌کاره دور ریخته نشود؛ فقط انتخاب دسته اگر حذف شده باشد جابه‌جا می‌شود.
  Future<bool> open(String menuId, {bool force = false}) async {
    if (state.draft?.publishing ?? false) {
      return false;
    }
    if (!force &&
        state.menuId == menuId &&
        state.menu != null &&
        state.draft != null &&
        !state.draft!.hasChanges &&
        state.loadFailure == null &&
        !isMenuTreeStale(ref, menuId, state.menu)) {
      return true;
    }
    final previousMenu = state.menuId == menuId ? state.menu : null;
    final previousDraft = state.menuId == menuId ? state.draft : null;
    final request = ++_epoch;
    state = MenuCreateItemState(menuId: menuId, loading: true);
    try {
      final menu = await ref.read(menuRepositoryProvider).detail(menuId);
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      final fallbackCategoryId = menu.categories.isEmpty
          ? ''
          : menu.categories.first.id;
      final keptDraft = previousDraft != null && previousDraft.hasChanges;
      state = MenuCreateItemState(
        menuId: menuId,
        menu: menu,
        draft: keptDraft
            ? previousDraft.copyWith(
                categoryId:
                    menu.categories.any(
                      (category) => category.id == previousDraft.categoryId,
                    )
                    ? previousDraft.categoryId
                    : fallbackCategoryId,
              )
            : MenuItemCreateDraft(categoryId: fallbackCategoryId),
      );
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      // شکست تازه‌سازی پیش‌نویس دارای تغییر و منوی قبلی را نمی‌ریزد؛ فقط
      // خطا را اضافه می‌کند تا بنر بالای همان فرم دیده شود.
      state = MenuCreateItemState(
        menuId: menuId,
        menu: previousMenu,
        draft: previousDraft,
        loading: false,
        loadFailure: failure,
      );
      return false;
    }
  }

  void editCategory(String value) =>
      _edit((draft) => draft.editCategory(value));

  void editName(String value) => _edit((draft) => draft.editName(value));

  void editPrice(int? value) => _edit((draft) => draft.editPrice(value));

  void editDescription(String value) =>
      _edit((draft) => draft.editDescription(value));

  void editAvailable(bool value) =>
      _edit((draft) => draft.editAvailable(value));

  /// پاک کردن فرم و خطاها؛ دستهٔ انتخابی می‌ماند.
  void revert() {
    final draft = state.draft;
    if (draft == null || draft.publishing) {
      return;
    }
    state = state.copyWith(draft: draft.revert(), publishFailure: null);
  }

  /// دور انداختن پیش‌نویس بعد از «دور انداختن و خروج».
  ///
  /// فقط pop کافی نیست: state کنترلر می‌ماند و ورود بعدی با early-return
  /// همان پیش‌نویس کهنه را نشان می‌داد در حالی که فیلدهای فرم خالی‌اند.
  void discardDraft() {
    final draft = state.draft;
    if (draft == null || draft.publishing) {
      return;
    }
    state = state.copyWith(draft: draft.revert(), publishFailure: null);
  }

  void clearPublishFailure() => state = state.copyWith(publishFailure: null);

  /// انتشار: اعتبارسنجی محلی، بعد `POST /item/create` با بدنهٔ براکتی.
  Future<MenuCreateOutcome> publish() async {
    final draft = state.draft;
    if (draft == null || draft.publishing) {
      return MenuCreateOutcome.busy;
    }
    // فرم دست‌نخورده اول «بدون تغییر» است، نه «ناقص»: دکمه هم غیرفعال است.
    if (!draft.hasChanges) {
      return MenuCreateOutcome.unchanged;
    }
    if (draft.validate().isNotEmpty) {
      return MenuCreateOutcome.invalid;
    }
    final body = draft.buildCreateItemBody();
    if (body == null) {
      return MenuCreateOutcome.unchanged;
    }

    final request = ++_epoch;
    state = state.copyWith(
      draft: draft.markPublishing(true).clearFieldErrors(),
      publishFailure: null,
    );

    try {
      final menu = await ref.read(menuRepositoryProvider).createItem(body);
      if (!ref.mounted || request != _epoch) {
        return MenuCreateOutcome.busy;
      }
      // دستهٔ ساخته‌شده هنوز در درخت است؟ اگر نه، اولین دسته انتخاب شود تا
      // فرم بعدی به دستهٔ ناموجود اشاره نکند.
      final categoryId =
          menu.categories.any((category) => category.id == body.categoryId)
          ? body.categoryId
          : (menu.categories.isEmpty ? '' : menu.categories.first.id);
      state = state.copyWith(
        menu: menu,
        draft: MenuItemCreateDraft(categoryId: categoryId),
      );
      ref.read(menuBrowseControllerProvider.notifier).adoptMenu(menu);
      return MenuCreateOutcome.published;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return MenuCreateOutcome.busy;
      }
      final errors = mapItemCreateFieldErrors(failure.fieldErrors);
      state = state.copyWith(
        draft: state.draft?.markPublishing(false).withFieldErrors(errors),
        publishFailure: errors.isEmpty ? failure : null,
      );
      return errors.isEmpty
          ? MenuCreateOutcome.failed
          : MenuCreateOutcome.invalidFields;
    } catch (_) {
      // خطای غیر HTTP (StateError از requireData یا FormatException از بدنهٔ
      // نامنتظر) هم نباید فرم را برای همیشه در حالت pending نگه دارد.
      if (!ref.mounted || request != _epoch) {
        return MenuCreateOutcome.busy;
      }
      state = state.copyWith(
        draft: state.draft?.markPublishing(false),
        publishFailure: const ApiFailure(kind: FailureKind.unknown),
      );
      return MenuCreateOutcome.failed;
    }
  }

  void _edit(MenuItemCreateDraft Function(MenuItemCreateDraft draft) change) {
    final draft = state.draft;
    if (draft == null || draft.publishing) {
      return;
    }
    state = state.copyWith(draft: change(draft), publishFailure: null);
  }
}
