import 'package:flutter/material.dart';

// ─────────────────────────────────────────────────────────────────────────────
// توکن‌های طراحی — آینهٔ `frontend/AGENTS.md` (پالت، تایپ، فاصله، شعاع).
//
// قاعدهٔ پروژه: Espresso = برند و CTA (متن روی آن سفید)، اسپرسوی
// تیره = تعاملی/فعال داخل داشبورد، سنگ گرم = میوتد و ثانویه.
// هرگز دو رنگ برای یک کنترل.
// مقادیر اینجا hex دقیق همان Tailwind هستند، پس تغییر یکی در
// این فایل یعنی تغییر در وب هم لازم است (یکی را عوض نکنید و دیگری را جا بگذارید).
// ─────────────────────────────────────────────────────────────────────────────

/// فاصله‌ها — همان scale استاندارد ۴ پیکسلی Tailwind.
abstract final class AppSpacing {
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double xxl = 32;

  /// عرض استاندارد محتوای داشبورد (معادل `max-w-7xl` وب، ولی برای صفحهٔ باریک).
  static const double contentMaxWidth = 720;
}

/// شعاع گردی گوشه‌ها — همان `rounded-*` وب.
abstract final class AppRadius {
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double pill = 999;
}

/// رنگ‌ها — پالت «اسپرسو / کرم / کارامل»: آینهٔ `@theme` وب
/// (`frontend/src/app/globals.css`) با همان hexها.
///
/// نقش مصوب: Espresso `#6f4a32` برند و CTA (متن روی آن سفید)، Caramel
/// `#b98045` هایلایت داده، کرم `#fbf7f1` سطح روشن، اسپرسوی تیره `#2b1b13`
/// پایهٔ تیره. هیچ رنگ سرد ناهماهنگ (نارنجی تند/سبز تیره) اینجا نیست.
abstract final class AppColors {
  /// Espresso — برند و CTA (روشن و تیره: دکمهٔ اصلی).
  static const Color brand = Color(0xFF6F4A32);

  /// نسخهٔ تیره‌تر Espresso برای متن روی روشن و حالت pressed.
  static const Color brandStrong = Color(0xFF5C3D29);

  /// عمیق‌ترین سایهٔ CTA برای کنتراست متن سفید روی اسپرسو.
  static const Color brandDeep = Color(0xFF4A3020);

  /// کرم سافت — پس‌زمینهٔ سافت آیتم فعال و نشانگر ناوبری.
  static const Color brandSoft = Color(0xFFF0E1CE);

  /// کرم روشن — زمینهٔ اسکافولد روشن.
  static const Color cream = Color(0xFFFBF7F1);

  /// اسپرسوی تیره — سطح تیره و تعامل ثانویهٔ داشبورد.
  static const Color dashboard = Color(0xFF2B1B13);

  /// اسپرسوی عمیق — پایهٔ تیره، متن اصلی و اسکافولد تیره.
  static const Color dashboardStrong = Color(0xFF1F140E);

  /// سنگ گرم — بوردر، آیکن میوتد و سطح ثانویه.
  static const Color sage = Color(0xFF7A6350);

  static const Color danger = Color(0xFFEF4444);
  static const Color success = Color(0xFF22C55E);

  /// سبز تیره برای متن موفق روی سطح روشن (AA روی سفید/کرم/تینت ۱۲٪).
  static const Color successStrong = Color(0xFF166534);

  /// قرمز تیره برای متن خطر روی سطح روشن و پرکنندهٔ دکمهٔ تخریبی.
  static const Color dangerStrong = Color(0xFFB91C1C);

  /// قرمز روشن برای متن خطر در تم تیره.
  static const Color dangerSoft = Color(0xFFF87171);

  /// جوهر اصلی متن روشن — اسپرسوی بسیار تیره.
  static const Color textStrong = Color(0xFF241A13);

  /// خاکستری گرم برای متن فرعی هر دو تم.
  static const Color textMuted = Color(0xFF7A6350);

  /// متن فرعی روشن‌تر برای تم تیره (کنتراست ≥4.5 روی سطوح تیره).
  static const Color textMutedDark = Color(0xFFB0A394);
  static const Color surfaceLight = Color(0xFFFFFFFF);
  static const Color surfaceDark = Color(0xFF241811);
  static const Color borderLight = Color(0xFFE9DDCD);
  static const Color borderDark = Color(0xFF4A3020);

  /// پس‌زمینهٔ صفحه — بژ گرم در روشن، اسپرسوی تیره در تیره.
  static const Color scaffoldLight = Color(0xFFF6EFE4);
  static const Color scaffoldDark = Color(0xFF1A110C);

  /// جوهر روی Espresso — همیشه سفید برای کنتراست خوانا.
  static const Color onBrand = Color(0xFFFFFFFF);

  /// متن میوتد متناسب با تم: سنگ گرم روی روشن، سنگ روشن‌تر روی تیره.
  static Color textMutedFor(Brightness brightness) =>
      brightness == Brightness.dark ? textMutedDark : textMuted;

  /// متن برند روی سطح (جمع سفارش): اسپرسوی تیره روی روشن، کرم روی تیره.
  static Color brandTextFor(Brightness brightness) =>
      brightness == Brightness.dark ? brandSoft : brandStrong;

  /// متن موفق: سبز تیره روی روشن، سبز روشن روی تیره.
  static Color successFor(Brightness brightness) =>
      brightness == Brightness.dark ? success : successStrong;

  /// متن خطر: قرمز روشن روی تیره، قرمز تیره روی روشن.
  static Color dangerFor(Brightness brightness) =>
      brightness == Brightness.dark ? dangerSoft : dangerStrong;
}

/// رنگ نشان وضعیت سفارش — کپیِ `frontend/src/features/order/constants.ts`.
///
/// `orderStatuses` همان ترتیب ماشین وضعیت بک‌اند است
/// (`backend/src/order/order-status.ts`).
enum OrderStatus {
  pending,
  confirmed,
  preparing,
  ready,
  served,
  completed,
  cancelled,
}

/// جفت رنگ نشان (پس‌زمینه/متن) در هر تم.
class StatusPalette {
  const StatusPalette({required this.background, required this.foreground});

  final Color background;
  final Color foreground;

  static const Map<OrderStatus, StatusPalette> light =
      <OrderStatus, StatusPalette>{
        OrderStatus.pending: StatusPalette(
          background: Color(0xFFFEF9C3), // yellow-100
          foreground: Color(0xFFA16207), // yellow-700
        ),
        OrderStatus.confirmed: StatusPalette(
          background: Color(0xFFF0E1CE), // brandSoft — آینهٔ وب
          foreground: Color(0xFF4A3020), // brandDeep
        ),
        OrderStatus.preparing: StatusPalette(
          // سنگ گرم با آلفای ۳۵٪ روی روشن (const: آلفا داخل hex، 0x59≈۳۵٪) — آینهٔ وب
          background: Color(0x597A6350),
          foreground: Color(0xFF241A13), // textStrong
        ),
        OrderStatus.ready: StatusPalette(
          background: Color(0xFFCCFBF1), // teal-100
          foreground: Color(0xFF0F766E), // teal-700
        ),
        OrderStatus.served: StatusPalette(
          background: Color(0xFFDCFCE7), // green-100
          foreground: Color(0xFF15803D), // green-700
        ),
        OrderStatus.completed: StatusPalette(
          background: Color(0xFFF3F4F6), // gray-100
          foreground: Color(0xFF374151), // gray-700
        ),
        OrderStatus.cancelled: StatusPalette(
          background: Color(0xFFFEE2E2), // red-100
          foreground: Color(0xFFB91C1C), // red-700
        ),
      };

  static final Map<OrderStatus, StatusPalette> dark = <OrderStatus, StatusPalette>{
    OrderStatus.pending: StatusPalette(
      background: const Color(0xFF854D0E).withValues(alpha: 0.4), // yellow-800/40
      foreground: Color(0xFFFDE68A),
    ),
    OrderStatus.confirmed: StatusPalette(
      background: AppColors.dashboardStrong, // اسپرسوی عمیق — آینهٔ وب
      foreground: AppColors.brandSoft, // کرم سافت
    ),
    OrderStatus.preparing: StatusPalette(
      background: AppColors.dashboardStrong, // اسپرسوی عمیق — آینهٔ وب
      foreground: AppColors.brandSoft, // کرم سافت
    ),
    OrderStatus.ready: StatusPalette(
      background: Color(0xFF134E4A), // teal-900
      foreground: Color(0xFF99F6E4),
    ),
    OrderStatus.served: StatusPalette(
      background: const Color(0xFF14532D).withValues(alpha: 0.4), // green-800/40
      foreground: Color(0xFFBBF7D0),
    ),
    OrderStatus.completed: StatusPalette(
      background: Color(0xFF262626), // neutral-800
      foreground: Color(0xFFD1D5DB),
    ),
    OrderStatus.cancelled: StatusPalette(
      background: const Color(0xFF7F1D1D).withValues(alpha: 0.4), // red-800/40
      foreground: Color(0xFFFECACA),
    ),
  };

  static StatusPalette of(OrderStatus status, Brightness brightness) =>
      brightness == Brightness.dark ? dark[status]! : light[status]!;
}

/// حرکت — کوتاه و کم‌جابه‌جا، با رعایت `reduced-motion`.
///
/// `short` همان `AnimatedOpacity` فهرست‌ها (۱۵۰ms) و `medium` همان اسکرول
/// خودکار چت (۲۴۰ms) است. `core/` نباید `BuildContext` ببیند، پس این کلاس
/// خالص می‌ماند: فیچرها `MediaQuery.disableAnimationsOf(context)` را
/// می‌خوانند و همین‌جا `resolve` می‌کنند. آینهٔ قاعدهٔ وب
/// (`frontend/AGENTS.md` §۶: `useReducedMotion` + `motion-reduce:`).
abstract final class AppMotion {
  static const Duration short = Duration(milliseconds: 150);
  static const Duration medium = Duration(milliseconds: 240);

  static Duration resolve(
    Duration duration, {
    required bool reducedMotion,
  }) => reducedMotion ? Duration.zero : duration;
}

/// نگاشت وزن‌های Vazirmatn به نقش‌های Material 3 — آینهٔ تایپ وب
/// (`frontend/AGENTS.md` §۲): `400` بدنه، `500` لیبل/ناوبری، `600` دکمه،
/// `700` تیتر، `800` هیرو. اندازه‌ها همان پیش‌فرض M3 می‌مانند؛ فقط وزن
/// قفل می‌شود تا روی هر دستگاه یکی باشد (`fontFamily` از `ThemeData`
/// می‌آید و اینجا دست نمی‌خورد).
TextTheme applyAppTextWeights(TextTheme base) => base.copyWith(
  displayLarge: base.displayLarge?.copyWith(fontWeight: FontWeight.w800),
  displayMedium: base.displayMedium?.copyWith(fontWeight: FontWeight.w800),
  displaySmall: base.displaySmall?.copyWith(fontWeight: FontWeight.w800),
  headlineLarge: base.headlineLarge?.copyWith(fontWeight: FontWeight.w700),
  headlineMedium: base.headlineMedium?.copyWith(fontWeight: FontWeight.w700),
  headlineSmall: base.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
  titleLarge: base.titleLarge?.copyWith(fontWeight: FontWeight.w700),
  titleMedium: base.titleMedium?.copyWith(fontWeight: FontWeight.w700),
  titleSmall: base.titleSmall?.copyWith(fontWeight: FontWeight.w700),
  bodyLarge: base.bodyLarge?.copyWith(fontWeight: FontWeight.w400),
  bodyMedium: base.bodyMedium?.copyWith(fontWeight: FontWeight.w400),
  bodySmall: base.bodySmall?.copyWith(fontWeight: FontWeight.w400),
  labelLarge: base.labelLarge?.copyWith(fontWeight: FontWeight.w600),
  labelMedium: base.labelMedium?.copyWith(fontWeight: FontWeight.w500),
  labelSmall: base.labelSmall?.copyWith(fontWeight: FontWeight.w500),
);

/// تم روشن — نگاشت `ColorScheme` از روی توکن‌ها، نه از یک seed جادویی.
ThemeData buildLightTheme() => _baseTheme(Brightness.light);

/// تم تیره اجباری است: در وب هر utility رنگی یک جفت `dark:` دارد
/// (`frontend/AGENTS.md` → Light/dark) و همین قاعده اینجا هم هست.
ThemeData buildDarkTheme() => _baseTheme(Brightness.dark);

ThemeData _baseTheme(Brightness brightness) {
  final isDark = brightness == Brightness.dark;
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.brand,
    brightness: brightness,
  ).copyWith(
    // قاعدهٔ پروژه: Espresso برای CTA در هر دو تم (متن روی آن سفید)،
    // اسپرسوی تیره برای سطح تیره، کارامل برای ثانویه.
    primary: AppColors.brand,
    onPrimary: AppColors.onBrand,
    // container کرم است در هر دو تم، پس جوهرش باید اسپرسوی تیره باشد
    // (سفید روی کرم 1.28:1 بود — #383).
    primaryContainer: AppColors.brandSoft,
    onPrimaryContainer: AppColors.brandDeep,
    secondary: AppColors.sage,
    onSecondary: AppColors.onBrand,
    secondaryContainer: isDark ? AppColors.dashboard : AppColors.brandSoft,
    onSecondaryContainer: isDark ? AppColors.brandSoft : AppColors.brandDeep,
    tertiary: AppColors.brandStrong,
    // متن خطای فرم 12sp است: قرمز تیره روی روشن، قرمز روشن روی تیره (#383).
    error: isDark ? AppColors.dangerSoft : AppColors.dangerStrong,
    surface: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
    onSurface: isDark ? AppColors.cream : AppColors.textStrong,
    surfaceContainerHighest: isDark ? AppColors.dashboardStrong : AppColors.cream,
    outlineVariant: isDark ? AppColors.borderDark : AppColors.borderLight,
  );

  final unweighted = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: scheme,
    // فونت در pubspec تعریف شده؛ این خط کل `TextTheme` را عوض می‌کند.
    fontFamily: 'Vazirmatn',
    scaffoldBackgroundColor: isDark
        ? AppColors.scaffoldDark
        : AppColors.scaffoldLight,
    appBarTheme: AppBarTheme(
      centerTitle: false,
      elevation: 0,
      scrolledUnderElevation: 0,
      backgroundColor: isDark
          ? AppColors.dashboardStrong
          : AppColors.cream,
      foregroundColor: isDark ? AppColors.cream : AppColors.textStrong,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: isDark
          ? AppColors.dashboardStrong
          : AppColors.surfaceLight,
      indicatorColor: isDark
          ? AppColors.brand.withValues(alpha: 0.28)
          : AppColors.brandSoft,
      labelTextStyle: WidgetStatePropertyAll(
        TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w500,
          color: isDark ? AppColors.cream : AppColors.textStrong,
        ),
      ),
    ),
    floatingActionButtonTheme: FloatingActionButtonThemeData(
      backgroundColor: AppColors.brand,
      foregroundColor: AppColors.onBrand,
      extendedTextStyle: const TextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w600,
      ),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor:
          isDark ? AppColors.dashboard : AppColors.dashboardStrong,
      contentTextStyle: const TextStyle(color: AppColors.brandSoft),
      actionTextColor: AppColors.brandSoft,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      behavior: SnackBarBehavior.floating,
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(
      color: AppColors.brand,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
      // فوکوس اسپرسویی-کاراملی به‌جای آبی قبلی وب.
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.sm),
        borderSide: const BorderSide(color: AppColors.brand, width: 2),
      ),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.sm),
        borderSide: BorderSide(
          color: isDark ? AppColors.borderDark : AppColors.borderLight,
        ),
      ),
      contentPadding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.md,
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(48),
        backgroundColor: AppColors.brand,
        foregroundColor: AppColors.onBrand,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
        ),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
      ),
    ),
    // هدف لمسی >=48dp برای همهٔ دکمه‌ها، نه فقط `FilledButton` —
    // آینهٔ کف لمسی وب (`frontend/AGENTS.md` §۵: `w-9 h-9` به بالا).
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(0, 48),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
        ),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        minimumSize: const Size(0, 48),
        textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500),
      ),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: IconButton.styleFrom(
        minimumSize: const Size(48, 48),
      ),
    ),
    cardTheme: CardThemeData(
      elevation: 1,
      shadowColor: AppColors.dashboardStrong.withValues(
        alpha: isDark ? 0.5 : 0.12,
      ),
      surfaceTintColor: isDark ? AppColors.brand : Colors.transparent,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.lg),
        side: BorderSide(
          color: isDark ? AppColors.borderDark : AppColors.borderLight,
        ),
      ),
    ),
    dividerTheme: DividerThemeData(
      color: isDark ? AppColors.borderDark : AppColors.borderLight,
      space: AppSpacing.xl,
      thickness: 1,
    ),
  );

  // وزن‌های تایپ (۴۰۰ بدنه … ۸۰۰ هیرو) روی همان اندازه‌های M3.
  return unweighted.copyWith(textTheme: applyAppTextWeights(unweighted.textTheme));
}

// -- (statusLabel is intentionally absent: UI copy belongs to lib/l10n.)
