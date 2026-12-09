import 'package:avyd_mobile/core/format/persian_format.dart';

/// الگوها و قواعد اعتبارسنجی.
///
/// **همهٔ این‌ها کپیِ قاعدهٔ بک‌اند‌اند، نه سلیقهٔ UI:**
/// الگوی شماره از `backend/src/auth/dto/login.dto.ts` و سقف طول از
/// `set-password.dto.ts`. اگر بک‌اند عوض شد، این فایل باید همان لحظه عوض شود —
/// وگرنه اپ فیلدی را می‌پذیرد که سرور ۴۰۰ می‌دهد.
///
/// ⚠️ اعتبارسنجی سمت کلاینت جای **راحتی کاربر** است، نه امنیت. سرور همیشه
/// دوباره اعتبارسنجی می‌کند؛ این لایه فقط جلوی رفت‌وبرگشت بیهوده را می‌گیرد.
///
/// توابع به‌جای متن، **توکن** برمی‌گرداند (`'required'`، `'invalid'`، …) و UI
/// آن را با `AppLocalizations` ترجمه می‌کند. دلیل: رشتهٔ فارسی داخل `core/`
/// یعنی متنی که هرگز ترجمه نمی‌شود.
abstract final class Validators {
  /// `^09\d{9}$` — همان `LoginDto`.
  static final RegExp phone = RegExp(r'^09\d{9}$');

  /// کد OTP: دقیقاً ۶ رقم. (`OtpService` عددی بین ۱۰۰۰۰۰ و ۹۹۹۹۹۹ می‌سازد.)
  static final RegExp otp = RegExp(r'^\d{6}$');

  /// `SetPasswordDto`: بین ۶ و ۵۰ کاراکتر.
  static const int passwordMin = 6;
  static const int passwordMax = 50;

  /// نرمال‌سازی ورودی شماره/کد: ارقام فارسی → لاتین، حذف فاصله.
  static String normalizePhone(String input) =>
      normalizeNumericInput(input).replaceAll(RegExp('[^0-9]'), '');

  static String normalizeOtp(String input) =>
      normalizeNumericInput(input).replaceAll(RegExp('[^0-9]'), '');

  /// برمی‌گرداند یا `null` اگر معتبر بود — برای تست و برای `TextFormField`.
  static String? phoneError(String? value) {
    final normalized = normalizePhone(value ?? '');
    if (normalized.isEmpty) {
      return 'required';
    }
    return phone.hasMatch(normalized) ? null : 'invalid';
  }

  static String? otpError(String? value) {
    final normalized = normalizeOtp(value ?? '');
    if (normalized.isEmpty) {
      return 'required';
    }
    return otp.hasMatch(normalized) ? null : 'invalid';
  }

  static String? passwordError(String? value) {
    final length = value?.length ?? 0;
    if (length == 0) {
      return 'required';
    }
    if (length < passwordMin) {
      return 'tooShort';
    }
    if (length > passwordMax) {
      return 'tooLong';
    }
    return null;
  }
}
