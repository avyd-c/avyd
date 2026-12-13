import 'dart:async';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/debts/debt_access.dart';
import 'package:avyd_mobile/core/debts/debt_amount.dart';
import 'package:avyd_mobile/core/debts/debt_models.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/debts/debts_controller.dart';
import 'package:avyd_mobile/features/orders/widgets/status_chip.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

// ─────────────────────────────────────────────────────────────────────────────
// جزئیات یک بدهی + تسویه (#226).
//
// * مبلغ فقط در `State` محلی است؛ ۴۰۱ و بازگشت به لاگین آن را پاک نمی‌کند.
// * اعتبارسنجی قبل از تأیید و دوباره در کنترلر/سرور: مثبت، عدد صحیح و
//   <= مانده بدهی (`backend/src/order/dto/settle-debt.dto.ts`).
// * دکمهٔ تسویه تا پایان درخواست غیرفعال است (تک‌نویس).
// ─────────────────────────────────────────────────────────────────────────────

class DebtDetailScreen extends ConsumerStatefulWidget {
  const DebtDetailScreen({required this.orderId, super.key});

  final String orderId;

  @override
  ConsumerState<DebtDetailScreen> createState() => _DebtDetailScreenState();
}

class _DebtDetailScreenState extends ConsumerState<DebtDetailScreen> {
  final TextEditingController _amount = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(
        ref.read(debtsControllerProvider.notifier).openDetail(widget.orderId),
      );
    });
  }

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(debtsControllerProvider);
    final controller = ref.read(debtsControllerProvider.notifier);
    final raw = state.detail;
    final detail =
        raw != null &&
            (raw.debt.orderId.isEmpty || raw.debt.orderId == widget.orderId)
        ? raw
        : null;

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.debtsDetailTitle),
        leading: IconButton(
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          onPressed: () {
            controller.clearDetail();
            if (context.canPop()) {
              context.pop();
            } else {
              context.go(AppRoutes.debts);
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
            final failure = state.detailFailure;
            if (detail == null && failure != null) {
              final kind = state.detailFailureKind;
              if (kind == DebtFailureKind.forbidden) {
                return _DetailNotice(
                  icon: Icons.lock_outline,
                  title: l10n.debtsAccessDeniedTitle,
                  body: l10n.debtsAccessDeniedBody,
                );
              }
              if (kind == DebtFailureKind.notFound) {
                return _DetailNotice(
                  icon: Icons.search_off,
                  title: l10n.debtsNotFound,
                  body: l10n.debtsNotFoundBody,
                  onRetry: () =>
                      unawaited(controller.openDetail(widget.orderId)),
                );
              }
              return _DetailNotice(
                icon: Icons.error_outline,
                title: localizeFailure(l10n, failure),
                body: l10n.debtsDetailLoadFailedBody,
                onRetry: () => unawaited(controller.openDetail(widget.orderId)),
              );
            }
            if (detail == null) {
              return _DetailNotice(
                icon: Icons.account_balance_wallet_outlined,
                title: l10n.debtsNotFound,
                body: l10n.debtsNotFoundBody,
              );
            }
            return _DetailBody(
              detail: detail,
              orderId: widget.orderId,
              amount: _amount,
              onAmountChanged: (_) => setState(() {}),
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
    required this.orderId,
    required this.amount,
    required this.onAmountChanged,
  });

  final DebtDetail detail;
  final String orderId;
  final TextEditingController amount;
  final ValueChanged<String> onAmountChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final state = ref.watch(debtsControllerProvider);
    final balance = detail.debt.balance;
    final amountError = amount.text.trim().isEmpty
        ? null
        : validateSettlementAmount(amount.text, balance: balance);
    final canSettle =
        !state.settling &&
        balance > 0 &&
        amountError == null &&
        amount.text.trim().isNotEmpty;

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
                        detail.order.customerName.isEmpty
                            ? detail.debt.customerPhone
                            : detail.order.customerName,
                        style: theme.textTheme.titleMedium,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    if (detail.order.status.isNotEmpty)
                      StatusChip(status: detail.order.status),
                  ],
                ),
                if (detail.debt.customerPhone.isNotEmpty)
                  _InfoRow(
                    label: l10n.debtsPhone,
                    value: detail.debt.customerPhone,
                    ltr: true,
                  ),
                if (detail.order.orderNumber.isNotEmpty)
                  _InfoRow(
                    label: l10n.debtsOrderNumber,
                    value: detail.order.orderNumber,
                  ),
                const Divider(height: AppSpacing.xl),
                _InfoRow(
                  label: l10n.debtsTotal,
                  value: formatToman(detail.debt.total),
                ),
                _InfoRow(
                  label: l10n.debtsPaid,
                  value: formatToman(detail.debt.paid),
                ),
                _InfoRow(
                  label: l10n.debtsBalance,
                  value: formatToman(balance),
                  strong: true,
                  valueColor: balance <= 0
                      ? AppColors.successFor(theme.brightness)
                      : AppColors.dangerFor(theme.brightness),
                ),
                const SizedBox(height: AppSpacing.md),
                OutlinedButton.icon(
                  // مقصد در شاخهٔ دیگری از پوسته است (سفارش‌ها)؛ مثل ابزارهای
                  // سفارش‌ها با `go` می‌رویم، نه push، تا IndexedStack دو
                  // شاخه را هم‌زمان باز نکند.
                  onPressed: () => context.go(AppRoutes.orderDetail(orderId)),
                  icon: const Icon(Icons.receipt_long_outlined, size: 18),
                  label: Text(l10n.debtsViewOrder),
                ),
              ],
            ),
          ),
        ),
        if (detail.history.isNotEmpty) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Text(l10n.debtsHistory, style: theme.textTheme.titleSmall),
                  const SizedBox(height: AppSpacing.sm),
                  for (final entry in detail.history)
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
        const SizedBox(height: AppSpacing.md),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(l10n.debtsSettleTitle, style: theme.textTheme.titleSmall),
                const SizedBox(height: AppSpacing.md),
                if (balance <= 0)
                  Row(
                    children: <Widget>[
                      Icon(
                        Icons.check_circle_outline,
                        color: AppColors.successFor(theme.brightness),
                        size: 20,
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(child: Text(l10n.debtsSettledFully)),
                    ],
                  )
                else ...<Widget>[
                  TextField(
                    controller: amount,
                    keyboardType: TextInputType.number,
                    textDirection: TextDirection.ltr,
                    onChanged: onAmountChanged,
                    decoration: InputDecoration(
                      labelText: l10n.debtsSettleAmountLabel,
                      hintText: l10n.debtsSettleAmountHint,
                      isDense: true,
                      errorText: amountError == null
                          ? null
                          : _amountErrorLabel(l10n, amountError),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  FilledButton.icon(
                    onPressed: canSettle
                        ? () => unawaited(
                            _confirmAndSettle(context, ref, l10n, detail),
                          )
                        : null,
                    icon: state.settling
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.payments_outlined, size: 18),
                    label: Text(l10n.debtsSettleAction),
                  ),
                ],
                if (state.settleFailure != null) ...<Widget>[
                  const SizedBox(height: AppSpacing.md),
                  _SettleFailure(
                    message: _settleFailureLabel(
                      l10n,
                      state.settleFailureKind,
                      state.settleFailure!,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }

  Future<void> _confirmAndSettle(
    BuildContext context,
    WidgetRef ref,
    AppLocalizations l10n,
    DebtDetail detail,
  ) async {
    final parsed = parseSettlementAmount(amount.text);
    if (parsed == null) {
      return;
    }
    final customer = detail.order.customerName.isEmpty
        ? detail.debt.customerPhone
        : detail.order.customerName;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(l10n.debtsSettleConfirmTitle),
        content: Text(
          l10n.debtsSettleConfirmBody(formatToman(parsed), customer),
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(l10n.actionCancel),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(l10n.actionConfirm),
          ),
        ],
      ),
    );
    if (!context.mounted || confirmed != true) {
      return;
    }
    final ok = await ref
        .read(debtsControllerProvider.notifier)
        .settle(orderId: orderId, amount: parsed);
    if (!context.mounted || !ok) {
      return;
    }
    amount.clear();
    onAmountChanged('');
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(l10n.debtsSettleSuccess)));
  }
}

/// متن خطای مبلغ — توکن `core` را به l10n نگاشت می‌کند.
String _amountErrorLabel(AppLocalizations l10n, SettlementAmountError error) =>
    switch (error) {
      SettlementAmountError.required => l10n.debtsAmountRequired,
      SettlementAmountError.invalid => l10n.debtsAmountInvalid,
      SettlementAmountError.notPositive => l10n.debtsAmountPositive,
      SettlementAmountError.exceedsBalance => l10n.debtsAmountExceeds,
      SettlementAmountError.tooLarge => l10n.debtsAmountTooLarge,
    };

/// خطای تسویه: ۴۰۳/۴۰۴ حالت روشن فارسی، بقیه پیام سرور/دستهٔ خطا.
String _settleFailureLabel(
  AppLocalizations l10n,
  DebtFailureKind kind,
  ApiFailure failure,
) => switch (kind) {
  DebtFailureKind.forbidden => l10n.debtsAccessDeniedBody,
  DebtFailureKind.notFound => l10n.debtsNotFoundBody,
  DebtFailureKind.other => localizeFailure(l10n, failure),
};

class _InfoRow extends StatelessWidget {
  const _InfoRow({
    required this.label,
    required this.value,
    this.ltr = false,
    this.strong = false,
    this.valueColor,
  });

  final String label;
  final String value;
  final bool ltr;
  final bool strong;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final style = strong
        ? theme.textTheme.titleSmall
        : theme.textTheme.labelLarge;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
      child: Row(
        children: <Widget>[
          SizedBox(
            width: 110,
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
              style: valueColor == null
                  ? style
                  : style?.copyWith(color: valueColor),
            ),
          ),
        ],
      ),
    );
  }
}

class _SettleFailure extends StatelessWidget {
  const _SettleFailure({required this.message});

  final String message;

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
        ],
      ),
    );
  }
}

class _DetailNotice extends StatelessWidget {
  const _DetailNotice({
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
            Icon(icon, color: AppColors.brandDeep, size: 36),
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
