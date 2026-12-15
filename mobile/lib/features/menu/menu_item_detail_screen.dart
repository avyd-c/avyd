import 'dart:async';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:avyd_mobile/features/menu/widgets/menu_feedback.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

// ─────────────────────────────────────────────────────────────────────────────
// جزئیات یک آیتم منو (#303) + ورود به ویرایش (#304).
//
// نام، قیمت، وضعیت موجودی، توضیحات و گروه‌های گزینه. ویرایش (قیمت/توضیحات/
// موجودی) در صفحهٔ جدا با الگوی Draft + Publish است؛ آیکن ویرایش فقط وقتی
// آیتم بار شده باشد فعال می‌شود.
// ─────────────────────────────────────────────────────────────────────────────

class MenuItemDetailScreen extends ConsumerStatefulWidget {
  const MenuItemDetailScreen({
    required this.menuId,
    required this.itemId,
    super.key,
  });

  final String menuId;
  final String itemId;

  @override
  ConsumerState<MenuItemDetailScreen> createState() =>
      _MenuItemDetailScreenState();
}

class _MenuItemDetailScreenState extends ConsumerState<MenuItemDetailScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(
        ref
            .read(menuBrowseControllerProvider.notifier)
            .openItem(widget.menuId, widget.itemId),
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(menuBrowseControllerProvider);
    final controller = ref.read(menuBrowseControllerProvider.notifier);
    final sameRequest =
        state.menuId == widget.menuId && state.itemId == widget.itemId;
    final item = sameRequest ? state.item : null;
    final category = sameRequest ? state.itemCategory : null;
    final failure = sameRequest ? state.menuFailure : null;

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.menuItemDetailTitle),
        actions: <Widget>[
          IconButton(
            tooltip: l10n.menuEditOpen,
            onPressed: item == null
                ? null
                : () => context.push(
                    AppRoutes.menuItemEdit(widget.menuId, item.id),
                  ),
            icon: const Icon(Icons.edit_outlined, size: 20),
          ),
        ],
      ),
      body: SafeArea(
        child: Builder(
          builder: (context) {
            if (item != null) {
              return _ItemBody(item: item, category: category);
            }
            if (failure != null) {
              return MenuNotice(
                icon: Icons.cloud_off_outlined,
                title: l10n.menuItemLoadFailed,
                body: localizeFailure(l10n, failure),
                onRetry: () => unawaited(controller.reload()),
              );
            }
            if (!sameRequest || state.menuLoading) {
              return Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    const CircularProgressIndicator(),
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      l10n.menuItemLoading,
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
            // درخواست موفق بود ولی آیتم در منو نیست: احتمالاً حذف شده.
            return MenuNotice(
              icon: Icons.search_off,
              title: l10n.menuItemNotFound,
              body: l10n.menuItemNotFoundBody,
              onRetry: () => unawaited(controller.reload()),
            );
          },
        ),
      ),
    );
  }
}

class _ItemBody extends StatelessWidget {
  const _ItemBody({required this.item, required this.category});

  final MenuItem item;
  final MenuCategory? category;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return ListView(
      padding: const EdgeInsets.all(AppSpacing.lg),
      children: <Widget>[
        Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  item.name.isEmpty ? '—' : item.name,
                  style: theme.textTheme.titleMedium,
                ),
                const SizedBox(height: AppSpacing.sm),
                Wrap(
                  spacing: AppSpacing.sm,
                  runSpacing: AppSpacing.xs,
                  children: <Widget>[
                    if (category != null)
                      _Pill(
                        label: category!.name,
                        icon: Icons.category_outlined,
                      ),
                    _AvailabilityPill(available: item.available),
                  ],
                ),
                const SizedBox(height: AppSpacing.md),
                _Row(label: l10n.menuItemPrice, value: formatToman(item.price)),
              ],
            ),
          ),
        ),
        if (item.description.isNotEmpty) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    l10n.menuItemDescription,
                    style: theme.textTheme.titleSmall,
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    item.description,
                    style: theme.textTheme.bodySmall?.copyWith(color: muted),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: AppSpacing.md),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(l10n.menuItemOptions, style: theme.textTheme.titleSmall),
                const SizedBox(height: AppSpacing.sm),
                if (item.optionGroups.isEmpty)
                  Text(
                    l10n.menuItemNoOptions,
                    style: theme.textTheme.bodySmall?.copyWith(color: muted),
                  )
                else
                  for (
                    var index = 0;
                    index < item.optionGroups.length;
                    index++
                  ) ...<Widget>[
                    if (index > 0) const Divider(height: AppSpacing.xl),
                    _OptionGroup(group: item.optionGroups[index]),
                  ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _OptionGroup extends StatelessWidget {
  const _OptionGroup({required this.group});

  final MenuOptionGroup group;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text(group.name, style: theme.textTheme.labelLarge),
            ),
            if (group.required)
              _Pill(label: l10n.menuRequiredOption, icon: Icons.star_outline),
          ],
        ),
        for (final option in group.options)
          Padding(
            padding: const EdgeInsets.only(top: AppSpacing.xs),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(option.name, style: theme.textTheme.bodySmall),
                ),
                if (option.priceDelta != 0)
                  Text(
                    _deltaLabel(option.priceDelta),
                    style: theme.textTheme.labelSmall?.copyWith(color: muted),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}

/// `+ ۲۰٬۰۰۰ تومان` برای افزایش و `- …` برای کاهش قیمت پایه.
String _deltaLabel(int delta) =>
    '${delta > 0 ? '+' : '-'} ${formatToman(delta.abs())}';

class _Row extends StatelessWidget {
  const _Row({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
      child: Row(
        children: <Widget>[
          SizedBox(
            width: 96,
            child: Text(
              label,
              style: theme.textTheme.labelMedium?.copyWith(
                color: AppColors.textMutedFor(theme.brightness),
              ),
            ),
          ),
          Expanded(child: Text(value, style: theme.textTheme.labelLarge)),
        ],
      ),
    );
  }
}

/// نشان کوچک با آیکن (دسته، اجباری).
class _Pill extends StatelessWidget {
  const _Pill({required this.label, required this.icon});

  final String label;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        color: AppColors.brandSoft.withValues(alpha: 0.35),
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(color: AppColors.sage.withValues(alpha: 0.4)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(icon, size: 14, color: muted),
          const SizedBox(width: AppSpacing.xs),
          Text(label, style: theme.textTheme.labelSmall),
        ],
      ),
    );
  }
}

/// نشان موجود/ناموجود با رنگ موفق/خطر هر تم.
class _AvailabilityPill extends StatelessWidget {
  const _AvailabilityPill({required this.available});

  final bool available;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final color = available
        ? AppColors.successFor(theme.brightness)
        : AppColors.dangerFor(theme.brightness);
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(color: color.withValues(alpha: 0.4)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(
            available ? Icons.check_circle_outline : Icons.cancel_outlined,
            size: 14,
            color: color,
          ),
          const SizedBox(width: AppSpacing.xs),
          Text(
            available ? l10n.menuItemAvailable : l10n.menuItemUnavailable,
            style: theme.textTheme.labelSmall?.copyWith(color: color),
          ),
        ],
      ),
    );
  }
}
