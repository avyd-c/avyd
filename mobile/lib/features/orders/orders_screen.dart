import 'dart:async';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/notifications/notification_center.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/core/validation/search_query.dart';
import 'package:avyd_mobile/features/orders/orders_controller.dart';
import 'package:avyd_mobile/features/orders/widgets/order_card.dart';
import 'package:avyd_mobile/features/orders/widgets/orders_tools_sheet.dart';
import 'package:avyd_mobile/features/orders/widgets/status_chip.dart';
import 'package:avyd_mobile/features/orders/widgets/summary_cards.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

// ─────────────────────────────────────────────────────────────────────────────
// فهرست سفارش‌ها + کارت‌های خلاصهٔ امروز (فاز ۱.۱) + پول زنده (۱.۴/۱.۵).
//
// * پولر در `OrdersController` است؛ این صفحه فقط چرخهٔ عمر (پیش‌زمینه) را وصل
//   می‌کند و تازه‌ها را با `SnackBar` + `NotificationCenter` اعلام می‌کند.
// * فرم جستجو در `State` می‌ماند، نه در کنترلر — پس ۴۰۱ و بازگشت به لاگین
//   چیزی را از دست نمی‌دهد (پذیرش فاز ۱).
// ─────────────────────────────────────────────────────────────────────────────

const List<String> _statusOptions = <String>[
  '',
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
  'completed',
  'cancelled',
];

const List<String> _typeOptions = <String>[
  '',
  'dine_in',
  'takeaway',
  'delivery',
];

class OrdersScreen extends ConsumerStatefulWidget {
  const OrdersScreen({super.key});

  @override
  ConsumerState<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends ConsumerState<OrdersScreen>
    with WidgetsBindingObserver {
  final ScrollController _list = ScrollController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // شروع بارگذاری بعد از اولین فریم تا `ref` آماده باشد.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(ref.read(ordersControllerProvider.notifier).start());
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _list.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // پس‌زمینه → پولر هیچ درخواستی نمی‌زند؛ بازگشت → یک دور فوری.
    ref
        .read(ordersControllerProvider.notifier)
        .setForeground(state == AppLifecycleState.resumed);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(ordersControllerProvider);
    final controller = ref.read(ordersControllerProvider.notifier);

    // تازه‌ها: یک‌بار SnackBar + انتشار در گذرگاه اعلان.
    ref.listen<OrdersState>(ordersControllerProvider, (previous, next) {
      final fresh = next.recentFresh;
      if (fresh.isNotEmpty && previous?.recentFresh != fresh) {
        _announceFresh(fresh);
      }
    });

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.ordersTitle),
        actions: <Widget>[
          IconButton(
            tooltip: l10n.ordersTools,
            onPressed: () => OrdersToolsSheet.show(context),
            icon: const Icon(Icons.tune, size: 20),
          ),
          IconButton(
            tooltip: l10n.actionRefresh,
            onPressed: state.refreshing
                ? null
                : () => unawaited(controller.refresh()),
            icon: state.refreshing
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh, size: 20),
          ),
          IconButton(
            tooltip: l10n.actionLogout,
            onPressed: () async {
              final confirmed = await showDialog<bool>(
                context: context,
                builder: (dialogContext) => AlertDialog(
                  title: Text(l10n.actionLogout),
                  actions: <Widget>[
                    TextButton(
                      onPressed: () =>
                          Navigator.of(dialogContext).pop(false),
                      child: Text(l10n.actionCancel),
                    ),
                    FilledButton(
                      onPressed: () =>
                          Navigator.of(dialogContext).pop(true),
                      child: Text(l10n.actionLogout),
                    ),
                  ],
                ),
              );
              if (!mounted || confirmed != true) {
                return;
              }
              await ref
                  .read(sessionControllerProvider.notifier)
                  .logout();
            },
            icon: const Icon(Icons.logout, size: 20),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            if (!state.online)
              _OfflineBanner(
                onRetry: () {
                  controller.setOnline(true);
                  unawaited(controller.refresh());
                },
              ),
            if (state.failure != null)
              _ErrorBanner(
                message: localizeFailure(l10n, state.failure!),
                hint: state.planLimited ? l10n.errorPlanUpgrade : null,
                onRetry: () {
                  // شکست بارگذاری فیلتر (page == 0) با refresh فید دوباره
                  // نمی‌شود؛ همان درخواست فهرست را دوباره بفرست.
                  if (state.page == 0) {
                    unawaited(controller.loadInitial(includeSummary: false));
                  } else {
                    unawaited(controller.refresh());
                  }
                },
                onClose: controller.clearFailure,
              ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: controller.refresh,
                child: CustomScrollView(
                  controller: _list,
                  // حتی وقتی محتوا از ویوپورت کوتاه‌تر است (حالت خالی/خطا)
                  // کشیدن برای تازه‌سازی ممکن بماند.
                  physics: const AlwaysScrollableScrollPhysics(),
                  slivers: <Widget>[
                    SliverToBoxAdapter(
                      child: Padding(
                        padding: const EdgeInsets.only(
                          top: AppSpacing.md,
                          bottom: AppSpacing.sm,
                        ),
                        child: OrderSummaryCards(summary: state.summary),
                      ),
                    ),
                    SliverToBoxAdapter(child: _Filters(l10n: l10n)),
                    if (state.loading && state.orders.isEmpty)
                      const SliverFillRemaining(
                        hasScrollBody: false,
                        child: Center(child: CircularProgressIndicator()),
                      )
                    // «سفارشی نیست» فقط بعد از یک دور موفق معنا دارد؛ با خطا،
                    // بنر بالای صفحه حرف آخر را می‌زند.
                    else if (state.orders.isEmpty && state.failure == null)
                      SliverFillRemaining(
                        hasScrollBody: false,
                        child: Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Container(
                                width: 64,
                                height: 64,
                                decoration: BoxDecoration(
                                  color: AppColors.brandSoft.withValues(
                                    alpha: 0.45,
                                  ),
                                  borderRadius: BorderRadius.circular(
                                    AppRadius.lg,
                                  ),
                                  border: Border.all(
                                    color: AppColors.sage.withValues(
                                      alpha: 0.5,
                                    ),
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: const Icon(
                                  Icons.receipt_long_outlined,
                                  color: AppColors.brandDeep,
                                  size: 30,
                                ),
                              ),
                              const SizedBox(height: AppSpacing.md),
                              Text(
                                state.loading
                                    ? l10n.ordersLoading
                                    : l10n.ordersEmpty,
                                style: Theme.of(context).textTheme.bodyMedium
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
                    else
                      SliverPadding(
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.lg,
                          AppSpacing.sm,
                          AppSpacing.lg,
                          AppSpacing.sm,
                        ),
                        sliver: SliverList.separated(
                          itemCount: state.orders.length,
                          separatorBuilder: (context, index) =>
                              const SizedBox(height: AppSpacing.sm),
                          itemBuilder: (context, index) {
                            final item = state.orders[index];
                            return OrderCard(
                              item: item,
                              onTap: () =>
                                  context.push('/orders/${item.id}'),
                            );
                          },
                        ),
                      ),
                    if (state.orders.isNotEmpty)
                      SliverPadding(
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.lg,
                          AppSpacing.sm,
                          AppSpacing.lg,
                          88,
                        ),
                        sliver: SliverToBoxAdapter(
                          child: _LoadMoreFooter(
                            state: state,
                            onLoadMore: () =>
                                unawaited(controller.loadMore()),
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
      floatingActionButton: state.freshCount > 0
          ? FloatingActionButton.extended(
              tooltip: l10n.ordersNewOrder,
              onPressed: _scrollToTop,
              icon: const Icon(Icons.arrow_upward, size: 20),
              label: Text(
                '${l10n.ordersNewOrder} · ${formatCount(state.freshCount)}',
              ),
            )
          : FloatingActionButton(
              tooltip: l10n.ordersTools,
              onPressed: () => OrdersToolsSheet.show(context),
              child: const Icon(Icons.tune, size: 22),
            ),
    );
  }

  void _scrollToTop() {
    ref.read(ordersControllerProvider.notifier).markFreshSeen();
    if (_list.hasClients) {
      unawaited(
        _list.animateTo(
          0,
          duration: AppMotion.resolve(
            AppMotion.short,
            reducedMotion:
                MediaQuery.disableAnimationsOf(context),
          ),
          curve: Curves.easeOut,
        ),
      );
    }
  }

  void _announceFresh(List<OrderFeedItem> fresh) {
    if (!mounted) {
      return;
    }
    final l10n = AppLocalizations.of(context);
    final first = fresh.first;
    final message = fresh.length == 1
        ? l10n.ordersNewArrived(first.orderNumber)
        : '${l10n.ordersNewArrived(first.orderNumber)} · ${formatCount(fresh.length)}';
    // گذرگاه اعلان: صفحه‌های دیگر هم می‌شنوند (بنر، صدا، ...).
    ref
        .read(notificationCenterProvider)
        .publish(
          NotificationEvent(
            kind: NotificationKind.orderCreated,
            title: l10n.ordersNewOrder,
            body: message,
            at: DateTime.now(),
            orderId: first.id,
          ),
        );
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message),
          behavior: SnackBarBehavior.floating,
          action: SnackBarAction(
            label: l10n.actionDismissNotice,
            onPressed: _scrollToTop,
          ),
        ),
      );
  }
}

class _Filters extends ConsumerStatefulWidget {
  const _Filters({required this.l10n});

  final AppLocalizations l10n;

  @override
  ConsumerState<_Filters> createState() => _FiltersState();
}

class _FiltersState extends ConsumerState<_Filters> {
  final TextEditingController _searchController = TextEditingController();
  final FocusNode _searchFocus = FocusNode();
  String _lastSearch = '';

  @override
  void initState() {
    super.initState();
    final initial = ref.read(ordersControllerProvider).search;
    _searchController.text = initial;
    _lastSearch = initial;
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(ordersControllerProvider);
    final controller = ref.read(ordersControllerProvider.notifier);
    final shouldSync =
        state.search != _lastSearch &&
        (!_searchFocus.hasFocus || state.search.isEmpty);
    if (shouldSync) {
      _searchController.text = state.search;
      _searchController.selection = TextSelection.collapsed(
        offset: state.search.length,
      );
    }
    _lastSearch = state.search;
    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.lg,
        vertical: AppSpacing.sm,
      ),
      child: Column(
        children: <Widget>[
          TextField(
            controller: _searchController,
            focusNode: _searchFocus,
            inputFormatters: <TextInputFormatter>[
              LengthLimitingTextInputFormatter(searchQueryMaxLength),
            ],
            onChanged: (value) => unawaited(_debouncedSearch(value)),
            decoration: InputDecoration(
              hintText: widget.l10n.ordersSearchHint,
              prefixIcon: const Icon(Icons.search, size: 20),
              isDense: true,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: <Widget>[
              Expanded(
                child: DropdownButtonFormField<String>(
                  // FormFieldState مقدار initialValue را بعد از اولین ساخت
                  // نادیده می‌گیرد؛ کلید با مقدار عوض می‌شود تا بازنشانی
                  // بیرونی (شیت ابزارها) در نمایش هم دیده شود.
                  key: ValueKey<String>(state.statusFilter),
                  initialValue: state.statusFilter,
                  decoration: InputDecoration(
                    labelText: widget.l10n.ordersFilterStatus,
                    isDense: true,
                  ),
                  items: <DropdownMenuItem<String>>[
                    for (final value in _statusOptions)
                      DropdownMenuItem<String>(
                        value: value,
                        child: Text(
                          value.isEmpty
                              ? widget.l10n.ordersAll
                              : statusLabel(widget.l10n, value),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: (value) => unawaited(
                    controller.setFilters(status: value ?? ''),
                  ),
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: DropdownButtonFormField<String>(
                  key: ValueKey<String>(state.typeFilter),
                  initialValue: state.typeFilter,
                  decoration: InputDecoration(
                    labelText: widget.l10n.ordersFilterType,
                    isDense: true,
                  ),
                  items: <DropdownMenuItem<String>>[
                    for (final value in _typeOptions)
                      DropdownMenuItem<String>(
                        value: value,
                        child: Text(
                          value.isEmpty
                              ? widget.l10n.ordersAll
                              : orderTypeLabelOf(widget.l10n, value),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: (value) => unawaited(
                    controller.setFilters(type: value ?? ''),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Timer? _timer;

  Future<void> _debouncedSearch(String value) async {
    _timer?.cancel();
    _timer = Timer(const Duration(milliseconds: 400), () {
      unawaited(
        ref.read(ordersControllerProvider.notifier).setFilters(search: value),
      );
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _searchController.dispose();
    _searchFocus.dispose();
    super.dispose();
  }
}

/// پایین فهرست: بارگذاری صفحهٔ بعد، خطا با تلاش دوباره، یا پایان فهرست.
class _LoadMoreFooter extends StatelessWidget {
  const _LoadMoreFooter({required this.state, required this.onLoadMore});

  final OrdersState state;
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
                  l10n.ordersLoadingMore,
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
        child: Text(l10n.ordersLoadMore),
      );
    }
    return Text(
      l10n.ordersEndOfList,
      textAlign: TextAlign.center,
      style: theme.textTheme.bodySmall?.copyWith(color: muted),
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
              l10n.ordersOffline,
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
    this.hint,
  });

  final String message;

  /// راهنمای تکمیلی (مثلاً ارتقای پلن برای ۴۰۳).
  final String? hint;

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
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(message, style: Theme.of(context).textTheme.bodySmall),
                if (hint != null) ...<Widget>[
                  const SizedBox(height: 4),
                  Row(
                    children: <Widget>[
                      Icon(
                        Icons.workspace_premium_outlined,
                        size: 14,
                        color: Theme.of(context).colorScheme.primary,
                      ),
                      const SizedBox(width: 4),
                      Expanded(
                        child: Text(
                          hint!,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(
                                color: Theme.of(context).colorScheme.primary,
                              ),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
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
