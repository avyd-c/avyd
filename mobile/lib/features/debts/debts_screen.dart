import 'dart:async';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/debts/debt_access.dart';
import 'package:avyd_mobile/core/debts/debt_models.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/debts/debts_controller.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

// ─────────────────────────────────────────────────────────────────────────────
// فهرست بدهی مشتریان (#226).
//
// * فرم جستجو در `State` می‌ماند، نه کنترلر — ۴۰۱ و بازگشت به لاگین چیزی را از
//   دست نمی‌دهد (همان قاعدهٔ صفحهٔ سفارش‌ها).
// * ۴۰۳/۴۰۴ حالت روشن فارسی می‌گیرد، نه خطای عمومی (`debtFailureKindOf`).
// ─────────────────────────────────────────────────────────────────────────────

class DebtsScreen extends ConsumerStatefulWidget {
  const DebtsScreen({super.key});

  @override
  ConsumerState<DebtsScreen> createState() => _DebtsScreenState();
}

class _DebtsScreenState extends ConsumerState<DebtsScreen> {
  final TextEditingController _search = TextEditingController();
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(ref.read(debtsControllerProvider.notifier).loadInitial());
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _onSearchChanged(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () {
      unawaited(ref.read(debtsControllerProvider.notifier).setSearch(value));
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(debtsControllerProvider);
    final controller = ref.read(debtsControllerProvider.notifier);
    final failure = state.failure;
    final failureKind = state.failureKind;

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.debtsTitle),
        actions: <Widget>[
          IconButton(
            tooltip: l10n.actionRefresh,
            onPressed: state.loading
                ? null
                : () => unawaited(controller.refresh()),
            icon: state.loading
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
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.lg,
                AppSpacing.sm,
                AppSpacing.lg,
                AppSpacing.sm,
              ),
              child: TextField(
                controller: _search,
                onChanged: _onSearchChanged,
                decoration: InputDecoration(
                  hintText: l10n.debtsSearchHint,
                  prefixIcon: const Icon(Icons.search, size: 20),
                  isDense: true,
                ),
              ),
            ),
            if (state.offline)
              _OfflineBanner(onRetry: () => unawaited(controller.refresh()))
            else if (failure != null && failureKind == DebtFailureKind.other)
              _ErrorBanner(
                message: localizeFailure(l10n, failure),
                onRetry: () => unawaited(controller.refresh()),
                onClose: controller.clearFailure,
              ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: controller.refresh,
                child: CustomScrollView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  slivers: <Widget>[
                    if (state.rows.isNotEmpty)
                      SliverToBoxAdapter(
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(
                            AppSpacing.lg,
                            AppSpacing.sm,
                            AppSpacing.lg,
                            0,
                          ),
                          child: _TotalsCard(totals: state.totals),
                        ),
                      ),
                    if (failureKind == DebtFailureKind.forbidden)
                      SliverFillRemaining(
                        hasScrollBody: false,
                        child: _DebtNotice(
                          icon: Icons.lock_outline,
                          title: l10n.debtsAccessDeniedTitle,
                          body: l10n.debtsAccessDeniedBody,
                        ),
                      )
                    else if (failureKind == DebtFailureKind.notFound)
                      SliverFillRemaining(
                        hasScrollBody: false,
                        child: _DebtNotice(
                          icon: Icons.search_off,
                          title: l10n.debtsNotFound,
                          body: l10n.debtsNotFoundBody,
                          onRetry: () => unawaited(controller.refresh()),
                        ),
                      )
                    else if (state.loading && state.rows.isEmpty)
                      const SliverFillRemaining(
                        hasScrollBody: false,
                        child: Center(child: CircularProgressIndicator()),
                      )
                    else if (state.rows.isEmpty && failure == null)
                      SliverFillRemaining(
                        hasScrollBody: false,
                        child: _DebtNotice(
                          icon: Icons.account_balance_wallet_outlined,
                          title: l10n.debtsEmpty,
                          body: l10n.debtsEmptyBody,
                        ),
                      )
                    else
                      SliverPadding(
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.lg,
                          AppSpacing.sm,
                          AppSpacing.lg,
                          AppSpacing.sm,
                        ),
                        sliver: SliverList.separated(
                          itemCount: state.rows.length,
                          separatorBuilder: (context, index) =>
                              const SizedBox(height: AppSpacing.sm),
                          itemBuilder: (context, index) {
                            final row = state.rows[index];
                            return _DebtCard(
                              row: row,
                              onTap: () => context.push(
                                AppRoutes.debtDetail(row.orderId),
                              ),
                            );
                          },
                        ),
                      ),
                    if (state.rows.isNotEmpty)
                      SliverPadding(
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.lg,
                          AppSpacing.sm,
                          AppSpacing.lg,
                          AppSpacing.xl,
                        ),
                        sliver: SliverToBoxAdapter(
                          child: _LoadMoreFooter(
                            state: state,
                            onLoadMore: () => unawaited(controller.loadMore()),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DebtCard extends StatelessWidget {
  const _DebtCard({required this.row, required this.onTap});

  final DebtRow row;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    final name = row.customerName.isEmpty
        ? row.customerPhone
        : row.customerName;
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
                  Icons.account_balance_wallet_outlined,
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
                      name.isEmpty ? '—' : name,
                      style: theme.textTheme.titleSmall,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (row.customerPhone.isNotEmpty)
                      Text(
                        row.customerPhone,
                        textDirection: TextDirection.ltr,
                        textAlign: TextAlign.right,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: muted,
                        ),
                      ),
                    if (row.orderNumber.isNotEmpty)
                      Text(
                        '${l10n.debtsOrderNumber}: ${row.orderNumber}',
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: muted,
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: <Widget>[
                  Text(
                    formatToman(row.balance),
                    style: theme.textTheme.labelLarge?.copyWith(
                      color: row.settled
                          ? AppColors.successFor(theme.brightness)
                          : AppColors.dangerFor(theme.brightness),
                    ),
                  ),
                  Text(
                    row.settled ? l10n.debtsSettledFully : l10n.debtsBalance,
                    style: theme.textTheme.labelSmall?.copyWith(color: muted),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _TotalsCard extends StatelessWidget {
  const _TotalsCard({required this.totals});

  final DebtTotals totals;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Row(
          children: <Widget>[
            _TotalsCell(
              label: l10n.debtsSummaryCount,
              value: formatCount(totals.count),
            ),
            _TotalsCell(
              label: l10n.debtsSummaryPaid,
              value: formatToman(totals.paid),
            ),
            _TotalsCell(
              label: l10n.debtsSummaryBalance,
              value: formatToman(totals.balance),
              strong: true,
            ),
          ],
        ),
      ),
    );
  }
}

class _TotalsCell extends StatelessWidget {
  const _TotalsCell({
    required this.label,
    required this.value,
    this.strong = false,
  });

  final String label;
  final String value;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            label,
            style: theme.textTheme.labelSmall?.copyWith(
              color: AppColors.textMutedFor(theme.brightness),
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            value,
            style: strong
                ? theme.textTheme.titleSmall?.copyWith(
                    color: AppColors.brandTextFor(theme.brightness),
                  )
                : theme.textTheme.labelLarge,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }
}

class _LoadMoreFooter extends StatelessWidget {
  const _LoadMoreFooter({required this.state, required this.onLoadMore});

  final DebtsState state;
  final VoidCallback onLoadMore;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    final failure = state.loadMoreFailure;
    if (state.loadingMore) {
      return Semantics(
        liveRegion: true,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
              const SizedBox(width: AppSpacing.sm),
              Flexible(
                child: Text(
                  l10n.debtsLoadingMore,
                  style: theme.textTheme.bodySmall?.copyWith(color: muted),
                ),
              ),
            ],
          ),
        ),
      );
    }
    if (failure != null) {
      return Semantics(
        liveRegion: true,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              localizeFailure(l10n, failure),
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall?.copyWith(
                color: AppColors.dangerFor(theme.brightness),
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            OutlinedButton.icon(
              onPressed: onLoadMore,
              icon: const Icon(Icons.refresh, size: 18),
              label: Text(l10n.actionRetry),
            ),
          ],
        ),
      );
    }
    if (state.hasMore || state.page == 0) {
      return OutlinedButton(
        onPressed: onLoadMore,
        child: Text(l10n.debtsLoadMore),
      );
    }
    return Text(
      l10n.debtsEndOfList,
      textAlign: TextAlign.center,
      style: theme.textTheme.bodySmall?.copyWith(color: muted),
    );
  }
}

/// حالت تمام‌صفحه برای ۴۰۳/۴۰۴/خالی.
class _DebtNotice extends StatelessWidget {
  const _DebtNotice({
    required this.icon,
    required this.title,
    required this.body,
    this.onRetry,
  });

  final IconData icon;
  final String title;
  final String body;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Container(
              width: 64,
              height: 64,
              decoration: BoxDecoration(
                color: AppColors.brandSoft.withValues(alpha: 0.45),
                borderRadius: BorderRadius.circular(AppRadius.lg),
                border: Border.all(
                  color: AppColors.sage.withValues(alpha: 0.5),
                ),
              ),
              alignment: Alignment.center,
              child: Icon(icon, color: AppColors.brandDeep, size: 30),
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              title,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleSmall,
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              body,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall?.copyWith(
                color: AppColors.textMutedFor(theme.brightness),
              ),
            ),
            if (onRetry != null) ...<Widget>[
              const SizedBox(height: AppSpacing.md),
              OutlinedButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh, size: 18),
                label: Text(l10n.actionRetry),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _OfflineBanner extends StatelessWidget {
  const _OfflineBanner({required this.onRetry});

  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Container(
      margin: const EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.sm,
        AppSpacing.lg,
        0,
      ),
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.danger.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: AppColors.danger.withValues(alpha: 0.4)),
      ),
      child: Row(
        children: <Widget>[
          const Icon(Icons.wifi_off, color: AppColors.danger, size: 18),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              l10n.debtsOffline,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ),
          TextButton(onPressed: onRetry, child: Text(l10n.actionRetry)),
        ],
      ),
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  const _ErrorBanner({
    required this.message,
    required this.onRetry,
    required this.onClose,
  });

  final String message;
  final VoidCallback onRetry;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Container(
      margin: const EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.sm,
        AppSpacing.lg,
        0,
      ),
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.danger.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: AppColors.danger.withValues(alpha: 0.4)),
      ),
      child: Row(
        children: <Widget>[
          const Icon(Icons.error_outline, color: AppColors.danger, size: 18),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(message, style: Theme.of(context).textTheme.bodySmall),
          ),
          TextButton(onPressed: onRetry, child: Text(l10n.actionRetry)),
          IconButton(
            tooltip: l10n.actionDismissNotice,
            onPressed: onClose,
            icon: const Icon(Icons.close, size: 16),
          ),
        ],
      ),
    );
  }
}
