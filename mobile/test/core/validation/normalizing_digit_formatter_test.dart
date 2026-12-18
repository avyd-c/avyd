import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/validation/normalizing_digit_formatter.dart';
import 'package:avyd_mobile/core/validation/validators.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

NormalizingDigitFormatter _phone() => NormalizingDigitFormatter(
  maxLength: 11,
  normalize: Validators.normalizePhone,
);

NormalizingDigitFormatter _otp() =>
    NormalizingDigitFormatter(maxLength: 6, normalize: Validators.normalizeOtp);

NormalizingDigitFormatter _money() => const NormalizingDigitFormatter(
  maxLength: 10,
  normalize: normalizeNumericInput,
  truncate: false,
  rejectDecimalSeparator: true,
);

TextEditingValue _value(String text, {int? selection}) => TextEditingValue(
  text: text,
  selection: TextSelection.collapsed(offset: selection ?? text.length),
);

TextEditingValue _format(
  NormalizingDigitFormatter formatter,
  String text, {
  String old = '',
  int? selection,
}) =>
    formatter.formatEditUpdate(_value(old), _value(text, selection: selection));

void main() {
  group('NormalizingDigitFormatter', () {
    test('ارقام فارسی به لاتین نگاشت می‌شوند', () {
      expect(_format(_phone(), '۰۹۱۲۳۴۵۶۷۸۹').text, '09123456789');
    });

    test('ارقام عربی هم نگاشت می‌شوند', () {
      expect(_format(_phone(), '٠٩١٢٣٤٥٦٧٨٩').text, '09123456789');
    });

    test('کاراکترهای غیررقمی حذف می‌شوند', () {
      expect(_format(_phone(), '0912-345 6789').text, '09123456789');
    });

    test('طول بیش از سقف بعد از نرمال‌سازی بریده می‌شود', () {
      expect(_format(_phone(), '091234567890').text, '09123456789');
      expect(_format(_otp(), '۱۲۳۴۵۶۷').text, '123456');
    });

    test('با truncate:false ورودی بیش از سقف رد می‌شود و مقدار قبلی می‌ماند', () {
      const money = NormalizingDigitFormatter(
        maxLength: 10,
        normalize: normalizeNumericInput,
        truncate: false,
      );

      expect(_format(money, '1234567890').text, '1234567890');
      expect(_format(money, '12345678901', old: '1234567890').text, '1234567890');
      expect(_format(money, '۱۲۳۴۵۶۷۸۹۰۱', old: '123').text, '123');
    });

    test('نرمال‌سازی، نشانگر را به انتهای متن نمی‌برد', () {
      final result = _format(_otp(), '12۳۴۵۶', selection: 1);

      expect(result.text, '123456');
      expect(result.selection, const TextSelection.collapsed(offset: 1));
    });

    test('ویرایش در میانه: نشانگر بعد از رقم تایپ‌شده می‌ماند', () {
      final result = _format(_phone(), '12934', old: '1234', selection: 3);

      expect(result.text, '12934');
      expect(result.selection, const TextSelection.collapsed(offset: 3));
    });

    test('حذف (backspace) نشانگر را به انتها نمی‌برد', () {
      // '1234' با نشانگر بعد از '2'؛ حذف '2' ⇒ '134' و نشانگر بعد از '1'.
      final result = _format(_phone(), '134', old: '1234', selection: 1);

      expect(result.text, '134');
      expect(result.selection, const TextSelection.collapsed(offset: 1));
    });

    test('رقم فارسی تایپ‌شده در میانه، نشانگر را حفظ می‌کند', () {
      final result = _format(_phone(), '1۴23', old: '123', selection: 2);

      expect(result.text, '1423');
      expect(result.selection, const TextSelection.collapsed(offset: 2));
    });

    test('چسباندن عدد قالب‌بندی‌شدهٔ بلند: جداکننده‌ها حذف و نشانگر انتها می‌ماند', () {
      final result = _format(_money(), '۱۲٬۳۴۵٬۶۷۸');

      expect(result.text, '12345678');
      expect(result.selection, const TextSelection.collapsed(offset: 8));
    });

    test('پول: نقطهٔ اعشار کل ویرایش را رد می‌کند (۱۲.۵ → ۱۲۵ نشود)', () {
      final result = _format(_money(), '12.5', old: '12');

      expect(result.text, '12');
      expect(result.selection, const TextSelection.collapsed(offset: 2));
    });

    test('پول: جداکنندهٔ اعشار عربی (٫) هم رد می‌شود', () {
      expect(_format(_money(), '12٫5', old: '12').text, '12');
    });

    test('پول: چسباندن عدد اعشاری مقدار را عوض نمی‌کند', () {
      expect(_format(_money(), '۱۲.۵').text, '');
    });

    test('ورودی خالی، خروجی خالی می‌دهد', () {
      expect(_format(_phone(), '').text, '');
    });
  });
}
