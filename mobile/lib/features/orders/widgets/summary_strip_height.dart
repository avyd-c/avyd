import 'dart:math' as math;

import 'package:avyd_mobile/core/theme/app_theme.dart';

import 'package:flutter/painting.dart';

/// ارتفاع نوار خلاصهٔ سفارش‌ها در مقیاس متن داده‌شده.
///
/// نوار افقی است و `ListView` افقی ارتفاع محدود می‌خواهد؛ به‌جای ارتفاع ثابت
/// ۹۲dp، ارتفاع از ارتفاع خط دو متن کارت (`labelSmall` + `headlineSmall`،
/// پیش‌فرض‌های Material 3) به‌علاوهٔ فاصله و padding عمودی و همان حاشیهٔ امن
/// ۱۶dp طراحی قبلی محاسبه می‌شود. در مقیاس ۱.۰ خروجی همان ۹۲dp است، پس ظاهر
/// عوض نمی‌شود؛ در ۱۵۰–۲۰۰٪ متن جا می‌ماند و سرریز نمی‌کند (#389).
///
/// اندازه‌های فونت از تایپوگرافی M3 آمده‌اند؛ اگر `textTheme` عوض شود این‌ها
/// هم باید عوض شوند.
double stripHeight(TextScaler textScaler) {
  final labelHeight = textScaler.scale(_labelFontSize) * _labelLineHeight;
  final valueHeight = textScaler.scale(_valueFontSize) * _valueLineHeight;
  final contentHeight =
      labelHeight + _labelGap + valueHeight + _cardVerticalPadding;
  return math.max(_minHeight, contentHeight + _headroom);
}

// labelSmall در M3: 11sp با ارتفاع خط 16dp.
const double _labelFontSize = 11;
const double _labelLineHeight = 16 / 11;

// headlineSmall در M3: 24sp با ارتفاع خط 32dp.
const double _valueFontSize = 24;
const double _valueLineHeight = 32 / 24;

/// فاصلهٔ بین لیبل و عدد (`AppSpacing.xs`).
const double _labelGap = AppSpacing.xs;

/// padding عمودی کارت (`AppSpacing.md` بالا و پایین).
const double _cardVerticalPadding = AppSpacing.md * 2;

/// همان ۱۶dp حاشیهٔ امنی که در ارتفاع ثابت قبلی (۹۲ = ۷۶ + ۱۶) بود.
const double _headroom = 16;

/// حداقل ارتفاع نوار: همان ۹۲dp طراحی در مقیاس ۱.۰.
const double _minHeight = 92;
