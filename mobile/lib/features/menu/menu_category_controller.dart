import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

// ─────────────────────────────────────────────────────────────────────────────
// مدیریت دسته‌های منو (#305) — Draft + Publish برای نام، حذف با تأیید.
//
// * ساخت و تغییر نام از یک پیش‌نویس (`MenuCategoryDraft`) می‌آیند: تغییر
//   محلی می‌ماند، «منتشرنشده» علامت می‌خورد و فقط با انتشار به سرور می‌رود.
// * حذف پیش‌نویس ندارد (رکورد را از بین می‌برد)، ولی UI قبلش تأیید می‌گیرد و
//   این کنترلر تا تمام‌شدن درخواست همان ردیف را قفل می‌کند.
// * هر پاسخ نوشتن کل درخت منوی تازه است؛ همان در `adoptMenu` می‌نشیند.
// ─────────────────────────────────────────────────────────────────────────────

/// نتیجهٔ انتشار پیش‌نویس دسته.
enum MenuCategoryOutcome {
  published,
  invalid,
  invalidFields,
  failed,
  busy,
  unchanged,
}

/// وضعیت صفحهٔ مدیریت دسته‌ها.
class MenuCategoriesState extends Equatable {
  const MenuCategoriesState({
    this.menuId = '',
    this.menu,
    this.draft,
    this.loading = false,
    this.loadFailure,
    this.publishFailure,
    this.deletingId,
  });

  /// نگه‌داشتن مقدار وقتی copyWith آن را نمی‌دهد (فیلدهای nullable).
  static const Object _keep = Object();

  final String menuId;

  /// درخت منوی بارگذاری‌شده؛ فهرست دسته‌ها از همین است.
  final MenuDetail? menu;

  /// پیش‌نویس فعال: ساخت (شناسهٔ خالی) یا تغییر نام.
  final MenuCategoryDraft? draft;

  final bool loading;

  /// شکست خواندن اولیه.
  final ApiFailure? loadFailure;

  /// شکست انتشار/حذف که به فیلد مشخصی نمی‌رسد.
  final ApiFailure? publishFailure;

  /// شناسهٔ دسته‌ای که حذفش در جریان است؛ دکمه‌های همان ردیف قفل می‌شوند.
  final String? deletingId;

  MenuCategoriesState copyWith({
    String? menuId,
    Object? menu = _keep,
    Object? draft = _keep,
    bool? loading,
    Object? loadFailure = _keep,
    Object? publishFailure = _keep,
    Object? deletingId = _keep,
  }) => MenuCategoriesState(
    menuId: menuId ?? this.menuId,
    menu: identical(menu, _keep) ? this.menu : menu as MenuDetail?,
    draft: identical(draft, _keep) ? this.draft : draft as MenuCategoryDraft?,
    loading: loading ?? this.loading,
    loadFailure: identical(loadFailure, _keep)
        ? this.loadFailure
        : loadFailure as ApiFailure?,
    publishFailure: identical(publishFailure, _keep)
        ? this.publishFailure
        : publishFailure as ApiFailure?,
    deletingId: identical(deletingId, _keep)
        ? this.deletingId
        : deletingId as String?,
  );

  @override
  List<Object?> get props => <Object?>[
    menuId,
    menu,
    draft,
    loading,
    loadFailure,
    publishFailure,
    deletingId,
  ];
}

final menuCategoriesControllerProvider =
    NotifierProvider<MenuCategoriesController, MenuCategoriesState>(
      MenuCategoriesController.new,
    );

/// فهرست/ساخت/تغییر نام/حذف دسته‌ها؛ UI هیچ‌وقت `try/catch` نمی‌بیند.
class MenuCategoriesController extends Notifier<MenuCategoriesState> {
  /// نسل درخواست‌ها؛ باز کردن دوباره یا نوشتن تازه پاسخ کهنه را باطل می‌کند.
  int _epoch = 0;

  @override
  MenuCategoriesState build() => const MenuCategoriesState();

  /// باز کردن مدیریت دسته‌های یک منو.
  ///
  /// اگر همان منو با پیش‌نویس **تمیز** در state باشد و درخت مرور هم عوض نشده
  /// باشد دوباره نمی‌خواند؛ [force]، درخت کهنه ([isMenuTreeStale]) و
  /// پیش‌نویسِ دارای تغییر همیشه از سرور می‌خوانند.
  ///
  /// وسط انتشار یا حذف دوباره خواندن ممنوع است: state جایگزین می‌شود و پاسخ
  /// درخواست قبلی با نسل کهنه دور ریخته می‌شد.
  Future<bool> open(String menuId, {bool force = false}) async {
    if ((state.draft?.publishing ?? false) || state.deletingId != null) {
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
    final request = ++_epoch;
    final previousMenu = state.menuId == menuId ? state.menu : null;
    final previousDraft = state.menuId == menuId ? state.draft : null;
    state = MenuCategoriesState(menuId: menuId, loading: true);
    try {
      final menu = await ref.read(menuRepositoryProvider).detail(menuId);
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = MenuCategoriesState(
        menuId: menuId,
        menu: menu,
        // تازه‌سازی همان منو (pull-to-refresh) پیش‌نویس نیمه‌کاره را نمی‌ریزد؛
        // پیش‌نویس تمیز با درخت تازه از نو ساخته می‌شود.
        draft: previousDraft != null && previousDraft.hasChanges
            ? previousDraft
            : MenuCategoryDraft.create(),
      );
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      // شکست تازه‌سازی محتوای قبلی و پیش‌نویس را نمی‌ریزد؛ فقط خطا را
      // اضافه می‌کند تا بنر بالای همان فهرست دیده شود.
      state = MenuCategoriesState(
        menuId: menuId,
        menu: previousMenu,
        draft: previousDraft ?? MenuCategoryDraft.create(),
        loadFailure: failure,
      );
      return false;
    }
  }

  /// فرم ساخت تازه (لغو تغییر نام).
  void startCreate() {
    if (state.deletingId != null) {
      return;
    }
    state = state.copyWith(
      draft: MenuCategoryDraft.create(),
      publishFailure: null,
    );
  }

  /// شروع تغییر نام یک دسته؛ نام فعلی baseline می‌شود.
  void startRename(MenuCategory category) {
    if (state.deletingId != null) {
      return;
    }
    state = state.copyWith(
      draft: MenuCategoryDraft.rename(category),
      publishFailure: null,
    );
  }

  void editName(String value) {
    final draft = state.draft;
    if (draft == null || draft.publishing || state.deletingId != null) {
      return;
    }
    state = state.copyWith(draft: draft.editName(value), publishFailure: null);
  }

  /// بازگرداندن نام به نسخهٔ سرور (یا خالی کردن فرم ساخت).
  void revert() {
    final draft = state.draft;
    if (draft == null || draft.publishing || state.deletingId != null) {
      return;
    }
    state = state.copyWith(draft: draft.revert(), publishFailure: null);
  }

  /// دور انداختن پیش‌نویس بعد از «دور انداختن و خروج».
  ///
  /// فقط pop کافی نیست: state کنترلر می‌ماند و ورود بعدی با early-return
  /// همان پیش‌نویس کهنه را نشان می‌داد در حالی که فیلد فرم خالی است.
  void discardDraft() {
    if ((state.draft?.publishing ?? false) || state.deletingId != null) {
      return;
    }
    state = state.copyWith(
      draft: MenuCategoryDraft.create(),
      publishFailure: null,
    );
  }

  void clearPublishFailure() => state = state.copyWith(publishFailure: null);

  /// انتشار پیش‌نویس: ساخت یا تغییر نام، بسته به حالت.
  Future<MenuCategoryOutcome> publish() async {
    final draft = state.draft;
    if (draft == null || draft.publishing || state.deletingId != null) {
      return MenuCategoryOutcome.busy;
    }
    // فرم دست‌نخورده اول «بدون تغییر» است، نه «ناقص».
    if (!draft.hasChanges) {
      return MenuCategoryOutcome.unchanged;
    }
    if (draft.validate().isNotEmpty) {
      return MenuCategoryOutcome.invalid;
    }
    final createBody = draft.buildCreateCategoryBody(state.menuId);
    final updateBody = draft.buildUpdateCategoryBody();
    if (createBody == null && updateBody == null) {
      return MenuCategoryOutcome.unchanged;
    }

    final request = ++_epoch;
    state = state.copyWith(
      draft: draft.markPublishing(true).clearFieldErrors(),
      publishFailure: null,
    );

    try {
      final menu = updateBody == null
          ? await ref.read(menuRepositoryProvider).createCategory(createBody!)
          : await ref.read(menuRepositoryProvider).updateCategory(updateBody);
      if (!ref.mounted || request != _epoch) {
        return MenuCategoryOutcome.busy;
      }
      state = state.copyWith(menu: menu, draft: MenuCategoryDraft.create());
      ref.read(menuBrowseControllerProvider.notifier).adoptMenu(menu);
      return MenuCategoryOutcome.published;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return MenuCategoryOutcome.busy;
      }
      final errors = mapCategoryFieldErrors(failure.fieldErrors);
      state = state.copyWith(
        draft: state.draft?.markPublishing(false).withFieldErrors(errors),
        publishFailure: errors.isEmpty ? failure : null,
      );
      return errors.isEmpty
          ? MenuCategoryOutcome.failed
          : MenuCategoryOutcome.invalidFields;
    } catch (_) {
      if (!ref.mounted || request != _epoch) {
        return MenuCategoryOutcome.busy;
      }
      state = state.copyWith(
        draft: state.draft?.markPublishing(false),
        publishFailure: const ApiFailure(kind: FailureKind.unknown),
      );
      return MenuCategoryOutcome.failed;
    }
  }

  /// حذف یک دسته (UI قبلش تأیید می‌گیرد)؛ `false` یعنی شکست و علت در state.
  Future<bool> delete(String categoryId) async {
    if (state.deletingId != null || (state.draft?.publishing ?? false)) {
      return false;
    }
    final request = ++_epoch;
    state = state.copyWith(deletingId: categoryId, publishFailure: null);
    try {
      final menu = await ref
          .read(menuRepositoryProvider)
          .deleteCategory(categoryId);
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      final draft = state.draft;
      state = state.copyWith(
        menu: menu,
        deletingId: null,
        // پیش‌نویسِ همان دستهٔ حذف‌شده دیگر معنا ندارد.
        draft: draft != null && draft.categoryId == categoryId
            ? MenuCategoryDraft.create()
            : draft,
      );
      ref.read(menuBrowseControllerProvider.notifier).adoptMenu(menu);
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = state.copyWith(deletingId: null, publishFailure: failure);
      return false;
    } catch (_) {
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = state.copyWith(
        deletingId: null,
        publishFailure: const ApiFailure(kind: FailureKind.unknown),
      );
      return false;
    }
  }
}
