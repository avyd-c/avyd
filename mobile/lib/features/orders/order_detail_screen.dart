import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/orders/order_models.dart';
import 'package:avyd_mobile/core/orders/order_status.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/orders/orders_controller.dart';
import 'package:avyd_mobile/features/orders/widgets/status_chip.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

// ─────────────────────────────────────────────────────────────────────────────
// جزئیات سفارش (فاز ۱.۲) + دکمه‌های «قدم بعدی مجاز» (فاز ۱.۳).
//
// * فرم دلیل لغو در `State` می‌ماند — ۴۰۱ و بازگشت به لاگین آن را پاک نمی‌کند.
// * لغو تنها گذاری است که تأیید می‌خواهد (مثل وب).
// ─────────────────────────────────────────────────────────────────────────────

class OrderDetailScreen extends ConsumerStatefulWidget {
  const OrderDetailScreen({required this.orderId, super.key});

  final String orderId;

  @override
  ConsumerState<OrderDetailScreen> createState() => _OrderDetailScreenState();
}

class _OrderDetailScreenState extends ConsumerState<OrderDetailScreen> {
  final TextEditingController _cancelReason = TextEditingController();
  bool _confirmCancel = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(
        ref.read(ordersControllerProvider.notifier).selectOrder(widget.orderId),
      );
    });
  }

  @override
  void dispose() {
    _cancelReason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(ordersControllerProvider);
    final controller = ref.read(ordersControllerProvider.notifier);
    final detail = state.detail != null && state.detail!.id == widget.orderId
        ? state.detail
        : null;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          detail == null ? l10n.ordersDetail : detail.orderNumber,
        ),
        leading: IconButton(
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          onPressed: () {
            controller.clearDetail();
            if (context.canPop()) {
              context.pop();
            } else {
              context.go('/orders');
            }
          },
          icon: const Icon(Icons.arrow_forward, size: 20),
        ),
      ),
      body: SafeArea(
        child: Builder(
          builder: (context) {
            if (state.detailLoading && detail == null) {
              return const Center(child: CircularProgressIndicator());
            }
            if (state.detailFailure != null && detail == null) {
              return Center(
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.xl),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Text(
                        localizeFailure(l10n, state.detailFailure!),
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      FilledButton(
                        onPressed: () => unawaited(
                          controller.selectOrder(widget.orderId),
                        ),
                        child: Text(l10n.actionRetry),
                      ),
                    ],
                  ),
                ),
              );
            }
            if (detail == null) {
              return Center(child: Text(l10n.ordersEmpty));
            }
            return _DetailBody(
              detail: detail,
              cancelReason: _cancelReason,
              confirmCancel: _confirmCancel,
              onConfirmCancelChanged: (value) =>
                  setState(() => _confirmCancel = value),
              onCancelReasonChanged: (_) => setState(() {}),
            );
          },
        ),
      ),
    );
  }
}

class _DetailBody extends ConsumerWidget {
  const _DetailBody({
    required this.detail,
    required this.cancelReason,
    required this.confirmCancel,
    required this.onConfirmCancelChanged,
    required this.onCancelReasonChanged,
  });

  final OrderDetail detail;
  final TextEditingController cancelReason;
  final bool confirmCancel;
  final ValueChanged<bool> onConfirmCancelChanged;
  final ValueChanged<String> onCancelReasonChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final state = ref.watch(ordersControllerProvider);
    final controller = ref.read(ordersControllerProvider.notifier);
    final next = ownerAllowedNext(detail.status);

    return ListView(
      padding: const EdgeInsets.all(AppSpacing.lg),
      children: <Widget>[
        Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        detail.orderNumber,
                        textDirection: TextDirection.ltr,
                        textAlign: TextAlign.right,
                        style: theme.textTheme.titleMedium,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    StatusChip(status: detail.status),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                Wrap(
                  spacing: AppSpacing.sm,
                  children: <Widget>[
                    Chip(
                      label: Text(orderTypeLabelOf(l10n, detail.type)),
                      visualDensity: VisualDensity.compact,
                    ),
                    if (detail.table != null && detail.table!.isNotEmpty)
                      Chip(
                        label: Text(l10n.ordersFromTable(detail.table!)),
                        visualDensity: VisualDensity.compact,
                      ),
                  ],
                ),
                const SizedBox(height: AppSpacing.md),
                _Row(
                  label: l10n.ordersCustomer,
                  value: detail.customerName.isEmpty
                      ? '—'
                      : detail.customerName,
                ),
                if (detail.customerPhone != null &&
                    detail.customerPhone!.isNotEmpty)
                  _Row(
                    label: '+',
                    value: detail.customerPhone!,
                    ltr: true,
                  ),
                _Row(
                  label: l10n.ordersTotal,
                  value: formatToman(detail.total),
                ),
                if (detail.notes.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.sm),
                    child: Text(
                      '${l10n.ordersNotes}: ${detail.notes}',
                      style: theme.textTheme.bodySmall,
                    ),
                  ),
                if (detail.cancelReason.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.sm),
                    child: Text(
                      '${l10n.ordersCancelReason}: ${detail.cancelReason}',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: AppColors.dangerFor(theme.brightness),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(l10n.ordersItems, style: theme.textTheme.titleSmall),
                const SizedBox(height: AppSpacing.sm),
                for (final item in detail.items)
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: AppSpacing.xs,
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                item.nameSnapshot,
                                style: theme.textTheme.bodyMedium,
                              ),
                              Text(
                                formatToman(item.effectiveUnitPrice),
                                style: theme.textTheme.labelSmall?.copyWith(
                                  color: AppColors.textMutedFor(
                                    theme.brightness,
                                  ),
                                ),
                              ),
                              for (final opt in item.selectedOptions)
                                Text(
                                  '${opt.groupName}: ${opt.optionName} (+${formatToman(opt.priceDelta)})',
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    color: AppColors.textMutedFor(
                                      theme.brightness,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                        Text(
                          '× ${formatCount(item.qty)}',
                          style: theme.textTheme.labelMedium,
                        ),
                        const SizedBox(width: AppSpacing.md),
                        Text(
                          formatToman(item.lineTotal),
                          style: theme.textTheme.labelLarge,
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
        if (detail.statusHistory.isNotEmpty) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Text(l10n.ordersHistory, style: theme.textTheme.titleSmall),
                  const SizedBox(height: AppSpacing.sm),
                  for (final entry in detail.statusHistory)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        vertical: AppSpacing.xs,
                      ),
                      child: Row(
                        children: <Widget>[
                          const Icon(
                            Icons.circle,
                            size: 8,
                            color: AppColors.dashboard,
                          ),
                          const SizedBox(width: AppSpacing.sm),
                          Expanded(
                            child: Text(
                              '${statusLabel(l10n, entry.from)} ← ${statusLabel(l10n, entry.to)}',
                              style: theme.textTheme.labelMedium,
                            ),
                          ),
                          Text(
                            formatIsoDateTime(entry.at),
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: AppColors.textMutedFor(theme.brightness),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
        if (state.statusFailure != null) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          _StatusError(
            message: localizeFailure(l10n, state.statusFailure!),
            onClose: controller.clearStatusFailure,
            closeLabel: l10n.actionDismissNotice,
          ),
        ],
        if (next.isNotEmpty) ...<Widget>[
          const SizedBox(height: AppSpacing.lg),
          for (final to in next) ...<Widget>[
            if (to == 'cancelled')
              OutlinedButton.icon(
                onPressed: state.changing
                    ? null
                    : () => onConfirmCancelChanged(true),
                icon: const Icon(Icons.cancel_outlined, size: 18),
                label: Text(statusActionLabel(l10n, to)),
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.dangerFor(theme.brightness),
                  side: BorderSide(
                    color: AppColors.dangerFor(theme.brightness),
                  ),
                ),
              )
            else
              FilledButton.icon(
                onPressed: state.changing
                    ? null
                    : () => unawaited(
                        controller.changeStatus(
                          orderId: detail.id,
                          to: to,
                        ),
                      ),
                icon: state.statusChanging == to
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.check, size: 18),
                label: Text(statusActionLabel(l10n, to)),
              ),
            const SizedBox(height: AppSpacing.sm),
          ],
        ],
        if (confirmCancel) ...<Widget>[
          const SizedBox(height: AppSpacing.sm),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Text(l10n.ordersCancelTitle, style: theme.textTheme.titleSmall),
                  const SizedBox(height: AppSpacing.xs),
                  Text(l10n.ordersCancelBody, style: theme.textTheme.bodySmall),
                  const SizedBox(height: AppSpacing.md),
                  TextField(
                    controller: cancelReason,
                    maxLines: 3,
                    maxLength: 500,
                    onChanged: onCancelReasonChanged,
                    decoration: InputDecoration(
                      hintText: l10n.ordersCancelReasonHint,
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: FilledButton(
                          onPressed: state.changing
                              ? null
                              : () {
                                  onConfirmCancelChanged(false);
                                  unawaited(
                                    controller.changeStatus(
                                      orderId: detail.id,
                                      to: 'cancelled',
                                      note: cancelReason.text,
                                    ),
                                  );
                                },
                          style: FilledButton.styleFrom(
                            backgroundColor: AppColors.dangerStrong,
                          ),
                          child: Text(l10n.ordersConfirmCancel),
                        ),
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: OutlinedButton(
                          onPressed: () => onConfirmCancelChanged(false),
                          child: Text(l10n.actionCancel),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.label, required this.value, this.ltr = false});

  final String label;
  final String value;
  final bool ltr;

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
          Expanded(
            child: Text(
              value,
              textDirection: ltr ? TextDirection.ltr : null,
              textAlign: ltr ? TextAlign.right : null,
              style: theme.textTheme.labelLarge,
            ),
          ),
        ],
      ),
    );
  }
}

class _StatusError extends StatelessWidget {
  const _StatusError({
    required this.message,
    required this.onClose,
    required this.closeLabel,
  });

  final String message;
  final VoidCallback onClose;
  final String closeLabel;

  @override
  Widget build(BuildContext context) {
    return Container(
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
          IconButton(
            tooltip: closeLabel,
            onPressed: onClose,
            icon: const Icon(Icons.close, size: 16),
          ),
        ],
      ),
    );
  }
}
