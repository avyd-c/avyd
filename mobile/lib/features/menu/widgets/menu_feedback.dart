import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';

/// حالت تمام‌صفحهٔ خالی/خطا/پیدانشد برای صفحه‌های مرور منو.
///
/// مثل `_DebtNotice` در دفتر بدهی: آیکن در قاب برند، تیتر، توضیح و دکمهٔ
/// تلاش دوبارهٔ اختیاری. همه‌چیز از توکن‌های تم می‌آید، پس در هر دو تم
/// (روشن/تیره) یک‌شکل خوانا است.
class MenuNotice extends StatelessWidget {
  const MenuNotice({
    required this.icon,
    required this.title,
    required this.body,
    this.onRetry,
    super.key,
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
      child: SingleChildScrollView(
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

/// نشان «منتشرنشده» با توضیح و فهرست اختیاری تغییرات.
///
/// همان ظاهر کارت تغییرات منتشرنشدهٔ ویرایش آیتم (#304) با رنگ
/// `tertiaryContainer` تم، تا در هر دو تم روشن/تیره خوانا باشد. متن‌ها از
/// l10n می‌آیند؛ این ویجت هیچ رشتهٔ نمایشی ندارد.
class MenuDraftBanner extends StatelessWidget {
  const MenuDraftBanner({
    required this.title,
    required this.body,
    this.lines = const <String>[],
    super.key,
  });

  final String title;
  final String body;

  /// خط‌های diff هر فیلد؛ خالی یعنی فقط تیتر و توضیح.
  final List<String> lines;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: scheme.tertiaryContainer,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: scheme.tertiary.withValues(alpha: 0.45)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(
                Icons.edit_note,
                size: 20,
                color: scheme.onTertiaryContainer,
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: Text(
                  title,
                  style: theme.textTheme.titleSmall?.copyWith(
                    color: scheme.onTertiaryContainer,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            body,
            style: theme.textTheme.bodySmall?.copyWith(
              color: scheme.onTertiaryContainer,
            ),
          ),
          for (final line in lines)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.xs),
              child: Text(
                line,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: scheme.onTertiaryContainer,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// بنر خطای فشردهٔ بالای محتوای موجود — با تلاش دوباره و بستن اختیاری.
class MenuErrorBanner extends StatelessWidget {
  const MenuErrorBanner({
    required this.message,
    required this.onRetry,
    this.onClose,
    this.margin = const EdgeInsets.fromLTRB(
      AppSpacing.lg,
      AppSpacing.sm,
      AppSpacing.lg,
      0,
    ),
    super.key,
  });

  final String message;
  final VoidCallback onRetry;
  final VoidCallback? onClose;

  /// حاشیهٔ بیرونی؛ داخل صفحه‌ای که خودش padding دارد `EdgeInsets.zero` بدهید.
  final EdgeInsetsGeometry margin;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final danger = AppColors.dangerFor(theme.brightness);
    return Container(
      margin: margin,
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: danger.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: danger.withValues(alpha: 0.4)),
      ),
      child: Row(
        children: <Widget>[
          Icon(Icons.error_outline, color: danger, size: 18),
          const SizedBox(width: AppSpacing.sm),
          Expanded(child: Text(message, style: theme.textTheme.bodySmall)),
          TextButton(onPressed: onRetry, child: Text(l10n.actionRetry)),
          if (onClose != null)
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
