// ─────────────────────────────────────────────────────────────────────────────
// قالب‌بندی عدد و متن فارسی.
//
// این فایل «بر پایهٔ `frontend/src/libs/price.ts`» است، با همان عدم‌تقارن عمدی:
// بقراشی با ارقام فارسی، ورودی با ارقام لاتین. تفاوت‌ها:
//   - normalizeNumericInput در وب یک نقطهٔ اعشار نگه می‌دارد؛ اینجا نگه
//     نمی‌دارد (ورودی‌های فید/OTP/شماره عدد صحیح‌اند — برای قیمت، waiting
//     تا فاز منو با native input).
//   - `همین الان` برای «همین حالا» در وب استفاده می‌شود (همان رشته).
//
// نشانه‌های لاتین → فارسی: ۰۱۲۳۴۵۶۷۸۹
// جداکنندهٔ هزارگان فارسی: ٬ (U+066C ARABIC THOUSANDS SEPARATOR)
// ─────────────────────────────────────────────────────────────────────────────

const String _persianDigits = '۰۱۲۳۴۵۶۷۸۹';

/// جداکنندهٔ هزارگان — همان چیزی که `Intl.NumberFormat('fa-IR')` تولید می‌کند.
const String thousandsSeparator = '٬';

/// پسوند واحد پول. در فرانت‌اند `CURRENCY_SUFFIX` است؛ اینجا عمداً ثابت می‌ماند
/// تا در فاز i18n به یک واحد قابل ترجمه تبدیل شود، نه یک رشتهٔ پراکنده.
const String tomanSuffix = ' تومان';

/// ارقام لاتین را به فارسی تبدیل می‌کند. ورودی ناشناخته دست‌نخورده می‌ماند.
String toPersianDigits(String input) => input.replaceAllMapped(
  RegExp('[0-9]'),
  (match) => _persianDigits[match.group(0)!.codeUnitAt(0) - 0x30],
);

/// ارقام فارسی و عربی را به لاتین برمی‌گرداند — برای نرمال‌کردن ورودی کاربر
/// قبل از ارسال به بک‌اند (کد OTP و شمارهٔ تلفن همیشه لاتین‌اند).
String toLatinDigits(String input) {
  final buffer = StringBuffer();
  for (final rune in input.runes) {
    buffer.writeCharCode(_toLatinDigit(rune) ?? rune);
  }
  return buffer.toString();
}

int? _toLatinDigit(int rune) {
  // ۰-۹ فارسی: U+06F0..U+06F9 ، عربی: U+0660..U+0669
  if (rune >= 0x06F0 && rune <= 0x06F9) {
    return rune - 0x06F0 + 0x30;
  }
  if (rune >= 0x0660 && rune <= 0x0669) {
    return rune - 0x0660 + 0x30;
  }
  return null;
}

/// فقط ارقام، به‌علاوهٔ علامت منفی. ورودی کاربر را به شکل قابل ارسال درمی‌آورد.
String normalizeNumericInput(String input) {
  final latin = toLatinDigits(input).replaceAll(' ', '');
  final isNegative = latin.startsWith('-');
  final digits = latin.replaceAll(RegExp('[^0-9]'), '');
  return isNegative ? '-$digits' : digits;
}

/// جداکنندهٔ هزارگان روی رقم‌های **لاتین**.
///
/// عمداً دستی و نه `NumberFormat`: خروجی باید **قطعی** باشد تا تست بتواند
/// دقیقاً همان رشته را انتظار داشته باشد و به دادهٔ locale وابسته نباشد.
String formatGroupedNumber(num value) {
  final isNegative = value < 0;
  final digits = value.abs().round().toString();
  final grouped = _group(digits);
  return isNegative ? '-$grouped' : grouped;
}

/// عدد + جداکننده + واحد پول، با ارقام فارسی.
String formatToman(num value) =>
    '${toPersianDigits(formatGroupedNumber(value))}$tomanSuffix';

/// عدد ساده با ارقام فارسی و بدون واحد (شمارش، درصد، تعداد).
String formatCount(num value) => toPersianDigits(formatGroupedNumber(value));

/// تاریخ/زمان به رشتهٔ قابل نمایش با ارقام فارسی.
///
/// ورودی ISO-8601 است (همان چیزی که بک‌اند می‌فرستد). **تقویم شمسی در این
/// نسخه عمداً پیاده نشده** — تصمیم و گزینه‌هایش در
/// [`docs/09-mobile/stack.md`](../../../docs/09-mobile/stack.md) و roadmap است.
String formatIsoDateTime(String iso8601) {
  final parsed = DateTime.tryParse(iso8601);
  if (parsed == null) {
    return iso8601;
  }
  final local = parsed.toLocal();
  final date = '${_pad(local.year, 4)}/${_pad(local.month, 2)}/${_pad(local.day, 2)}';
  final time = '${_pad(local.hour, 2)}:${_pad(local.minute, 2)}';
  return toPersianDigits('$date $time');
}

/// فاصلهٔ زمانی نسبی: «۳ دقیقه پیش». برای فهرست سفارش‌ها کافی است و به بستهٔ
/// تاریخ نیاز ندارد.
String formatRelativeTime(DateTime now, DateTime then) {
  final seconds = now.difference(then).inSeconds;
  if (seconds < 60) {
    return 'همین الان';
  }
  if (seconds < 3600) {
    return '${toPersianDigits((seconds / 60).floor().toString())} دقیقه پیش';
  }
  if (seconds < 86400) {
    return '${toPersianDigits((seconds / 3600).floor().toString())} ساعت پیش';
  }
  return '${toPersianDigits((seconds / 86400).floor().toString())} روز پیش';
}

String _group(String digits) {
  if (digits.length <= 3) {
    return digits;
  }
  final buffer = StringBuffer();
  final firstGroup = digits.length % 3 == 0 ? 3 : digits.length % 3;
  buffer.write(digits.substring(0, firstGroup));
  for (var index = firstGroup; index < digits.length; index += 3) {
    buffer
      ..write(thousandsSeparator)
      ..write(digits.substring(index, index + 3));
  }
  return buffer.toString();
}

String _pad(int value, int width) => value.toString().padLeft(width, '0');
