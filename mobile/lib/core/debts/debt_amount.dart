import 'package:avyd_mobile/core/format/persian_format.dart';

/// سقف مبلغ هر تسویه — همان `@Max(1000000000)` در `SettleDebtDto` بک‌اند.
const int settlementAmountMax = 1000000000;

/// دلیل نامعتبر بودن مبلغ تسویه.
///
/// **توکن** است، نه متن: UI با `AppLocalizations` ترجمه می‌کند
/// (`mobile/AGENTS.md` §۶: هیچ رشتهٔ فارسی نمایشی در `core/` نیست).
enum SettlementAmountError {
  /// خالی.
  required,

  /// عدد نیست (حتی بعد از نرمال‌سازی ارقام فارسی/عربی).
  invalid,

  /// صفر یا منفی.
  notPositive,

  /// بیشتر از مانده بدهی.
  exceedsBalance,

  /// بیشتر از سقف `@Max` بک‌اند.
  tooLarge,
}

/// ورودی کاربر را به عدد صحیح تبدیل می‌کند؛ ارقام فارسی/عربی و جداکننده‌ها
/// با همان `normalizeNumericInput` وب نرمال می‌شوند. `null` یعنی عدد نیست.
int? parseSettlementAmount(String raw) {
  final normalized = normalizeNumericInput(raw);
  if (normalized.isEmpty || normalized == '-') {
    return null;
  }
  return int.tryParse(normalized);
}

/// اعتبارسنجی سمت کلاینت — فقط برای راحتی کاربر؛ سرور دوباره چک می‌کند.
///
/// `null` یعنی معتبر. ترتیب بررسی‌ها عمدی است: «بیشتر از مانده» گویاتر از
/// «بیشتر از سقف» است، حتی وقتی هر دو برقرارند.
SettlementAmountError? validateSettlementAmount(
  String raw, {
  required int balance,
}) {
  if (raw.trim().isEmpty) {
    return SettlementAmountError.required;
  }
  // نقطهٔ اعشار یعنی کاربر مبلغ کسری می‌خواهد؛ دفتر فقط ریال صحیح دارد و
  // `normalizeNumericInput` نقطه را دور می‌ریزد (۱۲.۵ → ۱۲۵) — اینجا صریحاً رد.
  final latin = toLatinDigits(raw);
  if (latin.contains('.') || latin.contains('٫')) {
    return SettlementAmountError.invalid;
  }
  final normalized = normalizeNumericInput(raw);
  if (normalized.isEmpty || normalized == '-') {
    return SettlementAmountError.invalid;
  }
  final amount = int.tryParse(normalized);
  if (amount == null) {
    return SettlementAmountError.invalid;
  }
  if (amount <= 0) {
    return SettlementAmountError.notPositive;
  }
  if (amount > balance) {
    return SettlementAmountError.exceedsBalance;
  }
  if (amount > settlementAmountMax) {
    return SettlementAmountError.tooLarge;
  }
  return null;
}
