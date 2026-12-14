import 'package:flutter/services.dart';

/// فرمت‌کنندهٔ ورودی عددی: ارقام فارسی/عربی را به لاتین نگاشت می‌کند
/// (با [normalize]) و فقط [maxLength] کاراکتر نگه می‌دارد؛ بقیه حذف می‌شوند.
///
/// چرا در `core/`: هر دو صفحهٔ ورود و سفارش دستی شماره/کد را از همان قاعده
/// می‌خواهند. `FilteringTextInputFormatter.digitsOnly` ارقام فارسی را دور
/// می‌ریزد (کیبورد فارسی ⇒ فیلد خالی)؛ این کلاس اول نرمال می‌کند، بعد می‌برد.
class NormalizingDigitFormatter extends TextInputFormatter {
  const NormalizingDigitFormatter({
    required this.maxLength,
    required this.normalize,
  });

  final int maxLength;
  final String Function(String) normalize;

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final normalized = normalize(newValue.text);
    final truncated = normalized.length > maxLength
        ? normalized.substring(0, maxLength)
        : normalized;
    return TextEditingValue(
      text: truncated,
      selection: TextSelection.collapsed(offset: truncated.length),
    );
  }
}
