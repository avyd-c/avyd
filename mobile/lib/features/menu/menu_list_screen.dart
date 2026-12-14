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
// فهرست منوهای مالک (#303) — اولین قدم مرور منو.
//
// فقط خواندنی: کارت هر منو به صفحهٔ همان منو می‌رود. ویرایش منو در sliceهای
// بعدی است (تصمیم draft-vs-immediate در docs/09-mobile/roadmap.md باز است).
// ─────────────────────────────────────────────────────────────────────────────

class MenuListScreen extends ConsumerStatefulWidget {
  const MenuListScreen({super.key});

  @override
  ConsumerState<MenuListScreen> createState() => _MenuListScreenState();
}

class _MenuListScreenState extends ConsumerState<MenuListScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(ref.read(menuBrowseControllerProvider.notifier).loadMenus());
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(menuBrowseControllerProvider);
    final controller = ref.read(menuBrowseControllerProvider.notifier);
    final failure = state.menusFailure;

    // نشست عوض شده و provider با invalidate به حالت پیش‌فرض برگشته است؛
    // شاخهٔ منو در IndexedStack زنده می‌ماند، پس initState دوباره اجرا
    // نمی‌شود و فهرست مالک تازه باید همین‌جا دوباره خوانده شود.
    ref.listen<MenuBrowseState>(menuBrowseControllerProvider, (previous, next) {
      if (_needsLoad(next)) {
        unawaited(ref.read(menuBrowseControllerProvider.notifier).loadMenus());
      }
    });

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.menuTitle),
        actions: <Widget>[
          IconButton(
            tooltip: l10n.actionRefresh,
            onPressed: state.menusLoading
                ? null
                : () => unawaited(controller.loadMenus()),
            icon: state.menusLoading
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh, size: 20),
          ),
        ],
      ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: controller.loadMenus,
          child: CustomScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: <Widget>[
              if (failure != null && state.menus.isNotEmpty)
                SliverToBoxAdapter(
                  child: MenuErrorBanner(
                    message: localizeFailure(l10n, failure),
                    onRetry: () => unawaited(controller.loadMenus()),
                  ),
                ),
              if (state.menus.isEmpty && failure == null && !state.menusLoaded)
                const SliverFillRemaining(
                  hasScrollBody: false,
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (state.menus.isEmpty && failure != null)
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: MenuNotice(
                    icon: Icons.cloud_off_outlined,
                    title: l10n.menuLoadFailed,
                    body: localizeFailure(l10n, failure),
                    onRetry: () => unawaited(controller.loadMenus()),
                  ),
                )
              else if (state.menus.isEmpty)
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: MenuNotice(
                    icon: Icons.restaurant_menu,
                    title: l10n.menuEmpty,
                    body: l10n.menuEmptyBody,
                  ),
                )
              else
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.lg,
                    AppSpacing.md,
                    AppSpacing.lg,
                    AppSpacing.xl,
                  ),
                  sliver: SliverList.separated(
                    itemCount: state.menus.length,
                    separatorBuilder: (context, index) =>
                        const SizedBox(height: AppSpacing.sm),
                    itemBuilder: (context, index) {
                      final menu = state.menus[index];
                      return _MenuCard(
                        menu: menu,
                        onTap: () =>
                            context.push(AppRoutes.menuDetail(menu.id)),
                      );
                    },
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// حالت پیش‌فرض بعد از invalidate نشست: نه بارگذاری‌شده، نه در حال
/// بارگذاری، نه خطا.
bool _needsLoad(MenuBrowseState state) =>
    !state.menusLoaded && !state.menusLoading && state.menusFailure == null;

class _MenuCard extends StatelessWidget {
  const _MenuCard({required this.menu, required this.onTap});

  final MenuSummary menu;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Row(
            children: <Widget>[
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: AppColors.brandSoft.withValues(alpha: 0.45),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                ),
                alignment: Alignment.center,
                child: const Icon(
                  Icons.restaurant_menu,
                  color: AppColors.brandDeep,
                  size: 22,
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      menu.name.isEmpty ? '—' : menu.name,
                      style: theme.textTheme.titleSmall,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      '${l10n.menuCategoriesCount(formatCount(menu.categoriesCount))}'
                      ' · '
                      '${l10n.menuItemsCount(formatCount(menu.itemsCount))}',
                      style: theme.textTheme.labelSmall?.copyWith(color: muted),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              // RTL: جهت «ورود به جزئیات» به چپ است.
              Icon(Icons.chevron_left, size: 20, color: muted),
            ],
          ),
        ),
      ),
    );
  }
}
