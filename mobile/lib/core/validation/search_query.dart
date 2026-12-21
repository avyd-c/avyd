/// سقف `search` در DTOهای فهرست بک‌اند (`ListOrdersDto`، `ListDebtDto`):
/// `@MaxLength(80)` — بیشتر از این ۴۰۰ برمی‌گردد.
///
/// `MaxLength` کلاس-ولیدیتور روی `isLength` کتابخانهٔ validator.js می‌نشیند که
/// تقریباً «کد پوینت» می‌شمارد (جفت جانشین و توالی‌های نمایشی یک بار)، نه واحد
/// خام UTF-16. بریدن با `substring` در Dart (واحد UTF-16) محافظه‌کارانه است:
/// هرگز از سقف سرور رد نمی‌شود (پس هرگز ۴۰۰ نمی‌دهد)، ولی متن astral ممکن است
/// کمی زودتر از لازم کوتاه شود. فارسی BMP است و دو شمارش یکی می‌شوند.
const int searchQueryMaxLength = 80;

/// فقط طول را به [searchQueryMaxLength] می‌بُرد.
///
/// فاصله‌ها را حذف نمی‌کند؛ `trim` جای خودش (repository/کنترلر) می‌ماند تا
/// رفتار قبلی عوض نشود.
String capSearchQuery(String value) {
  if (value.length <= searchQueryMaxLength) {
    return value;
  }
  return value.substring(0, searchQueryMaxLength);
}
