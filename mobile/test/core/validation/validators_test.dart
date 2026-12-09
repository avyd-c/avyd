import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/validation/validators.dart';

void main() {
  group('شمارهٔ موبایل', () {
    test('الگوی بک‌اند: ۰۹ + ۹ رقم', () {
      expect(Validators.phone.hasMatch('09121234567'), isTrue);
    });

    test('۱۰ رقم یا ۱۲ رقم رد است', () {
      expect(Validators.phoneError('0912123456'), 'invalid');
      expect(Validators.phoneError('091212345678'), 'invalid');
    });

    test('با ۰۹ شروع نمی‌شود رد است', () {
      expect(Validators.phoneError('92121234567'), 'invalid');
    });

    test('نرمال‌سازی ورودی مختلط فارسی/عربی/لاتین', () {
      expect(
        Validators.normalizePhone('۰۹١۲abc ۱۲۳-٤٥٦٧'),
        '09121234567',
      );
      expect(Validators.normalizePhone('٠٩١٢١٢٣٤٥٦٧'), '09121234567');
    });

    test('ورودی فارسی نرمال می‌شود و معتبر می‌ماند', () {
      expect(Validators.phoneError('۰۹۱۲۱۲۳۴۵۶۷'), isNull);
      expect(Validators.normalizePhone('۰۹۱۲-۱۲۳۴۵۶۷'), '09121234567');
    });

    test('خالی «required» است نه «invalid»', () {
      expect(Validators.phoneError(''), 'required');
      expect(Validators.phoneError(null), 'required');
    });

    test('فاصله و خط تیره بی‌خیال‌اند', () {
      expect(Validators.phoneError(' 0912 123 4567 '), isNull);
    });
  });

  group('کد تأیید', () {
    test('دقیقاً ۶ رقم', () {
      expect(Validators.otpError('123456'), isNull);
      expect(Validators.otpError('12345'), 'invalid');
      expect(Validators.otpError('1234567'), 'invalid');
    });

    test('ارقام فارسی پذیرفته و به لاتین ارسال می‌شود', () {
      expect(Validators.otpError('۱۲۳۴۵۶'), isNull);
      expect(Validators.normalizeOtp('۱۲۳۴۵۶'), '123456');
    });

    test('حروف رد است', () {
      expect(Validators.otpError('12345a'), 'invalid');
    });

    test('نرمال‌سازی ورودی مختلط فارسی/عربی/لاتین', () {
      expect(Validators.normalizeOtp('۱۲abc ۳۴۵۶'), '123456');
      expect(Validators.normalizeOtp('١٢٣٤٥٦'), '123456');
      expect(Validators.normalizeOtp(' ۱ ۲ ۳ ۴ ۵ ۶ '), '123456');
    });
  });

  group('رمز عبور', () {
    test('حدود بک‌اند: ۶ تا ۵۰', () {
      expect(Validators.passwordError('123456'), isNull);
      expect(Validators.passwordError('12345'), 'tooShort');
      expect(Validators.passwordError('x' * 51), 'tooLong');
      expect(Validators.passwordError(''), 'required');
    });
  });
}
