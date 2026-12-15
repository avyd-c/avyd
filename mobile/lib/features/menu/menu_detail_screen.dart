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
// یک منو: دسته‌ها و آیتم‌ها (#303) + ورود به ساخت آیتم/مدیریت دسته‌ها (#305).
//
// درخت در `MenuBrowseController` است؛ این صفحه فقط id مسیر را می‌گیرد و
// همان منو را باز می‌کند. هر آیتم به جزئیات آیتم می‌رود و FAB به فرم ساخت.
// ─────────────────────────────────────────────────────────────────────────────

class MenuDetailScreen extends ConsumerStatefulWidget {
  const MenuDetailScreen({required this.menuId, super.key});

  final String menuId;

  @override
  ConsumerState<MenuDetailScreen> createState() => _MenuDetailScreenState();
}

class _MenuDetailScreenState extends ConsumerState<MenuDetailScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(
        ref.read(menuBrowseControllerProvider.notifier).openMenu(widget.menuId),
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(menuBrowseControllerProvider);
    final controller = ref.read(menuBrowseControllerProvider.notifier);
    // منوی همین صفحه؛ درخت/خطای منوی دیگر هرگز زیر این نام نشان داده نمی‌شود.
    final sameRequest = state.menuId == widget.menuId;
    final menu = sameRequest ? state.menu : null;
    final failure = sameRequest ? state.menuFailure : null;

    return Scaffold(
      appBar: AppBar(
        title: Text(menu?.name ?? l10n.menuDetailTitle),
        actions: <Widget>[
          IconButton(
            tooltip: l10n.menuCategoryManageAction,
            onPressed: menu == null
                ? null
                : () => context.push(AppRoutes.menuCategories(menu.id)),
            icon: const Icon(Icons.category_outlined, size: 20),
          ),
          IconButton(
            tooltip: l10n.actionRefresh,
            onPressed: state.menuLoading
                ? null
                : () => unawaited(
                    controller.openMenu(widget.menuId, force: true),
                  ),
            icon: state.menuLoading
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh, size: 20),
          ),
        ],
      ),
      floatingActionButton: menu == null
          ? null
          : FloatingActionButton.extended(
              onPressed: () => context.push(AppRoutes.menuItemCreate(menu.id)),
              icon: const Icon(Icons.add, size: 20),
              label: Text(l10n.menuItemCreateAction),
            ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => controller.openMenu(widget.menuId, force: true),
          child: CustomScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: <Widget>[
              if (menu != null && failure != null)
                SliverToBoxAdapter(
                  child: MenuErrorBanner(
                    message: localizeFailure(l10n, failure),
                    onRetry: () => unawaited(
                      controller.openMenu(widget.menuId, force: true),
                    ),
                    onClose: controller.clearMenuFailure,
                  ),
                ),
              if (menu == null && failure != null)
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: MenuNotice(
                    icon: Icons.cloud_off_outlined,
                    title: l10n.menuDetailLoadFailed,
                    body: localizeFailure(l10n, failure),
                    onRetry: () => unawaited(
                      controller.openMenu(widget.menuId, force: true),
                    ),
                  ),
                )
              else if (menu == null)
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        const CircularProgressIndicator(),
                        const SizedBox(height: AppSpacing.md),
                        Text(
                          l10n.menuDetailLoading,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(
                                color: AppColors.textMutedFor(
                                  Theme.of(context).brightness,
                                ),
                              ),
                        ),
                      ],
                    ),
                  ),
                )
              else if (menu.items.isEmpty)
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: MenuNotice(
                    icon: Icons.no_meals_outlined,
                    title: l10n.menuDetailEmpty,
                    body: l10n.menuDetailEmptyBody,
                    onRetry: () => unawaited(
                      controller.openMenu(widget.menuId, force: true),
                    ),
                  ),
                )
              else
                for (final category in menu.categories)
                  if (category.items.isNotEmpty)
                    SliverToBoxAdapter(
                      child: _CategorySection(
                        category: category,
                        menuId: menu.id,
                      ),
                    ),
              const SliverToBoxAdapter(
                // جا برای FAB: دکمه روی آخرین ردیف نیفتد.
                child: SizedBox(height: AppSpacing.xxl * 3),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CategorySection extends StatelessWidget {
  const _CategorySection({required this.category, required this.menuId});

  final MenuCategory category;
  final String menuId;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.md,
        AppSpacing.lg,
        0,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  category.name.isEmpty ? '—' : category.name,
                  style: theme.textTheme.titleSmall,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Text(
                formatCount(category.items.length),
                style: theme.textTheme.labelSmall?.copyWith(color: muted),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Card(
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: <Widget>[
                for (var index = 0; index < category.items.length; index++)
                  Column(
                    children: <Widget>[
                      if (index > 0) const Divider(height: 1),
                      _ItemTile(item: category.items[index], menuId: menuId),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ItemTile extends StatelessWidget {
  const _ItemTile({required this.item, required this.menuId});

  final MenuItem item;
  final String menuId;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    final price = formatToman(item.price);
    return ListTile(
      title: Text(item.name.isEmpty ? '—' : item.name),
      subtitle: Text(
        item.available ? price : '$price · ${l10n.menuItemUnavailable}',
        style: theme.textTheme.labelSmall?.copyWith(
          color: item.available ? muted : AppColors.dangerFor(theme.brightness),
        ),
      ),
      trailing: Icon(Icons.chevron_left, size: 20, color: muted),
      onTap: () => context.push(AppRoutes.menuItem(menuId, item.id)),
    );
  }
}
