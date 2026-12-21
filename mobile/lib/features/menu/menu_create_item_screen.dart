import 'dart:async';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_edit_draft.dart'
    show menuEditFormErrorKey, parseMenuPrice;
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/core/validation/normalizing_digit_formatter.dart';
import 'package:avyd_mobile/features/menu/menu_create_controller.dart';
import 'package:avyd_mobile/features/menu/widgets/menu_feedback.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

// ─────────────────────────────────────────────────────────────────────────────
// ساخت یک آیتم منو (#305) — Draft + Publish.
//
// فرم محلی است (`mobile/AGENTS.md` §۳)؛ پیش‌نویس/بدنه/اعتبارسنجی در
// `core/menu/menu_create_draft.dart` و orchestration در
// `menu_create_controller.dart` است. این فایل فقط نشان می‌دهد: انتخاب دسته،
// نام/قیمت/توضیحات/موجودی، نشان «منتشرنشده»، خطاهای فیلد و دکمه‌های
// ساخت/بازگردانی. بدون آپلود تصویر.
// ─────────────────────────────────────────────────────────────────────────────

class MenuCreateItemScreen extends ConsumerStatefulWidget {
  const MenuCreateItemScreen({required this.menuId, super.key});

  final String menuId;

  @override
  ConsumerState<MenuCreateItemScreen> createState() =>
      _MenuCreateItemScreenState();
}

class _MenuCreateItemScreenState extends ConsumerState<MenuCreateItemScreen> {
  final TextEditingController _name = TextEditingController();
  final TextEditingController _price = TextEditingController();
  final TextEditingController _description = TextEditingController();

  /// متن قیمت قابل تجزیه است؛ با هر کلید به‌روز می‌شود تا دکمهٔ ساخت و
  /// پیام خطا همان لحظه درست باشند.
  bool _priceValid = true;

  /// خطاهای اعتبارسنجی محلی فقط بعد از اولین تلاش ساخت نشان داده می‌شوند.
  bool _showValidation = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_open());
    });
  }

  @override
  void dispose() {
    _name.dispose();
    _price.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<bool> _open({bool force = false}) => ref
      .read(menuCreateControllerProvider.notifier)
      .open(widget.menuId, force: force);

  /// فرم را با مقدارهای پیش‌نویس یکی می‌کند.
  ///
  /// فقط وقتی می‌نویسد که مقدار بیرونی (بارگذاری، بازگردانی) با متن فعلی
  /// فرق دارد؛ وگرنه تایپ کاربر وسط ویرایش بازنویسی می‌شد. تا وقتی متن قیمت
  /// نامعتبر است قیمت بازنویسی نمی‌شود تا خطا پنهان نشود.
  void _syncFields(MenuItemCreateDraft draft) {
    if (_name.text != draft.name) {
      _name.value = TextEditingValue(
        text: draft.name,
        selection: TextSelection.collapsed(offset: draft.name.length),
      );
    }
    final price = draft.price;
    if (_priceValid) {
      final current = parseMenuPrice(_price.text);
      // متن تجزیه‌نشدنی با پیش‌نویس خالی هم باید پاک شود؛ وگرنه بعد از
      // بازگردانی، فیلد متن قدیمی («abc») را نگه می‌دارد و خطا را پنهان می‌کند.
      final stale =
          current != price || (price == null && _price.text.trim().isNotEmpty);
      if (stale) {
        final text = price?.toString() ?? '';
        _price.value = TextEditingValue(
          text: text,
          selection: TextSelection.collapsed(offset: text.length),
        );
      }
    }
    if (_description.text != draft.description) {
      _description.value = TextEditingValue(
        text: draft.description,
        selection: TextSelection.collapsed(offset: draft.description.length),
      );
    }
  }

  void _onPriceChanged(String raw) {
    final parsed = parseMenuPrice(raw);
    setState(() => _priceValid = raw.trim().isEmpty || parsed != null);
    ref.read(menuCreateControllerProvider.notifier).editPrice(parsed);
  }

  void _revert() {
    setState(() {
      _priceValid = true;
      _showValidation = false;
    });
    ref.read(menuCreateControllerProvider.notifier).revert();
  }

  /// خروج با تغییرات منتشرنشده: تأیید بگیر، وگرنه همان‌جا بمان.
  Future<void> _confirmLeave() async {
    final discard = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        final l10n = AppLocalizations.of(dialogContext);
        return AlertDialog(
          title: Text(l10n.menuEditLeaveTitle),
          content: Text(l10n.menuEditLeaveBody),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: Text(l10n.menuEditLeaveStay),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: Text(l10n.menuEditLeaveDiscard),
            ),
          ],
        );
      },
    );
    if (discard == true && mounted) {
      // پیش‌نویس در کنترلر می‌ماند؛ ورود بعدی نباید آن را ببیند.
      ref.read(menuCreateControllerProvider.notifier).discardDraft();
      Navigator.of(context).pop();
    }
  }

  Future<void> _openCategories() async {
    await context.push(AppRoutes.menuCategories(widget.menuId));
    if (mounted) {
      unawaited(_open(force: true));
    }
  }

  Future<void> _publish() async {
    setState(() => _showValidation = true);
    final outcome = await ref
        .read(menuCreateControllerProvider.notifier)
        .publish();
    if (!mounted) {
      return;
    }
    final l10n = AppLocalizations.of(context);
    switch (outcome) {
      case MenuCreateOutcome.published:
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(l10n.menuItemCreateCreated)));
        context.pop();
      case MenuCreateOutcome.unchanged:
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(l10n.menuEditNoChanges)));
      case MenuCreateOutcome.invalid:
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(content: Text(l10n.menuItemCreateInvalidForm)),
          );
      case MenuCreateOutcome.invalidFields:
      case MenuCreateOutcome.failed:
      case MenuCreateOutcome.busy:
        // وضعیت در همان صفحه (خطای فیلد/بنر) دیده می‌شود.
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(menuCreateControllerProvider);
    final sameRequest = state.menuId == widget.menuId;
    final menu = sameRequest ? state.menu : null;
    final draft = sameRequest ? state.draft : null;
    final failure = sameRequest ? state.loadFailure : null;

    ref.listen<MenuCreateItemState>(menuCreateControllerProvider, (
      previous,
      next,
    ) {
      if (next.menuId != widget.menuId) {
        return;
      }
      final nextDraft = next.draft;
      if (nextDraft != null) {
        _syncFields(nextDraft);
      }
    });

    return PopScope(
      canPop: draft == null || !draft.hasChanges,
      onPopInvokedWithResult: (didPop, result) {
        // وسط ساخت خروج پیشنهاد نمی‌شود؛ درخواست باید تمام شود.
        if (!didPop && draft != null && !draft.publishing) {
          unawaited(_confirmLeave());
        }
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(
            menu == null
                ? l10n.menuItemCreateTitle
                : l10n.menuItemCreateTitleNamed(menu.name),
          ),
        ),
        body: SafeArea(
          child: Builder(
            builder: (context) {
              if (draft != null && menu != null) {
                return _buildForm(l10n, state, menu, draft);
              }
              if (failure != null) {
                return MenuNotice(
                  icon: Icons.cloud_off_outlined,
                  title: l10n.menuItemCreateLoadFailed,
                  body: localizeFailure(l10n, failure),
                  onRetry: () => unawaited(_open()),
                );
              }
              return Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    const CircularProgressIndicator(),
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      l10n.menuItemCreateLoading,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: AppColors.textMutedFor(
                          Theme.of(context).brightness,
                        ),
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _buildForm(
    AppLocalizations l10n,
    MenuCreateItemState state,
    MenuDetail menu,
    MenuItemCreateDraft draft,
  ) {
    final controller = ref.read(menuCreateControllerProvider.notifier);
    final theme = Theme.of(context);
    final busy = draft.publishing;
    final canPublish = draft.hasChanges && !busy && _priceValid;
    final clientErrors = _showValidation
        ? draft.validate()
        : const <String, String>{};
    final formError = draft.fieldErrors[menuEditFormErrorKey];
    // شکست تازه‌سازی هم با فرم قبلی می‌ماند؛ هر دو خطا باید دیده شوند.
    final failure = state.loadFailure ?? state.publishFailure;

    if (menu.categories.isEmpty) {
      return ListView(
        padding: const EdgeInsets.all(AppSpacing.lg),
        children: <Widget>[
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Icon(
                    Icons.category_outlined,
                    size: 40,
                    color: AppColors.brandTextFor(theme.brightness),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  Text(
                    l10n.menuItemCreateNoCategories,
                    textAlign: TextAlign.center,
                    style: theme.textTheme.titleSmall,
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    l10n.menuItemCreateNoCategoriesBody,
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: AppColors.textMutedFor(theme.brightness),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  FilledButton.tonalIcon(
                    onPressed: () => unawaited(_openCategories()),
                    icon: const Icon(Icons.category_outlined, size: 18),
                    label: Text(l10n.menuCategoryManageAction),
                  ),
                ],
              ),
            ),
          ),
        ],
      );
    }

    return ListView(
      padding: const EdgeInsets.all(AppSpacing.lg),
      children: <Widget>[
        if (failure != null) ...<Widget>[
          MenuErrorBanner(
            message: localizeFailure(l10n, failure),
            margin: EdgeInsets.zero,
            onRetry: state.loadFailure != null
                ? () => unawaited(_open(force: true))
                : () => unawaited(_publish()),
            onClose: state.publishFailure == null
                ? null
                : controller.clearPublishFailure,
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
        Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                DropdownButtonFormField<String>(
                  initialValue: draft.categoryId.isEmpty
                      ? null
                      : draft.categoryId,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: l10n.menuItemCreateCategoryLabel,
                    prefixIcon: const Icon(Icons.category_outlined),
                    errorText: _errorFor(
                      l10n,
                      draft,
                      clientErrors,
                      MenuItemCreateField.category,
                    ),
                  ),
                  items: <DropdownMenuItem<String>>[
                    for (final category in menu.categories)
                      DropdownMenuItem<String>(
                        value: category.id,
                        child: Text(
                          category.name.isEmpty ? '—' : category.name,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: busy
                      ? null
                      : (value) {
                          if (value != null) {
                            controller.editCategory(value);
                          }
                        },
                ),
                const SizedBox(height: AppSpacing.md),
                TextField(
                  controller: _name,
                  enabled: !busy,
                  maxLength: menuItemNameMaxLength,
                  decoration: InputDecoration(
                    labelText: l10n.menuItemCreateNameLabel,
                    hintText: l10n.menuItemCreateNameHint,
                    prefixIcon: const Icon(Icons.restaurant_outlined),
                    errorText: _errorFor(
                      l10n,
                      draft,
                      clientErrors,
                      MenuItemCreateField.name,
                    ),
                  ),
                  onChanged: controller.editName,
                ),
                const SizedBox(height: AppSpacing.sm),
                TextField(
                  controller: _price,
                  enabled: !busy,
                  keyboardType: TextInputType.number,
                  textDirection: TextDirection.ltr,
                  textAlign: TextAlign.left,
                  inputFormatters: <TextInputFormatter>[
                    NormalizingDigitFormatter(
                      maxLength: 10,
                      normalize: normalizeNumericInput,
                      // پول را نبرید: ۱۲ رقم بریده‌شده یک قیمت معتبرِ اشتباه
                      // می‌سازد؛ ورودی بیش از سقف رد شود و خطا نشان داده شود.
                      truncate: false,
                      // قیمت عدد صحیح است؛ ۱۲.۵ نباید بی‌صدا ۱۲۵ شود.
                      rejectDecimalSeparator: true,
                    ),
                  ],
                  decoration: InputDecoration(
                    labelText: l10n.menuEditPriceLabel,
                    hintText: l10n.menuEditPriceHint,
                    prefixIcon: const Icon(Icons.payments_outlined),
                    errorText: !_priceValid
                        ? l10n.menuEditErrorPrice
                        : _errorFor(
                            l10n,
                            draft,
                            clientErrors,
                            MenuItemCreateField.price,
                          ),
                  ),
                  onChanged: _onPriceChanged,
                ),
                const SizedBox(height: AppSpacing.md),
                TextField(
                  controller: _description,
                  enabled: !busy,
                  minLines: 2,
                  maxLines: 5,
                  maxLength: menuItemDescriptionMaxLength,
                  keyboardType: TextInputType.multiline,
                  textInputAction: TextInputAction.newline,
                  decoration: InputDecoration(
                    labelText: l10n.menuEditDescriptionLabel,
                    alignLabelWithHint: true,
                    prefixIcon: const Icon(Icons.notes_outlined),
                    errorText: _errorFor(
                      l10n,
                      draft,
                      clientErrors,
                      MenuItemCreateField.description,
                    ),
                  ),
                  onChanged: controller.editDescription,
                ),
                const SizedBox(height: AppSpacing.sm),
                SwitchListTile(
                  value: draft.available,
                  onChanged: busy ? null : controller.editAvailable,
                  title: Text(l10n.menuEditAvailableLabel),
                  subtitle: Text(l10n.menuEditAvailableHint),
                  secondary: const Icon(Icons.visibility_outlined),
                  contentPadding: EdgeInsets.zero,
                ),
                if (_errorFor(
                      l10n,
                      draft,
                      clientErrors,
                      MenuItemCreateField.available,
                    )
                    case final String message)
                  Text(
                    message,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: AppColors.dangerFor(theme.brightness),
                    ),
                  ),
                if (formError != null) ...<Widget>[
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    formError.isEmpty ? l10n.menuEditErrorForm : formError,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: AppColors.dangerFor(theme.brightness),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        if (draft.hasChanges) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          MenuDraftBanner(
            title: l10n.menuEditUnpublished,
            body: l10n.menuItemCreateUnpublishedBody,
            lines: <String>[
              if (draft.name.trim().isNotEmpty)
                l10n.menuItemCreateDiffName(draft.name.trim()),
              if (draft.price != null)
                l10n.menuItemCreateDiffPrice(formatToman(draft.price!)),
              if (draft.description.trim().isNotEmpty)
                l10n.menuItemCreateDiffDescription(draft.description.trim()),
              l10n.menuItemCreateDiffAvailable(
                draft.available
                    ? l10n.menuItemAvailable
                    : l10n.menuItemUnavailable,
              ),
            ],
          ),
        ],
        const SizedBox(height: AppSpacing.lg),
        FilledButton.icon(
          onPressed: canPublish ? () => unawaited(_publish()) : null,
          icon: busy
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Icon(Icons.add_circle_outline, size: 20),
          label: Text(
            busy ? l10n.menuItemCreatePublishing : l10n.menuItemCreatePublish,
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        TextButton.icon(
          onPressed: busy || !draft.hasChanges ? null : _revert,
          icon: const Icon(Icons.undo, size: 20),
          label: Text(l10n.menuItemCreateRevert),
        ),
      ],
    );
  }

  /// پیام خطای یک فیلد: اول پیام سرور، بعد (اگر تلاش شده) توکن اعتبارسنجی.
  String? _errorFor(
    AppLocalizations l10n,
    MenuItemCreateDraft draft,
    Map<String, String> clientErrors,
    MenuItemCreateField field,
  ) {
    final server = draft.fieldErrors[field.key];
    if (server != null) {
      return server.isEmpty ? l10n.menuEditErrorForm : server;
    }
    final token = clientErrors[field.key];
    if (token == null) {
      return null;
    }
    return localizeValidationToken(l10n, token, field: field.key);
  }
}
