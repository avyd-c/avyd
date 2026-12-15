import 'package:flutter/services.dart';

/// فرمت‌کنندهٔ ورودی عددی: ارقام فارسی/عربی را به لاتین نگاشت می‌کند
/// (با [normalize]) و فقط [maxLength] کاراکتر نگه می‌دارد؛ بقیه حذف می‌شوند.
///
/// با `truncate: false` ورودی بیش از سقف **رد** می‌شود و [oldValue] می‌ماند:
/// برای پول بریدن درست نیست، چون ۱۲ رقم بریده‌شده یک قیمت معتبرِ اشتباه
/// می‌سازد. فرم‌های شماره/کد همان بریدن قبلی را می‌خواهند.
///
/// چرا در `core/`: هر دو صفحهٔ ورود و سفارش دستی شماره/کد را از همان قاعده
/// می‌خواهند. `FilteringTextInputFormatter.digitsOnly` ارقام فارسی را دور
/// می‌ریزد (کیبورد فارسی ⇒ فیلد خالی)؛ این کلاس اول نرمال می‌کند، بعد می‌برد.
class NormalizingDigitFormatter extends TextInputFormatter {
  const NormalizingDigitFormatter({
    required this.maxLength,
    required this.normalize,
    this.truncate = true,
  });

  final int maxLength;
  final String Function(String) normalize;

  /// `true` (پیش‌فرض): بریدن تا سقف. `false`: رد کردن ورودی بیش از سقف.
  final bool truncate;

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final normalized = normalize(newValue.text);
    if (!truncate && normalized.length > maxLength) {
      return oldValue;
    }
    final truncated = normalized.length > maxLength
        ? normalized.substring(0, maxLength)
        : normalized;
    return TextEditingValue(
      text: truncated,
      selection: TextSelection.collapsed(offset: truncated.length),
    );
  }
}
