import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/orders/order_models.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/orders/widgets/status_chip.dart';
import 'package:avyd_mobile/features/orders/widgets/summary_strip_height.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';

/// کارت‌های خلاصهٔ امروز + شمار هر وضعیت — آینهٔ ردیف خلاصهٔ وب.
///
/// افقی اسکرول می‌شود تا روی گوشی باریک جا شود؛ هر کارت `rounded-2xl`
/// (`AppRadius.lg`) و ارقام فارسی است. وب جدول هفت‌ستونه دارد، اپ همان اعداد
/// را در نوار افقی می‌دهد.
class OrderSummaryCards extends StatelessWidget {
  const OrderSummaryCards({required this.summary, super.key});

  final OrderSummary summary;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final cards = <_SummaryEntry>[
      _SummaryEntry(label: l10n.ordersToday, value: summary.today),
      _SummaryEntry(label: l10n.ordersActive, value: summary.active),
      _SummaryEntry(
        label: statusLabel(l10n, 'pending'),
        value: summary.countFor('pending'),
      ),
      _SummaryEntry(
        label: statusLabel(l10n, 'confirmed'),
        value: summary.countFor('confirmed'),
      ),
      _SummaryEntry(
        label: statusLabel(l10n, 'preparing'),
        value: summary.countFor('preparing'),
      ),
      _SummaryEntry(
        label: statusLabel(l10n, 'ready'),
        value: summary.countFor('ready'),
      ),
      _SummaryEntry(
        label: statusLabel(l10n, 'served'),
        value: summary.countFor('served'),
      ),
      _SummaryEntry(
        label: statusLabel(l10n, 'completed'),
        value: summary.countFor('completed'),
      ),
      _SummaryEntry(
        label: statusLabel(l10n, 'cancelled'),
        value: summary.countFor('cancelled'),
      ),
    ];
    return SizedBox(
      // ارتفاع ثابت ۹۲dp در مقیاس متن بزرگ سرریز می‌داد (#389)؛ ارتفاع از
      // روی مقیاس متن کاربر می‌آید و ListView افقی همچنان محدود می‌ماند.
      height: stripHeight(MediaQuery.textScalerOf(context)),
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg),
        itemCount: cards.length,
        separatorBuilder: (context, index) =>
            const SizedBox(width: AppSpacing.sm),
        itemBuilder: (context, index) {
          final card = cards[index];
          final highlighted = index < 2;
          return Container(
            width: 120,
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              gradient: highlighted
                  ? const LinearGradient(
                      begin: Alignment.topRight,
                      end: Alignment.bottomLeft,
                      colors: <Color>[
                        AppColors.brand,
                        AppColors.brandStrong,
                      ],
                    )
                  : null,
              color: highlighted ? null : theme.colorScheme.surface,
              borderRadius: BorderRadius.circular(AppRadius.lg),
              border: Border.all(
                color: highlighted
                    ? AppColors.brandDeep.withValues(alpha: 0.35)
                    : theme.colorScheme.outlineVariant,
              ),
              boxShadow: highlighted
                  ? <BoxShadow>[
                      BoxShadow(
                        color: AppColors.brand.withValues(alpha: 0.28),
                        blurRadius: 12,
                        offset: const Offset(0, 4),
                      ),
                    ]
                  : null,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: <Widget>[
                Text(
                  card.label,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: highlighted
                        ? AppColors.onBrand
                        : AppColors.textMutedFor(theme.brightness),
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  formatCount(card.value),
                  style: theme.textTheme.headlineSmall?.copyWith(
                    color: highlighted
                        ? AppColors.onBrand
                        : theme.colorScheme.onSurface,
                    fontWeight: FontWeight.w700,
                  ),
                  // یک خط با ellipsis، مثل لیبل بالا؛ ارتفاع نوار
                  // (summary_strip_height.dart) یک خط عدد را فرض می‌کند (#503).
                  maxLines: summaryValueMaxLines,
                  overflow: summaryValueOverflow,
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _SummaryEntry {
  const _SummaryEntry({required this.label, required this.value});

  final String label;
  final int value;
}
