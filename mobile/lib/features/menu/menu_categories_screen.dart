import 'dart:async';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_edit_draft.dart'
    show menuEditFormErrorKey;
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/menu/menu_category_controller.dart';
import 'package:avyd_mobile/features/menu/widgets/menu_feedback.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

// ─────────────────────────────────────────────────────────────────────────────
// مدیریت دسته‌های منو (#305) — Draft + Publish برای نام، حذف با تأیید.
//
// فرم محلی است (`mobile/AGENTS.md` §۳)؛ پیش‌نویس/بدنه/اعتبارسنجی در
// `core/menu/menu_create_draft.dart` و orchestration در
// `menu_category_controller.dart` است. این فایل فقط نشان می‌دهد: فهرست
// دسته‌ها، فرم ساخت/تغییر نام با نشان «منتشرنشده»، و دیالوگ تأیید حذف.
// ─────────────────────────────────────────────────────────────────────────────

class MenuCategoriesScreen extends ConsumerStatefulWidget {
  const MenuCategoriesScreen({required this.menuId, super.key});

  final String menuId;

  @override
  ConsumerState<MenuCategoriesScreen> createState() =>
      _MenuCategoriesScreenState();
}

class _MenuCategoriesScreenState extends ConsumerState<MenuCategoriesScreen> {
  final TextEditingController _name = TextEditingController();

  /// خطای اعتبارسنجی محلی فقط بعد از اولین تلاش انتشار نشان داده می‌شود.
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
    super.dispose();
  }

  Future<bool> _open({bool force = false}) => ref
      .read(menuCategoriesControllerProvider.notifier)
      .open(widget.menuId, force: force);

  /// متن فیلد را با پیش‌نویس یکی می‌کند، بدون بازنویسی تایپ کاربر.
  void _syncField(MenuCategoryDraft draft) {
    if (_name.text != draft.name) {
      _name.value = TextEditingValue(
        text: draft.name,
        selection: TextSelection.collapsed(offset: draft.name.length),
      );
    }
  }

  void _startRename(MenuCategory category) {
    setState(() => _showValidation = false);
    ref.read(menuCategoriesControllerProvider.notifier).startRename(category);
  }

  void _startCreate() {
    setState(() => _showValidation = false);
    ref.read(menuCategoriesControllerProvider.notifier).startCreate();
  }

  void _revert() {
    setState(() => _showValidation = false);
    ref.read(menuCategoriesControllerProvider.notifier).revert();
  }

  Future<void> _publish() async {
    setState(() => _showValidation = true);
    final state = ref.read(menuCategoriesControllerProvider);
    final wasRename = state.draft?.isRename ?? false;
    final outcome = await ref
        .read(menuCategoriesControllerProvider.notifier)
        .publish();
    if (!mounted) {
      return;
    }
    final l10n = AppLocalizations.of(context);
    switch (outcome) {
      case MenuCategoryOutcome.published:
        setState(() => _showValidation = false);
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              content: Text(
                wasRename ? l10n.menuCategoryRenamed : l10n.menuCategoryCreated,
              ),
            ),
          );
      case MenuCategoryOutcome.unchanged:
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(l10n.menuEditNoChanges)));
      case MenuCategoryOutcome.invalid:
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(l10n.menuCategoryInvalidForm)));
      case MenuCategoryOutcome.invalidFields:
      case MenuCategoryOutcome.failed:
      case MenuCategoryOutcome.busy:
        // وضعیت در همان صفحه (خطای فیلد/بنر) دیده می‌شود.
        break;
    }
  }

  /// خروج با پیش‌نویس منتشرنشده: تأیید بگیر، وگرنه همان‌جا بمان.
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
      ref.read(menuCategoriesControllerProvider.notifier).discardDraft();
      Navigator.of(context).pop();
    }
  }

  /// حذف فقط با تأیید صریح؛ متن دیالوگ نام دسته و پیامدش را می‌گوید.
  Future<void> _confirmDelete(MenuCategory category) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        final l10n = AppLocalizations.of(dialogContext);
        return AlertDialog(
          title: Text(
            l10n.menuCategoryDeleteTitle(
              category.name.isEmpty ? '—' : category.name,
            ),
          ),
          content: Text(l10n.menuCategoryDeleteBody),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: Text(l10n.actionCancel),
            ),
            TextButton(
              style: TextButton.styleFrom(
                foregroundColor: AppColors.dangerFor(
                  Theme.of(dialogContext).brightness,
                ),
              ),
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: Text(l10n.menuCategoryDeleteConfirm),
            ),
          ],
        );
      },
    );
    if (confirmed != true || !mounted) {
      return;
    }
    final deleted = await ref
        .read(menuCategoriesControllerProvider.notifier)
        .delete(category.id);
    if (!mounted) {
      return;
    }
    if (deleted) {
      setState(() => _showValidation = false);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(AppLocalizations.of(context).menuCategoryDeleted),
          ),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(menuCategoriesControllerProvider);
    final sameRequest = state.menuId == widget.menuId;
    final menu = sameRequest ? state.menu : null;
    final draft = sameRequest ? state.draft : null;
    final failure = sameRequest ? state.loadFailure : null;

    ref.listen<MenuCategoriesState>(menuCategoriesControllerProvider, (
      previous,
      next,
    ) {
      if (next.menuId != widget.menuId) {
        return;
      }
      final nextDraft = next.draft;
      if (nextDraft != null) {
        _syncField(nextDraft);
      }
    });

    return PopScope(
      canPop: draft == null || !draft.hasChanges,
      onPopInvokedWithResult: (didPop, result) {
        if (!didPop && draft != null && !draft.publishing) {
          unawaited(_confirmLeave());
        }
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(
            menu == null
                ? l10n.menuCategoryTitle
                : l10n.menuCategoryTitleNamed(menu.name),
          ),
        ),
        body: SafeArea(
          child: Builder(
            builder: (context) {
              if (menu != null) {
                return _buildBody(l10n, state, menu, draft);
              }
              if (failure != null) {
                return MenuNotice(
                  icon: Icons.cloud_off_outlined,
                  title: l10n.menuCategoryLoadFailed,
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
                      l10n.menuCategoryLoading,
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

  Widget _buildBody(
    AppLocalizations l10n,
    MenuCategoriesState state,
    MenuDetail menu,
    MenuCategoryDraft? draft,
  ) {
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    // شکست تازه‌سازی هم با محتوای قبلی می‌ماند؛ هر دو خطا باید دیده شوند.
    final failure = state.loadFailure ?? state.publishFailure;

    return RefreshIndicator(
      onRefresh: () => _open(force: true),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(AppSpacing.lg),
        children: <Widget>[
          if (failure != null) ...<Widget>[
            MenuErrorBanner(
              message: localizeFailure(l10n, failure),
              margin: EdgeInsets.zero,
              onRetry: () => unawaited(_open(force: true)),
              onClose: state.publishFailure == null
                  ? null
                  : ref
                        .read(menuCategoriesControllerProvider.notifier)
                        .clearPublishFailure,
            ),
            const SizedBox(height: AppSpacing.sm),
          ],
          if (draft != null) ...<Widget>[
            _CategoryEditor(
              draft: draft,
              nameController: _name,
              busy: draft.publishing || state.deletingId != null,
              publishing: draft.publishing,
              clientErrors: _showValidation
                  ? draft.validate()
                  : const <String, String>{},
              onChanged: (value) {
                ref
                    .read(menuCategoriesControllerProvider.notifier)
                    .editName(value);
              },
              onPublish: () => unawaited(_publish()),
              onRevert: _revert,
              onCancel: draft.isRename ? _startCreate : null,
            ),
            const SizedBox(height: AppSpacing.md),
          ],
          Text(
            l10n.menuCategoryListTitle(formatCount(menu.categories.length)),
            style: theme.textTheme.titleSmall,
          ),
          const SizedBox(height: AppSpacing.sm),
          if (menu.categories.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.lg),
                child: Column(
                  children: <Widget>[
                    Icon(Icons.category_outlined, size: 36, color: muted),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      l10n.menuCategoryEmpty,
                      textAlign: TextAlign.center,
                      style: theme.textTheme.titleSmall,
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      l10n.menuCategoryEmptyBody,
                      textAlign: TextAlign.center,
                      style: theme.textTheme.bodySmall?.copyWith(color: muted),
                    ),
                  ],
                ),
              ),
            )
          else
            for (final category in menu.categories)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                child: _CategoryTile(
                  category: category,
                  deleting: state.deletingId == category.id,
                  busy:
                      (draft?.publishing ?? false) || state.deletingId != null,
                  selected:
                      draft?.isRename == true &&
                      draft?.categoryId == category.id,
                  onRename: () => _startRename(category),
                  onDelete: () => unawaited(_confirmDelete(category)),
                ),
              ),
        ],
      ),
    );
  }
}

/// کارت فرم ساخت/تغییر نام با نشان «منتشرنشده» و دکمه‌های انتشار/بازگردانی.
class _CategoryEditor extends StatelessWidget {
  const _CategoryEditor({
    required this.draft,
    required this.nameController,
    required this.busy,
    required this.publishing,
    required this.clientErrors,
    required this.onChanged,
    required this.onPublish,
    required this.onRevert,
    this.onCancel,
  });

  final MenuCategoryDraft draft;
  final TextEditingController nameController;

  /// فرم قفل است (انتشار یا حذف در جریان).
  final bool busy;

  /// انتشار خودش در جریان است؛ فقط دکمهٔ انتشار اسپینر می‌گیرد.
  final bool publishing;
  final Map<String, String> clientErrors;
  final ValueChanged<String> onChanged;
  final VoidCallback onPublish;
  final VoidCallback onRevert;
  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final serverError = draft.fieldErrors['name'];
    final token = clientErrors['name'];
    final nameError =
        serverError ??
        (token == null
            ? null
            : localizeValidationToken(l10n, token, field: 'name'));
    final formError = draft.fieldErrors[menuEditFormErrorKey];

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(
                  draft.isRename
                      ? Icons.edit_outlined
                      : Icons.create_new_folder_outlined,
                  size: 20,
                  color: AppColors.brandTextFor(theme.brightness),
                ),
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  child: Text(
                    draft.isRename
                        ? l10n.menuCategoryRenameTitle(draft.baselineName)
                        : l10n.menuCategoryNewLabel,
                    style: theme.textTheme.titleSmall,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            TextField(
              controller: nameController,
              enabled: !busy,
              textInputAction: TextInputAction.done,
              onChanged: onChanged,
              onSubmitted: (_) {
                if (draft.hasChanges && !busy) {
                  onPublish();
                }
              },
              decoration: InputDecoration(
                labelText: l10n.menuCategoryNameLabel,
                hintText: l10n.menuCategoryNewHint,
                prefixIcon: const Icon(Icons.label_outline),
                errorText: nameError,
              ),
            ),
            if (draft.hasChanges) ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              MenuDraftBanner(
                title: l10n.menuEditUnpublished,
                body: l10n.menuCategoryUnpublishedBody,
              ),
            ],
            if (formError != null) ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              Text(
                formError.isEmpty ? l10n.menuEditErrorForm : formError,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: AppColors.dangerFor(theme.brightness),
                ),
              ),
            ],
            const SizedBox(height: AppSpacing.md),
            Wrap(
              spacing: AppSpacing.sm,
              runSpacing: AppSpacing.xs,
              children: <Widget>[
                FilledButton.icon(
                  onPressed: draft.hasChanges && !busy ? onPublish : null,
                  icon: publishing
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : Icon(
                          draft.isRename
                              ? Icons.save_outlined
                              : Icons.add_circle_outline,
                          size: 20,
                        ),
                  label: Text(
                    publishing
                        ? (draft.isRename
                              ? l10n.menuCategorySaving
                              : l10n.menuCategoryCreating)
                        : (draft.isRename
                              ? l10n.menuCategorySave
                              : l10n.menuCategoryCreate),
                  ),
                ),
                TextButton.icon(
                  onPressed: busy || !draft.hasChanges ? null : onRevert,
                  icon: const Icon(Icons.undo, size: 20),
                  label: Text(l10n.menuCategoryRevert),
                ),
                if (onCancel != null)
                  TextButton(
                    onPressed: busy ? null : onCancel,
                    child: Text(l10n.actionCancel),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// یک ردیف دسته: نام، تعداد آیتم و دکمه‌های تغییر نام/حذف.
class _CategoryTile extends StatelessWidget {
  const _CategoryTile({
    required this.category,
    required this.deleting,
    required this.busy,
    required this.selected,
    required this.onRename,
    required this.onDelete,
  });

  final MenuCategory category;
  final bool deleting;
  final bool busy;
  final bool selected;
  final VoidCallback onRename;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return Card(
      clipBehavior: Clip.antiAlias,
      color: selected ? theme.colorScheme.tertiaryContainer : null,
      child: ListTile(
        leading: Icon(
          Icons.category_outlined,
          color: AppColors.brandTextFor(theme.brightness),
        ),
        title: Text(
          category.name.isEmpty ? '—' : category.name,
          overflow: TextOverflow.ellipsis,
        ),
        subtitle: Text(
          l10n.menuItemsCount(formatCount(category.items.length)),
          style: theme.textTheme.labelSmall?.copyWith(color: muted),
        ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (deleting)
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: AppSpacing.md),
                child: SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              )
            else ...<Widget>[
              IconButton(
                tooltip: l10n.menuCategoryRename,
                onPressed: busy ? null : onRename,
                icon: const Icon(Icons.edit_outlined, size: 20),
              ),
              IconButton(
                tooltip: l10n.menuCategoryDelete,
                onPressed: busy ? null : onDelete,
                icon: Icon(
                  Icons.delete_outline,
                  size: 20,
                  color: AppColors.dangerFor(theme.brightness),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
