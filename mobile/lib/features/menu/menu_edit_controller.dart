import 'package:avyd_mobile/core/menu/menu_edit_draft.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

// ─────────────────────────────────────────────────────────────────────────────
// ویرایش یک آیتم منو (#304) — Draft + Publish.
//
// * پیش‌نویس خالص در `core/menu/menu_edit_draft.dart` است؛ این کنترلر فقط
//   بارگذاری، انتشار، تعارض و خطاها را orchestrate می‌کند.
// * انتشار اول نسخهٔ سرور را می‌خواند: سرور نسخه/updatedAt نمی‌فرستد، پس
//   تعارض با مقایسهٔ فیلدهای قابل ویرایش با نسخهٔ بارگذاری‌شده تشخیص می‌شود.
//   بین این خواندن و نوشتن قفل سروری نیست (DTO نسخه ندارد)؛ این بهترین
//   محافظ موجود است، نه تضمین اتمیک.
// ─────────────────────────────────────────────────────────────────────────────

/// نتیجهٔ یک تلاش انتشار.
enum MenuEditPublishOutcome {
  /// ارسال شد و baseline با پاسخ تازه به‌روز شد.
  published,

  /// سرور از زمان بارگذاری عوض شده؛ هیچ درخواستی فرستاده نشد.
  conflict,

  /// سرور ۴۰۰ با خطاهای فیلد داد؛ زیر همان فیلدها نشان داده می‌شوند.
  invalid,

  /// درخواست رفت و شکست خورد (یا آیتم دیگر نیست)؛ پیش‌نویس دست‌نخورده است.
  failed,

  /// درخواست قبلی در جریان است؛ این یکی فرستاده نشد.
  busy,

  /// تغییری برای فرستادن نیست.
  unchanged,
}

/// وضعیت صفحهٔ ویرایش یک آیتم منو.
class MenuEditState extends Equatable {
  const MenuEditState({
    this.menuId = '',
    this.itemId = '',
    this.item,
    this.draft,
    this.loading = false,
    this.loadFailure,
    this.publishFailure,
  });

  /// نگه‌داشتن مقدار وقتی copyWith آن را نمی‌دهد (فیلدهای nullable).
  static const Object _keep = Object();

  final String menuId;
  final String itemId;

  /// آخرین نسخهٔ شناخته‌شدهٔ سرور؛ بعد از تعارض، نسخهٔ تازه‌ای که خواندیم.
  final MenuItem? item;

  /// پیش‌نویس قابل ویرایش؛ `null` تا وقتی بارگذاری تمام نشود یا آیتم نباشد.
  final MenuEditDraft? draft;

  final bool loading;

  /// شکست خواندن اولیه.
  final ApiFailure? loadFailure;

  /// شکست انتشار که به فیلد مشخصی نمی‌رسد.
  final ApiFailure? publishFailure;

  MenuEditState copyWith({
    String? menuId,
    String? itemId,
    Object? item = _keep,
    Object? draft = _keep,
    bool? loading,
    Object? loadFailure = _keep,
    Object? publishFailure = _keep,
  }) => MenuEditState(
    menuId: menuId ?? this.menuId,
    itemId: itemId ?? this.itemId,
    item: identical(item, _keep) ? this.item : item as MenuItem?,
    draft: identical(draft, _keep) ? this.draft : draft as MenuEditDraft?,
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
    itemId,
    item,
    draft,
    loading,
    loadFailure,
    publishFailure,
  ];
}

final menuEditControllerProvider =
    NotifierProvider<MenuEditController, MenuEditState>(
      MenuEditController.new,
    );

/// بارگذاری/ویرایش/انتشار یک آیتم؛ UI هیچ‌وقت `try/catch` نمی‌بیند.
class MenuEditController extends Notifier<MenuEditState> {
  /// نسل درخواست‌ها؛ باز کردن دوباره یا انتشار تازه پاسخ کهنه را باطل می‌کند.
  int _epoch = 0;

  @override
  MenuEditState build() => const MenuEditState();

  /// باز کردن ویرایشگر یک آیتم؛ همیشه از سرور می‌خواند تا baseline تازه باشد.
  Future<bool> open(String menuId, String itemId) async {
    final request = ++_epoch;
    state = MenuEditState(menuId: menuId, itemId: itemId, loading: true);
    try {
      final result = await ref
          .read(menuRepositoryProvider)
          .itemDetail(menuId, itemId);
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      final item = result.item;
      if (item == null) {
        state = state.copyWith(loading: false);
        return false;
      }
      state = state.copyWith(
        item: item,
        draft: MenuEditDraft.fromItem(item),
        loading: false,
      );
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = state.copyWith(loading: false, loadFailure: failure);
      return false;
    }
  }

  void editPrice(int value) => _edit((draft) => draft.editPrice(value));

  void editDescription(String value) =>
      _edit((draft) => draft.editDescription(value));

  void editAvailable(bool value) =>
      _edit((draft) => draft.editAvailable(value));

  /// دور انداختن تغییرات محلی و بازگشت به نسخهٔ بارگذاری‌شده.
  void revert() {
    final draft = state.draft;
    if (draft == null || draft.publishing) {
      return;
    }
    state = state.copyWith(draft: draft.revert(), publishFailure: null);
  }

  /// پذیرفتن نسخهٔ سروری که هنگام تعارض خوانده شد.
  void reloadFromServer() {
    final item = state.item;
    final draft = state.draft;
    if (item == null || draft == null || draft.publishing) {
      return;
    }
    state = state.copyWith(
      draft: draft.adoptServer(MenuItemEditable.fromItem(item)),
      publishFailure: null,
    );
  }

  void clearPublishFailure() =>
      state = state.copyWith(publishFailure: null);

  /// انتشار: اول نسخهٔ سرور، بعد فقط فیلدهای عوض‌شده.
  Future<MenuEditPublishOutcome> publish() async {
    final draft = state.draft;
    if (draft == null || draft.publishing) {
      return MenuEditPublishOutcome.busy;
    }
    final body = draft.buildUpdateItemBody();
    if (body == null) {
      return MenuEditPublishOutcome.unchanged;
    }

    final request = ++_epoch;
    state = state.copyWith(
      draft: draft.markPublishing(true).clearFieldErrors(),
      publishFailure: null,
    );

    try {
      // بررسی تعارض هم‌زمانی: نسخهٔ فعلی سرور با نسخه‌ای که باز کردیم.
      final fresh = await ref
          .read(menuRepositoryProvider)
          .itemDetail(state.menuId, state.itemId);
      if (!ref.mounted || request != _epoch) {
        return MenuEditPublishOutcome.busy;
      }
      final serverItem = fresh.item;
      if (serverItem == null) {
        // آیتم بین باز کردن و انتشار حذف شده؛ هیچ نوشتنی نمی‌فرستیم.
        state = state.copyWith(
          draft: state.draft?.markPublishing(false),
          publishFailure: const ApiFailure(
            kind: FailureKind.invalidRequest,
            statusCode: 404,
          ),
        );
        return MenuEditPublishOutcome.failed;
      }
      final conflict = classifyMenuEditConflict(
        baseline: draft.baseline,
        server: MenuItemEditable.fromItem(serverItem),
      );
      if (conflict != null) {
        state = state.copyWith(
          item: serverItem,
          draft: state.draft
              ?.markPublishing(false)
              .withConflict(conflict),
        );
        return MenuEditPublishOutcome.conflict;
      }

      final menu = await ref.read(menuRepositoryProvider).updateItem(body);
      if (!ref.mounted || request != _epoch) {
        return MenuEditPublishOutcome.busy;
      }
      final updated = menu.itemById(state.itemId);
      final server = MenuItemEditable.fromItem(updated ?? serverItem);
      state = state.copyWith(
        item: updated ?? serverItem,
        // فقط فیلدهای ارسال‌شده محلی می‌مانند؛ بقیه از سرور تازه می‌آیند
        // تا ویرایش هم‌زمان وب به تغییر فانتوم تبدیل نشود.
        draft: state.draft?.markPublishing(false).rebase(server, body),
      );
      // صفحه‌های زیر این مسیر (آیتم و منو) نباید مقدار قدیمی را نشان دهند.
      ref.read(menuBrowseControllerProvider.notifier).adoptMenu(menu);
      return MenuEditPublishOutcome.published;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return MenuEditPublishOutcome.busy;
      }
      final errors = mapItemUpdateFieldErrors(failure.fieldErrors);
      state = state.copyWith(
        draft: state.draft?.markPublishing(false).withFieldErrors(errors),
        publishFailure: errors.isEmpty ? failure : null,
      );
      return errors.isEmpty
          ? MenuEditPublishOutcome.failed
          : MenuEditPublishOutcome.invalid;
    } catch (_) {
      // خطای غیر HTTP (StateError از requireData یا FormatException از
      // بدنهٔ نامنتظر) هم نباید فرم را برای همیشه در حالت pending نگه دارد.
      if (!ref.mounted || request != _epoch) {
        return MenuEditPublishOutcome.busy;
      }
      state = state.copyWith(
        draft: state.draft?.markPublishing(false),
        publishFailure: const ApiFailure(kind: FailureKind.unknown),
      );
      return MenuEditPublishOutcome.failed;
    }
  }

  void _edit(MenuEditDraft Function(MenuEditDraft draft) change) {
    final draft = state.draft;
    if (draft == null || draft.publishing) {
      return;
    }
    state = state.copyWith(draft: change(draft), publishFailure: null);
  }
}
