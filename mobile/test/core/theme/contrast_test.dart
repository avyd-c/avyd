import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/theme/app_theme.dart';

double _contrastRatio(Color fg, Color bg) {
  final l1 = fg.computeLuminance();
  final l2 = bg.computeLuminance();
  final hi = l1 > l2 ? l1 : l2;
  final lo = l1 > l2 ? l2 : l1;
  return (hi + 0.05) / (lo + 0.05);
}

void main() {
  test('جفت‌های متن/پس‌زمینهٔ تم تیره کنتراست WCAG AA (>=4.5) دارند', () {
    final pairs = <MapEntry<String, (Color, Color)>>[
      MapEntry('textMutedDark on surfaceDark', (
        AppColors.textMutedDark,
        AppColors.surfaceDark,
      )),
      MapEntry('textMutedDark on scaffoldDark', (
        AppColors.textMutedDark,
        AppColors.scaffoldDark,
      )),
      MapEntry('brandSoft (preparing) on dashboardStrong', (
        AppColors.brandSoft,
        AppColors.dashboardStrong,
      )),
      MapEntry('brandSoft (snackbar action) on dashboard', (
        AppColors.brandSoft,
        AppColors.dashboard,
      )),
      MapEntry('brandSoft (snackbar action) on dashboardStrong', (
        AppColors.brandSoft,
        AppColors.dashboardStrong,
      )),
      MapEntry('cream on surfaceDark', (
        AppColors.cream,
        AppColors.surfaceDark,
      )),
      MapEntry('cream on scaffoldDark', (
        AppColors.cream,
        AppColors.scaffoldDark,
      )),
      MapEntry('cream on dashboard', (AppColors.cream, AppColors.dashboard)),
      MapEntry('cream on dashboardStrong', (
        AppColors.cream,
        AppColors.dashboardStrong,
      )),
    ];

    // همهٔ نشان‌های وضعیت در تم تیره.
    for (final status in OrderStatus.values) {
      final p = StatusPalette.of(status, Brightness.dark);
      pairs.add(MapEntry('status $status dark', (p.foreground, p.background)));
    }

    for (final entry in pairs) {
      final ratio = _contrastRatio(entry.value.$1, entry.value.$2);
      expect(
        ratio,
        greaterThanOrEqualTo(4.5),
        reason: '${entry.key}: ${ratio.toStringAsFixed(2)}:1',
      );
    }
  });
}
