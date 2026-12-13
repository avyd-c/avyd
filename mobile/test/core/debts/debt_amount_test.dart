import 'package:avyd_mobile/core/debts/debt_amount.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('تبدیل ورودی مبلغ', () {
    test('ارقام فارسی و جداکنندهٔ هزارگان را می‌خواند', () {
      expect(parseSettlementAmount('۲۰۰۰۰۰'), 200000);
      expect(parseSettlementAmount('۱٬۵۰۰٬۰۰۰'), 1500000);
      expect(parseSettlementAmount(' 250000 '), 250000);
    });

    test('ورودی غیرعددی null است', () {
      expect(parseSettlementAmount(''), isNull);
      expect(parseSettlementAmount('abc'), isNull);
      expect(parseSettlementAmount('-'), isNull);
    });
  });

  group('اعتبارسنجی مبلغ تسویه', () {
    test('خالی یعنی الزامی', () {
      expect(
        validateSettlementAmount('', balance: 100000),
        SettlementAmountError.required,
      );
      expect(
        validateSettlementAmount('   ', balance: 100000),
        SettlementAmountError.required,
      );
    });

    test('غیرعددی نامعتبر است', () {
      expect(
        validateSettlementAmount('abc', balance: 100000),
        SettlementAmountError.invalid,
      );
    });

    test('مبلغ کسری رد می‌شود، نه اینکه نقطه‌اش حذف شود', () {
      expect(
        validateSettlementAmount('12.5', balance: 100000),
        SettlementAmountError.invalid,
      );
      expect(
        validateSettlementAmount('۱۲٫۵', balance: 100000),
        SettlementAmountError.invalid,
      );
    });

    test('صفر و منفی مثبت نیستند', () {
      expect(
        validateSettlementAmount('0', balance: 100000),
        SettlementAmountError.notPositive,
      );
      expect(
        validateSettlementAmount('-5', balance: 100000),
        SettlementAmountError.notPositive,
      );
    });

    test('بیشتر از مانده بدهی رد می‌شود', () {
      expect(
        validateSettlementAmount('100001', balance: 100000),
        SettlementAmountError.exceedsBalance,
      );
    });

    test('بیشتر از سقف یک میلیارد ریال رد می‌شود', () {
      expect(
        validateSettlementAmount('1500000000', balance: 2000000000),
        SettlementAmountError.tooLarge,
      );
    });

    test('دقیقاً مانده بدهی معتبر است', () {
      expect(validateSettlementAmount('100000', balance: 100000), isNull);
    });

    test('سقف یک میلیارد خودش معتبر است', () {
      expect(
        validateSettlementAmount('1000000000', balance: 1000000000),
        isNull,
      );
    });

    test('ارقام فارسی همان مبلغ لاتین است', () {
      expect(validateSettlementAmount('۲۰۰۰۰۰', balance: 300000), isNull);
    });
  });
}
