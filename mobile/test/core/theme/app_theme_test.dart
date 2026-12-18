import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/theme/app_theme.dart';

void main() {
  test('هر وضعیت × هر تم، palette دارد و foreground با background هم‌خانواده است', () {
    for (final status in OrderStatus.values) {
      for (final brightness in [Brightness.light, Brightness.dark]) {
        final p = StatusPalette.of(status, brightness);
        // foreground باید متفاوت از background باشد (نشان خوانا).
        if (p.foreground == p.background) {
          throw TestFailure('foreground == background for $status in $brightness');
        }
      }
    }
  });

  test('StatusPalette.of در dark برای pending/served/cancelled آلفاٰ دارد', () {
    for (final status in [OrderStatus.pending, OrderStatus.served, OrderStatus.cancelled]) {
      final p = StatusPalette.of(status, Brightness.dark);
      // alpha باید کمتر از ۱.۰ باشد (معادل < 255/255).
      expect(p.background.a, lessThan(1.0));
    }
    // بقیه در dark آلفا ندارند:
    for (final status in [OrderStatus.confirmed, OrderStatus.preparing, OrderStatus.ready, OrderStatus.completed]) {
      final p = StatusPalette.of(status, Brightness.dark);
      expect(p.background.a, 1.0);
    }
  });

  test('پالت‌ها به اولویت شود: نام‌شده و به serious order', () {
    // فقط اعتبارسنجی enum و اینکه StatusPalette.light اندازه است.
    expect(StatusPalette.light, hasLength(OrderStatus.values.length));
    expect(StatusPalette.dark, hasLength(OrderStatus.values.length));
  });

  test('توکن‌ها با @theme وب برابرند (پالت اسپرسو / کرم / کارامل)', () {
    expect(AppColors.brandSoft.toARGB32(), 0xFFF0E1CE); // ember-100
    expect(AppColors.brand.toARGB32(), 0xFF6F4A32); // espresso-500
    expect(AppColors.brandStrong.toARGB32(), 0xFF5C3D29); // espresso-600
    expect(AppColors.dashboard.toARGB32(), 0xFF2B1B13); // espresso-800
    expect(AppColors.dashboardStrong.toARGB32(), 0xFF1F140E); // espresso-900
    expect(AppColors.sage.toARGB32(), 0xFF7A6350); // stone-500 (میوتد گرم)
    expect(AppColors.cream.toARGB32(), 0xFFFBF7F1); // cream-50
    expect(AppColors.brandDeep.toARGB32(), 0xFF4A3020); // espresso-700
    expect(AppColors.onBrand.toARGB32(), 0xFFFFFFFF); // جوهر روی Espresso
  });

  test('primary هر دو تم Espresso با جوهر سفید است', () {
    expect(buildLightTheme().colorScheme.primary, AppColors.brand);
    expect(buildDarkTheme().colorScheme.primary, AppColors.brand);
    expect(buildLightTheme().colorScheme.onPrimary, AppColors.onBrand);
    expect(buildDarkTheme().colorScheme.onPrimary, AppColors.onBrand);
  });

  test('نگاشت کامل ColorScheme از seed اسپرسو با نقش سنگ گرم می‌آید', () {
    for (final theme in [buildLightTheme(), buildDarkTheme()]) {
      expect(theme.colorScheme.secondary, AppColors.sage);
    }
    // متن خطا باید AA را رد کند: قرمز تیره روی روشن، قرمز روشن روی تیره (#383).
    expect(buildLightTheme().colorScheme.error, AppColors.dangerStrong);
    expect(buildDarkTheme().colorScheme.error, AppColors.dangerSoft);
    final light = buildLightTheme();
    expect(light.colorScheme.surface, AppColors.surfaceLight);
    expect(light.colorScheme.onSurface, AppColors.textStrong);
    final dark = buildDarkTheme();
    expect(dark.colorScheme.surface, AppColors.surfaceDark);
    expect(dark.colorScheme.onSurface, AppColors.cream);
  });

  test('شعاع و فاصله همان scale وب است (8/12/16/999 و 4/8/12/16/24/32)', () {
    expect(AppRadius.sm, 8);
    expect(AppRadius.md, 12);
    expect(AppRadius.lg, 16);
    expect(AppRadius.pill, 999);
    expect(AppSpacing.xs, 4);
    expect(AppSpacing.sm, 8);
    expect(AppSpacing.md, 12);
    expect(AppSpacing.lg, 16);
    expect(AppSpacing.xl, 24);
    expect(AppSpacing.xxl, 32);
  });

  test('کارت با lg و دکمه با md گرد می‌شود (معادل rounded-2xl وب)', () {
    for (final theme in [buildLightTheme(), buildDarkTheme()]) {
      final cardShape = theme.cardTheme.shape as RoundedRectangleBorder;
      expect(
        cardShape.borderRadius,
        BorderRadius.circular(AppRadius.lg),
      );
      // FilledButton از md استفاده می‌کند؛ حداقل بررسی می‌کنیم تم آن ست است.
      expect(theme.filledButtonTheme.style, isNotNull);
      expect(theme.outlinedButtonTheme.style, isNotNull);
      expect(theme.textButtonTheme.style, isNotNull);
      expect(theme.iconButtonTheme.style, isNotNull);
    }
  });

  test('وزن‌های Vazirmatn آینهٔ وب‌اند (400 بدنه/500 لیبل/600 دکمه/700 تیتر/800 هیرو)', () {
    for (final theme in [buildLightTheme(), buildDarkTheme()]) {
      final text = theme.textTheme;
      expect(text.displayLarge?.fontWeight, FontWeight.w800);
      expect(text.displayMedium?.fontWeight, FontWeight.w800);
      expect(text.displaySmall?.fontWeight, FontWeight.w800);
      expect(text.headlineLarge?.fontWeight, FontWeight.w700);
      expect(text.headlineMedium?.fontWeight, FontWeight.w700);
      expect(text.headlineSmall?.fontWeight, FontWeight.w700);
      expect(text.titleLarge?.fontWeight, FontWeight.w700);
      expect(text.titleMedium?.fontWeight, FontWeight.w700);
      expect(text.titleSmall?.fontWeight, FontWeight.w700);
      expect(text.bodyLarge?.fontWeight, FontWeight.w400);
      expect(text.bodyMedium?.fontWeight, FontWeight.w400);
      expect(text.bodySmall?.fontWeight, FontWeight.w400);
      expect(text.labelLarge?.fontWeight, FontWeight.w600);
      expect(text.labelMedium?.fontWeight, FontWeight.w500);
      expect(text.labelSmall?.fontWeight, FontWeight.w500);
    }
  });

  test('همهٔ دکمه‌ها هدف لمسی 48dp را می‌دهند', () {
    for (final theme in [buildLightTheme(), buildDarkTheme()]) {
      final filled = theme.filledButtonTheme.style?.minimumSize?.resolve(
        const <WidgetState>{},
      );
      expect(filled?.height, 48);
      final outlined = theme.outlinedButtonTheme.style?.minimumSize?.resolve(
        const <WidgetState>{},
      );
      expect(outlined?.height, greaterThanOrEqualTo(48));
      final text = theme.textButtonTheme.style?.minimumSize?.resolve(
        const <WidgetState>{},
      );
      expect(text?.height, greaterThanOrEqualTo(48));
      final icon = theme.iconButtonTheme.style?.minimumSize?.resolve(
        const <WidgetState>{},
      );
      expect(icon?.width, greaterThanOrEqualTo(48));
      expect(icon?.height, greaterThanOrEqualTo(48));
    }
  });

  test('حرکت کوتاه است و با reduced-motion صفر می‌شود', () {
    expect(AppMotion.short, const Duration(milliseconds: 150));
    expect(AppMotion.medium, const Duration(milliseconds: 240));
    expect(
      AppMotion.resolve(AppMotion.short, reducedMotion: true),
      Duration.zero,
    );
    expect(
      AppMotion.resolve(AppMotion.medium, reducedMotion: true),
      Duration.zero,
    );
    expect(
      AppMotion.resolve(AppMotion.short, reducedMotion: false),
      AppMotion.short,
    );
    expect(
      AppMotion.resolve(AppMotion.medium, reducedMotion: false),
      AppMotion.medium,
    );
  });
}
