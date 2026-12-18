import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/theme/app_theme.dart';

/// نسبت کنتراست WCAG بین پیش‌زمینه و پس‌زمینه.
double _contrastRatio(Color fg, Color bg) {
  final l1 = fg.computeLuminance();
  final l2 = bg.computeLuminance();
  final hi = l1 > l2 ? l1 : l2;
  final lo = l1 > l2 ? l2 : l1;
  return (hi + 0.05) / (lo + 0.05);
}

/// پس‌زمینهٔ نیمه‌شفاف (تینت ۱۲٪، نشان وضعیت، …) را روی سطح واقعی می‌نشاند.
Color _over(Color color, Color surface) => Color.alphaBlend(color, surface);

typedef _Pair = ({String name, Color fg, Color bg});

void main() {
  test('ماتریس متن/سطح در هر دو تم حد WCAG AA (>=4.5) را رد نمی‌کند', () {
    final pairs = <_Pair>[];

    void add(String name, Color fg, Color bg) =>
        pairs.add((name: name, fg: fg, bg: bg));

    // رنگ متنی که ویجت‌ها در هر تم واقعاً استفاده می‌کنند.
    final mutedDark = AppColors.textMutedFor(Brightness.dark);
    final mutedLight = AppColors.textMutedFor(Brightness.light);
    final brandTextDark = AppColors.brandTextFor(Brightness.dark);
    final brandTextLight = AppColors.brandTextFor(Brightness.light);
    final successDark = AppColors.successFor(Brightness.dark);
    final successLight = AppColors.successFor(Brightness.light);
    final dangerDark = AppColors.dangerFor(Brightness.dark);
    final dangerLight = AppColors.dangerFor(Brightness.light);

    // ── تم تیره: متن روی هر سطحی که واقعاً استفاده می‌شود ───────────────────
    final darkSurfaces = <(String, Color)>[
      ('surfaceDark', AppColors.surfaceDark),
      ('scaffoldDark', AppColors.scaffoldDark),
      ('dashboard', AppColors.dashboard),
      ('dashboardStrong', AppColors.dashboardStrong),
    ];
    for (final (name, surface) in darkSurfaces) {
      add('textMutedDark on $name', mutedDark, surface);
      add('cream on $name', AppColors.cream, surface);
    }
    add('brandSoft on surfaceDark', AppColors.brandSoft, AppColors.surfaceDark);
    add('brandSoft on dashboard', AppColors.brandSoft, AppColors.dashboard);
    add(
      'brandSoft on dashboardStrong',
      AppColors.brandSoft,
      AppColors.dashboardStrong,
    );
    add('order total on surfaceDark', brandTextDark, AppColors.surfaceDark);
    for (final (name, surface) in <(String, Color)>[
      ('surfaceDark', AppColors.surfaceDark),
      ('scaffoldDark', AppColors.scaffoldDark),
      ('dashboardStrong', AppColors.dashboardStrong),
    ]) {
      add('success on $name', successDark, surface);
      add('danger on $name', dangerDark, surface);
    }

    // ── تم روشن ─────────────────────────────────────────────────────────────
    final lightSurfaces = <(String, Color)>[
      ('surfaceLight', AppColors.surfaceLight),
      ('scaffoldLight', AppColors.scaffoldLight),
      ('cream', AppColors.cream),
    ];
    for (final (name, surface) in lightSurfaces) {
      add('textMuted on $name', mutedLight, surface);
    }
    add('order total on surfaceLight', brandTextLight, AppColors.surfaceLight);
    add('order total on cream', brandTextLight, AppColors.cream);
    add('textStrong on surfaceLight', AppColors.textStrong, AppColors.surfaceLight);
    add('textStrong on scaffoldLight', AppColors.textStrong, AppColors.scaffoldLight);
    for (final (name, surface) in <(String, Color)>[
      ('surfaceLight', AppColors.surfaceLight),
      ('cream', AppColors.cream),
    ]) {
      add('success on $name', successLight, surface);
      add('danger on $name', dangerLight, surface);
    }
    add(
      'snackbar content on dashboardStrong',
      AppColors.brandSoft,
      AppColors.dashboardStrong,
    );

    // ── متن سفید روی برند و گرادیان کارت خلاصه/آواتار ────────────────────────
    add('onBrand on brand', AppColors.onBrand, AppColors.brand);
    add('onBrand on brandStrong', AppColors.onBrand, AppColors.brandStrong);
    add(
      'onBrand on dangerStrong',
      AppColors.onBrand,
      AppColors.dangerStrong,
    );

    // ── کاشی‌های گزارش دستیار: متن tone روی تینت ۱۲٪ همان tone ───────────────
    for (final (name, tone, surface) in <(String, Color, Color)>[
      ('success dark tile', successDark, AppColors.surfaceDark),
      ('danger dark tile', dangerDark, AppColors.surfaceDark),
      ('muted dark tile', mutedDark, AppColors.surfaceDark),
      ('success light tile', successLight, AppColors.surfaceLight),
      ('danger light tile', dangerLight, AppColors.surfaceLight),
      ('muted light tile', mutedLight, AppColors.surfaceLight),
    ]) {
      add(name, tone, _over(tone.withValues(alpha: 0.12), surface));
    }

    // ── نشان‌های وضعیت سفارش در هر دو تم ────────────────────────────────────
    for (final status in OrderStatus.values) {
      for (final brightness in Brightness.values) {
        final palette = StatusPalette.of(status, brightness);
        final surface = brightness == Brightness.dark
            ? AppColors.surfaceDark
            : AppColors.surfaceLight;
        add(
          'status ${status.name} ${brightness.name}',
          palette.foreground,
          _over(palette.background, surface),
        );
      }
    }

    // همهٔ جفت‌های زیر AA یک‌جا گزارش می‌شوند تا رفع کردنشان یک‌به‌یک نباشد.
    final below = <String>[
      for (final pair in pairs)
        if (_contrastRatio(pair.fg, pair.bg) < 4.5)
          '${pair.name}: ${_contrastRatio(pair.fg, pair.bg).toStringAsFixed(2)}:1',
    ];
    expect(below, isEmpty, reason: below.join('\n'));
  });

  test('آیکن انتخاب‌شدهٔ نوار ناوبری روی نشانگر >= 3:1 (هر دو تم)', () {
    for (final (name, theme) in <(String, ThemeData)>[
      ('light', buildLightTheme()),
      ('dark', buildDarkTheme()),
    ]) {
      final nav = theme.navigationBarTheme;
      // نشانگر تیره نیمه‌شفاف است و روی پس‌زمینهٔ نوار می‌نشیند.
      final indicator = _over(
        nav.indicatorColor!,
        nav.backgroundColor ?? theme.colorScheme.surface,
      );
      // Flutter رنگ آیکن انتخاب‌شده را از onSecondaryContainer می‌گیرد
      // (navigationBarTheme هیچ iconThemeای ست نمی‌کند).
      final icon = theme.colorScheme.onSecondaryContainer;
      final ratio = _contrastRatio(icon, indicator);
      expect(
        ratio,
        greaterThanOrEqualTo(3.0),
        reason: '$name nav icon on indicator: ${ratio.toStringAsFixed(2)}:1',
      );
    }
  });

  test('متن خطای فرم روی سطوح >= 4.5:1 (روشن و تیره)', () {
    final light = buildLightTheme();
    for (final (name, surface) in <(String, Color)>[
      ('white', AppColors.surfaceLight),
      ('cream', AppColors.cream),
      ('scaffold', AppColors.scaffoldLight),
    ]) {
      final ratio = _contrastRatio(light.colorScheme.error, surface);
      expect(
        ratio,
        greaterThanOrEqualTo(4.5),
        reason: 'light error on $name: ${ratio.toStringAsFixed(2)}:1',
      );
    }
    final dark = buildDarkTheme();
    for (final (name, surface) in <(String, Color)>[
      ('surfaceDark', AppColors.surfaceDark),
      ('scaffoldDark', AppColors.scaffoldDark),
      ('dashboard', AppColors.dashboard),
      ('dashboardStrong', AppColors.dashboardStrong),
    ]) {
      final ratio = _contrastRatio(dark.colorScheme.error, surface);
      expect(
        ratio,
        greaterThanOrEqualTo(4.5),
        reason: 'dark error on $name: ${ratio.toStringAsFixed(2)}:1',
      );
    }
  });

  test('جوهر روی containerهای برند >= 4.5:1 در هر دو تم', () {
    for (final (name, theme) in <(String, ThemeData)>[
      ('light', buildLightTheme()),
      ('dark', buildDarkTheme()),
    ]) {
      final scheme = theme.colorScheme;
      for (final (pair, fg, bg) in <(String, Color, Color)>[
        (
          'primaryContainer',
          scheme.onPrimaryContainer,
          scheme.primaryContainer,
        ),
        (
          'secondaryContainer',
          scheme.onSecondaryContainer,
          scheme.secondaryContainer,
        ),
      ]) {
        final ratio = _contrastRatio(fg, bg);
        expect(
          ratio,
          greaterThanOrEqualTo(4.5),
          reason: '$name $pair: ${ratio.toStringAsFixed(2)}:1',
        );
      }
    }
  });
}
