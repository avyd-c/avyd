import 'dart:async';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/menu/menu_edit_draft.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/core/validation/normalizing_digit_formatter.dart';
import 'package:avyd_mobile/features/menu/menu_edit_controller.dart';
import 'package:avyd_mobile/features/menu/widgets/menu_feedback.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

// ─────────────────────────────────────────────────────────────────────────────
// ویرایش یک آیتم منو (#304) — Draft + Publish.
//
// فرم محلی است (`mobile/AGENTS.md` §۳)؛ تصمیم‌های draft/diff/تعارض و بدنهٔ
// ارسال در `core/menu/menu_edit_draft.dart` و orchestration در
// `menu_edit_controller.dart` است. این فایل فقط نشان می‌دهد: نشان
// «منتشرنشده»، diff، خطاهای فیلد، هشدار تعارض و دکمه‌های انتشار/بازگردانی.
// ─────────────────────────────────────────────────────────────────────────────

class MenuItemEditScreen extends ConsumerStatefulWidget {
  const MenuItemEditScreen({
    required this.menuId,
    required this.itemId,
    super.key,
  });

  final String menuId;
  final String itemId;

  @override
  ConsumerState<MenuItemEditScreen> createState() => _MenuItemEditScreenState();
}

class _MenuItemEditScreenState extends ConsumerState<MenuItemEditScreen> {
  final TextEditingController _price = TextEditingController();
  final TextEditingController _description = TextEditingController();

  /// متن قیمت قابل تجزیه است؛ با هر کلید به‌روز می‌شود تا دکمهٔ انتشار و
  /// پیام خطا همان لحظه درست باشند.
  bool _priceValid = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_open());
    });
  }

  @override
  void dispose() {
    _price.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _open() => ref
      .read(menuEditControllerProvider.notifier)
      .open(widget.menuId, widget.itemId);

  /// فرم را با مقدارهای پیش‌نویس یکی می‌کند.
  ///
  /// فقط وقتی می‌نویسد که مقدار بیرونی (بارگذاری، بازگردانی، نسخهٔ سرور) با
  /// متن فعلی فرق دارد؛ وگرنه تایپ کاربر وسط ویرایش بازنویسی می‌شد. تا وقتی
  /// متن قیمت نامعتبر است (خالی یا بیش از سقف) قیمت بازنویسی نمی‌شود: وگرنه
  /// یک کلید دیگر مثل موجودی، فیلد را با مقدار قدیمی پر می‌کرد و خطا را
  /// پنهان می‌ساخت.
  void _syncFields(MenuEditDraft draft) {
    if (_priceValid && parseMenuPrice(_price.text) != draft.price) {
      final text = draft.price.toString();
      _price.value = TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
      );
      // بازسازی از ref.watch می‌آید؛ نیازی به setState نیست.
      _priceValid = true;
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
    setState(() => _priceValid = parsed != null);
    if (parsed != null) {
      ref.read(menuEditControllerProvider.notifier).editPrice(parsed);
    }
  }

  /// بازگردانی؛ متن نامعتبر قیمت باید دوباره از draft پر شود.
  void _revert() {
    setState(() => _priceValid = true);
    ref.read(menuEditControllerProvider.notifier).revert();
  }

  /// گرفتن نسخهٔ سرور؛ مثل [_revert] قفل بازنویسی قیمت را باز می‌کند.
  void _adoptServer() {
    setState(() => _priceValid = true);
    ref.read(menuEditControllerProvider.notifier).reloadFromServer();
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
    // pop برنامه‌ای از canPop رد می‌شود؛ برای همین تأیید شده است.
    if (discard == true && mounted) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _publish() async {
    final outcome = await ref
        .read(menuEditControllerProvider.notifier)
        .publish();
    if (!mounted) {
      return;
    }
    final l10n = AppLocalizations.of(context);
    switch (outcome) {
      case MenuEditPublishOutcome.published:
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(l10n.menuEditPublished)));
      case MenuEditPublishOutcome.unchanged:
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(l10n.menuEditNoChanges)));
      case MenuEditPublishOutcome.conflict:
      case MenuEditPublishOutcome.invalid:
      case MenuEditPublishOutcome.failed:
      case MenuEditPublishOutcome.busy:
        // وضعیت در همان صفحه (کارت تعارض/خطای فیلد/بنر) دیده می‌شود.
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(menuEditControllerProvider);
    // state مال همین آیتم است؟ بعد از ورود دوباره، فریم اول ممکن است state
    // آیتم قبلی را نشان دهد؛ تا بارگذاری تازه نرسد چیزی از آن نمایش نمی‌دهیم
    // (همان الگوی menu_item_detail_screen.dart).
    final sameRequest =
        state.menuId == widget.menuId && state.itemId == widget.itemId;
    final draft = sameRequest ? state.draft : null;
    final failure = sameRequest ? state.loadFailure : null;
    final itemName = sameRequest ? (state.item?.name ?? '') : '';

    ref.listen<MenuEditState>(menuEditControllerProvider, (previous, next) {
      if (next.menuId != widget.menuId || next.itemId != widget.itemId) {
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
        // وسط انتشار خروج پیشنهاد نمی‌شود؛ درخواست باید تمام شود.
        if (!didPop && draft != null && !draft.publishing) {
          unawaited(_confirmLeave());
        }
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(
            itemName.isEmpty
                ? l10n.menuEditTitle
                : l10n.menuEditTitleNamed(itemName),
          ),
        ),
        body: SafeArea(
          child: Builder(
            builder: (context) {
              if (draft != null) {
                return _buildForm(l10n, state, draft);
              }
              if (failure != null) {
                return MenuNotice(
                  icon: Icons.cloud_off_outlined,
                  title: l10n.menuEditLoadFailed,
                  body: localizeFailure(l10n, failure),
                  onRetry: () => unawaited(_open()),
                );
              }
              if (!sameRequest || state.loading) {
                return Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      const CircularProgressIndicator(),
                      const SizedBox(height: AppSpacing.md),
                      Text(
                        l10n.menuEditLoading,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: AppColors.textMutedFor(
                            Theme.of(context).brightness,
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              }
              return MenuNotice(
                icon: Icons.search_off,
                title: l10n.menuEditNotFound,
                body: l10n.menuEditNotFoundBody,
                onRetry: () => unawaited(_open()),
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _buildForm(
    AppLocalizations l10n,
    MenuEditState state,
    MenuEditDraft draft,
  ) {
    final controller = ref.read(menuEditControllerProvider.notifier);
    final theme = Theme.of(context);
    final busy = draft.publishing;
    final canPublish = draft.hasChanges && !busy && _priceValid;
    final formError = draft.fieldErrors[menuEditFormErrorKey];
    final failure = state.publishFailure;

    return ListView(
      padding: const EdgeInsets.all(AppSpacing.lg),
      children: <Widget>[
        if (draft.conflict != null) ...<Widget>[
          _ConflictCard(
            conflict: draft.conflict!,
            onReload: busy ? null : _adoptServer,
            onDiscard: busy ? null : _revert,
          ),
          const SizedBox(height: AppSpacing.md),
        ],
        if (failure != null) ...<Widget>[
          MenuErrorBanner(
            message: localizeFailure(l10n, failure),
            margin: EdgeInsets.zero,
            onRetry: () => unawaited(_publish()),
            onClose: controller.clearPublishFailure,
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
        Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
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
                      // پول را نبرید: ۱۲ رقم بریده‌شده یک قیمت معتبرِ
                      // اشتباه می‌سازد؛ ورودی بیش از سقف رد شود و
                      // parseMenuPrice حالت خطا را نشان دهد.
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
                        : _fieldError(l10n, draft, MenuEditField.price),
                  ),
                  onChanged: _onPriceChanged,
                ),
                const SizedBox(height: AppSpacing.md),
                TextField(
                  controller: _description,
                  enabled: !busy,
                  minLines: 2,
                  maxLines: 5,
                  keyboardType: TextInputType.multiline,
                  textInputAction: TextInputAction.newline,
                  decoration: InputDecoration(
                    labelText: l10n.menuEditDescriptionLabel,
                    alignLabelWithHint: true,
                    prefixIcon: const Icon(Icons.notes_outlined),
                    errorText: _fieldError(
                      l10n,
                      draft,
                      MenuEditField.description,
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
                if (_fieldError(l10n, draft, MenuEditField.available)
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
          _UnpublishedCard(draft: draft),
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
              : const Icon(Icons.cloud_upload_outlined, size: 20),
          label: Text(busy ? l10n.menuEditPublishing : l10n.menuEditPublish),
        ),
        const SizedBox(height: AppSpacing.sm),
        TextButton.icon(
          onPressed: busy || !draft.hasChanges ? null : _revert,
          icon: const Icon(Icons.undo, size: 20),
          label: Text(l10n.menuEditRevert),
        ),
      ],
    );
  }

  /// پیام خطای سرور برای یک فیلد؛ پیام خالی به متن عمومی می‌افتد.
  String? _fieldError(
    AppLocalizations l10n,
    MenuEditDraft draft,
    MenuEditField field,
  ) {
    final message = draft.fieldErrors[field.key];
    if (message == null) {
      return null;
    }
    return message.isEmpty ? l10n.menuEditErrorForm : message;
  }
}

/// کارت تغییرات منتشرنشده با diff هر فیلد.
class _UnpublishedCard extends StatelessWidget {
  const _UnpublishedCard({required this.draft});

  final MenuEditDraft draft;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: scheme.tertiaryContainer,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: scheme.tertiary.withValues(alpha: 0.45)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(
                Icons.edit_note,
                size: 20,
                color: scheme.onTertiaryContainer,
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: Text(
                  l10n.menuEditUnpublished,
                  style: theme.textTheme.titleSmall?.copyWith(
                    color: scheme.onTertiaryContainer,
                  ),
                ),
              ),
              Text(
                l10n.menuEditPendingCount(
                  formatCount(draft.changedFields.length),
                ),
                style: theme.textTheme.labelSmall?.copyWith(
                  color: scheme.onTertiaryContainer,
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            l10n.menuEditUnpublishedBody,
            style: theme.textTheme.bodySmall?.copyWith(
              color: scheme.onTertiaryContainer,
            ),
          ),
          const Divider(height: AppSpacing.lg),
          Text(
            l10n.menuEditDiffTitle,
            style: theme.textTheme.labelMedium?.copyWith(
              color: scheme.onTertiaryContainer,
            ),
          ),
          for (final field in draft.changedFields)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.xs),
              child: Text(
                _diffText(l10n, field),
                style: theme.textTheme.bodySmall?.copyWith(
                  color: scheme.onTertiaryContainer,
                ),
              ),
            ),
        ],
      ),
    );
  }

  String _diffText(AppLocalizations l10n, MenuEditField field) =>
      switch (field) {
        MenuEditField.price => l10n.menuEditDiffPrice(
          formatToman(draft.baseline.price),
          formatToman(draft.price),
        ),
        MenuEditField.description => l10n.menuEditDiffDescription(
          draft.baseline.description.isEmpty
              ? l10n.menuEditEmptyValue
              : draft.baseline.description,
          draft.description.isEmpty
              ? l10n.menuEditEmptyValue
              : draft.description,
        ),
        MenuEditField.available => l10n.menuEditDiffAvailable(
          draft.baseline.available
              ? l10n.menuItemAvailable
              : l10n.menuItemUnavailable,
          draft.available
              ? l10n.menuItemAvailable
              : l10n.menuItemUnavailable,
        ),
      };
}

/// هشدار تعارض با دو راه: گرفتن نسخهٔ سرور یا ریختن تغییرات محلی.
class _ConflictCard extends StatelessWidget {
  const _ConflictCard({
    required this.conflict,
    required this.onReload,
    required this.onDiscard,
  });

  final MenuEditConflict conflict;
  final VoidCallback? onReload;
  final VoidCallback? onDiscard;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final fields = conflict.fields
        .map((field) => _fieldLabel(l10n, field))
        .join('، ');
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: scheme.errorContainer,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: scheme.error.withValues(alpha: 0.45)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(
                Icons.warning_amber_rounded,
                size: 20,
                color: scheme.onErrorContainer,
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: Text(
                  l10n.menuEditConflictTitle,
                  style: theme.textTheme.titleSmall?.copyWith(
                    color: scheme.onErrorContainer,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            l10n.menuEditConflictBody(fields),
            style: theme.textTheme.bodySmall?.copyWith(
              color: scheme.onErrorContainer,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Wrap(
            spacing: AppSpacing.sm,
            runSpacing: AppSpacing.xs,
            children: <Widget>[
              FilledButton.tonal(
                onPressed: onReload,
                child: Text(l10n.menuEditConflictReload),
              ),
              TextButton(
                onPressed: onDiscard,
                child: Text(l10n.menuEditConflictDiscard),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

String _fieldLabel(AppLocalizations l10n, MenuEditField field) =>
    switch (field) {
      MenuEditField.price => l10n.menuEditFieldPrice,
      MenuEditField.description => l10n.menuEditFieldDescription,
      MenuEditField.available => l10n.menuEditFieldAvailable,
    };
