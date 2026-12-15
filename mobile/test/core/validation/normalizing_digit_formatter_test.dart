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

    test('انتخاب نشانگر بعد از بریدن، به انتهای متن می‌رود', () {
      final result = _format(_otp(), '12۳۴۵۶', selection: 1);

      expect(result.text, '123456');
      expect(result.selection, const TextSelection.collapsed(offset: 6));
    });

    test('ورودی خالی، خروجی خالی می‌دهد', () {
      expect(_format(_phone(), '').text, '');
    });
  });
}
