import 'package:flutter/material.dart';

import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

/// نشان وضعیت هفت‌رنگ — آینهٔ `orderStatusBadge` وب.
///
/// رنگ‌ها از `StatusPalette` (هر دو تم) می‌آیند؛ متن از `lib/l10n`. وضعیت
/// ناشناخته خاکستری خنثی می‌گیرد تا معلوم باشد، نه نامرئی.
class StatusChip extends StatelessWidget {
  const StatusChip({required this.status, super.key});

  final String status;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final brightness = Theme.of(context).brightness;
    final orderStatus = _parse(status);
    final palette = orderStatus == null
        ? StatusPalette.of(OrderStatus.completed, brightness)
        : StatusPalette.of(orderStatus, brightness);
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        color: palette.background,
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Text(
        statusLabel(l10n, status),
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: palette.foreground,
          fontWeight: FontWeight.w500,
        ),
      ),
    );
  }
}

/// برچسب فارسی/انگلیسی وضعیت — آینهٔ `ORDER_STATUS_FA` وب.
String statusLabel(AppLocalizations l10n, String status) => switch (status) {
  'pending' => l10n.orderStatusPending,
  'confirmed' => l10n.orderStatusConfirmed,
  'preparing' => l10n.orderStatusPreparing,
  'ready' => l10n.orderStatusReady,
  'served' => l10n.orderStatusServed,
  'completed' => l10n.orderStatusCompleted,
  'cancelled' => l10n.orderStatusCancelled,
  _ => status,
};

/// برچسب نوع سفارش.
String orderTypeLabelOf(AppLocalizations l10n, String type) => switch (type) {
  'dine_in' => l10n.orderTypeDineIn,
  'takeaway' => l10n.orderTypeTakeaway,
  'delivery' => l10n.orderTypeDelivery,
  _ => type,
};

/// برچسب دکمهٔ «قدم بعدی» — آینهٔ `STATUS_ACTION_LABEL` وب.
String statusActionLabel(AppLocalizations l10n, String to) => switch (to) {
  'confirmed' => l10n.orderActionConfirmed,
  'preparing' => l10n.orderActionPreparing,
  'ready' => l10n.orderActionReady,
  'served' => l10n.orderActionServed,
  'completed' => l10n.orderActionCompleted,
  'cancelled' => l10n.orderActionCancelled,
  _ => to,
};

OrderStatus? _parse(String status) {
  for (final value in OrderStatus.values) {
    if (value.name == status) {
      return value;
    }
  }
  return null;
}
