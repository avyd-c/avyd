import 'package:flutter/services.dart';

/// فرمت‌کنندهٔ ورودی عددی: ارقام فارسی/عربی را به لاتین نگاشت می‌کند
/// (با [normalize]) و فقط [maxLength] کاراکتر نگه می‌دارد؛ بقیه حذف می‌شوند.
///
/// با `truncate: false` ورودی بیش از سقف **رد** می‌شود و [oldValue] می‌ماند:
/// برای پول بریدن درست نیست، چون ۱۲ رقم بریده‌شده یک قیمت معتبرِ اشتباه
/// می‌سازد. فرم‌های شماره/کد همان بریدن قبلی را می‌خواهند.
///
/// مکان‌نما (selection) حفظ می‌شود: آفست تازه از تعداد کاراکترهای معنادار
/// قبل از آن محاسبه می‌شود، نه با گذاشتن نشانگر در انتهای متن؛ وگرنه ویرایش
/// در میانهٔ عدد ممکن نیست.
///
/// با [rejectDecimalSeparator] هر ویرایشی که جداکنندهٔ اعشار داشته باشد
/// کامل رد می‌شود. دلیل: در این پروژه پول عدد صحیح است؛ اگر جداکننده فقط
/// حذف شود، ۱۲.۵ بی‌صدا به ۱۲۵ تبدیل می‌شود.
///
/// چرا در `core/`: هر دو صفحهٔ ورود و سفارش دستی شماره/کد را از همان قاعده
/// می‌خواهند. `FilteringTextInputFormatter.digitsOnly` ارقام فارسی را دور
/// می‌ریزد (کیبورد فارسی ⇒ فیلد خالی)؛ این کلاس اول نرمال می‌کند، بعد می‌برد.
class NormalizingDigitFormatter extends TextInputFormatter {
  const NormalizingDigitFormatter({
    required this.maxLength,
    required this.normalize,
    this.truncate = true,
    this.rejectDecimalSeparator = false,
  });

  final int maxLength;
  final String Function(String) normalize;

  /// `true` (پیش‌فرض): بریدن تا سقف. `false`: رد کردن ورودی بیش از سقف.
  final bool truncate;

  /// `true`: ویرایشی که `.` یا `٫` دارد کامل رد می‌شود (برای فیلدهای پول).
  final bool rejectDecimalSeparator;

  /// نقطهٔ اعشار لاتین و عربی (U+066B). هزارگان (`٬` و `,`) عمداً نیست:
  /// چسباندن عدد قالب‌بندی‌شده باید کار کند.
  static final RegExp _decimalSeparators = RegExp('[.٫]');

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    // پول در این پروژه عدد صحیح ریالی است (Int)، پس کسری معنا ندارد؛ رد
    // کردنِ کل ویرایش از تبدیل بی‌صدای ۱۲.۵ به ۱۲۵ امن‌تر است.
    if (rejectDecimalSeparator && _decimalSeparators.hasMatch(newValue.text)) {
      return oldValue;
    }
    final normalized = normalize(newValue.text);
    if (!truncate && normalized.length > maxLength) {
      return oldValue;
    }
    final truncated = normalized.length > maxLength
        ? normalized.substring(0, maxLength)
        : normalized;
    // متن عوض نشده: انتخاب و ناحیهٔ ترکیب (composing) را دست نزن.
    if (truncated == newValue.text) {
      return newValue;
    }
    return TextEditingValue(
      text: truncated,
      selection: _mapSelection(
        newValue.selection,
        source: newValue.text,
        resultLength: truncated.length,
      ),
    );
  }

  /// همان انتخاب، با آفست‌های نگاشت‌شده به متن نرمال‌شده.
  TextSelection _mapSelection(
    TextSelection selection, {
    required String source,
    required int resultLength,
  }) {
    if (!selection.isValid) {
      return TextSelection.collapsed(offset: resultLength);
    }
    return TextSelection(
      baseOffset: _mapOffset(
        selection.baseOffset,
        source: source,
        resultLength: resultLength,
      ),
      extentOffset: _mapOffset(
        selection.extentOffset,
        source: source,
        resultLength: resultLength,
      ),
      affinity: selection.affinity,
      isDirectional: selection.isDirectional,
    );
  }

  /// چند کاراکتر معنادار از [source] قبل از [offset] می‌ماند.
  int _mapOffset(
    int offset, {
    required String source,
    required int resultLength,
  }) {
    final int clamped;
    if (offset < 0) {
      clamped = 0;
    } else if (offset > source.length) {
      clamped = source.length;
    } else {
      clamped = offset;
    }
    final length = normalize(source.substring(0, clamped)).length;
    return length > resultLength ? resultLength : length;
  }
}
