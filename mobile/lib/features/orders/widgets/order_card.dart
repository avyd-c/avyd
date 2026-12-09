import 'package:flutter/material.dart';

import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/orders/widgets/status_chip.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

/// یک سطر سفارش — آینهٔ سطر جدول وب، ولی کارت `rounded-2xl`.
///
/// هدف لمسی کل سطر `>=48dp` است (کارت قابل لمس) و مبلغ با ارقام فارسی و واحد
/// تومان نمایش داده می‌شود؛ شمارهٔ سفارش لاتین و `ltr` می‌ماند تا کپی شود.
class OrderCard extends StatelessWidget {
  const OrderCard({
    required this.item,
    required this.onTap,
    super.key,
  });

  final OrderFeedItem item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(AppRadius.lg),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        begin: Alignment.topRight,
                        end: Alignment.bottomLeft,
                        colors: <Color>[
                          AppColors.brand,
                          AppColors.brandSoft,
                        ],
                      ),
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      item.customerName.isEmpty
                          ? '•'
                          : item.customerName.characters.first,
                      style: theme.textTheme.titleSmall?.copyWith(
                        color: AppColors.onBrand,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      item.orderNumber,
                      textDirection: TextDirection.ltr,
                      textAlign: TextAlign.right,
                      style: theme.textTheme.titleSmall,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  StatusChip(status: item.status),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      item.customerName.isEmpty
                          ? '—'
                          : item.customerName,
                      style: theme.textTheme.bodyMedium,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Text(
                    orderTypeLabelOf(l10n, item.type),
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: Theme.of(context).brightness == Brightness.dark
                          ? AppColors.textMutedDark
                          : AppColors.textMuted,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              Row(
                children: <Widget>[
                  if (item.table != null && item.table!.isNotEmpty)
                    Text(
                      l10n.ordersFromTable(item.table!),
                      style: theme.textTheme.labelMedium?.copyWith(
                        color: Theme.of(context).brightness == Brightness.dark
                          ? AppColors.textMutedDark
                          : AppColors.textMuted,
                      ),
                    ),
                  if (item.table != null && item.table!.isNotEmpty)
                    const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      formatRelativeTime(
                        DateTime.now(),
                        item.createdAtDate ?? DateTime.now(),
                      ),
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: Theme.of(context).brightness == Brightness.dark
                          ? AppColors.textMutedDark
                          : AppColors.textMuted,
                      ),
                    ),
                  ),
                  Text(
                    formatToman(item.total),
                    style: theme.textTheme.titleSmall?.copyWith(
                      color: AppColors.brandStrong,
                    ),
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
