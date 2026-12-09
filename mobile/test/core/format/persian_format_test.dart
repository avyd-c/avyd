import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/format/persian_format.dart';

void main() {
  group('ارقام', () {
    test('لاتین به فارسی', () {
      expect(toPersianDigits('09121234567'), '۰۹۱۲۱۲۳۴۵۶۷');
    });

    test('فارسی به لاتین', () {
      expect(toLatinDigits('۰۹۱۲۱۲۳۴۵۶۷'), '09121234567');
    });

    test('عربی (٠١٢) هم به لاتین می‌رود', () {
      expect(toLatinDigits('٤٢'), '42');
    });

    test('چرخهٔ رفت‌وبرگشت بی‌-loss است', () {
      const source = '0123456789';
      expect(toLatinDigits(toPersianDigits(source)), source);
    });

    test('متن غیرعددی دست‌نخورده می‌ماند', () {
      expect(toPersianDigits('سفارش ۱۲'), 'سفارش ۱۲');
    });
  });

  group('جداکنندهٔ هزارگان', () {
    test('سه رقم بدون جداکننده', () {
      expect(formatGroupedNumber(123), '123');
    });

    test('چهار رقم', () {
      expect(formatGroupedNumber(1234), '1٬234');
    });

    test('هفت رقم', () {
      expect(formatGroupedNumber(1234567), '1٬234٬567');
    });

    test('منفی', () {
      expect(formatGroupedNumber(-1234), '-1٬234');
    });

    test('صفر', () {
      expect(formatGroupedNumber(0), '0');
    });
  });

  group('قالب تومان', () {
    test('ارقام فارسی + جداکننده + واحد', () {
      expect(formatToman(1234000), '۱٬۲۳۴٬۰۰۰ تومان');
    });

    test('شمارش ساده بدون واحد', () {
      expect(formatCount(1500), '۱٬۵۰۰');
    });
  });

  group('نرمال‌سازی ورودی', () {
    test('ارقام فارسی و فاصله حذف می‌شود', () {
      expect(normalizeNumericInput(' ۰۹۱۲ ۱۲۳۴۵۶۷ '), '09121234567');
    });

    test('هر نویسهٔ غیررقمی حذف می‌شود', () {
      expect(normalizeNumericInput('09-12 (123) 456'), '0912123456');
    });

    test('منفی حفظ می‌شود', () {
      expect(normalizeNumericInput('-۱۲'), '-12');
    });
  });

  group('تاریخ', () {
    test('ISO معتبر به «تاریخ/ساعت» با ارقام فارسی تبدیل می‌شود', () {
      final formatted = formatIsoDateTime('2026-10-16T08:30:00.000Z');
      // ساعت به وقت محلی تبدیل می‌شود، پس مقدار دقیق تست‌پذیر نیست؛ ساختار
      // و نبودِ ارقام لاتین تست می‌شود.
      expect(formatted.length, 16); // yyyy/MM/dd HH:mm
      expect(formatted.contains('/'), isTrue);
      expect(formatted.contains(' '), isTrue);
      expect(RegExp('[0-9]').hasMatch(formatted), isFalse);
    });

    test('ورودی خراب، خودش برگردانده می‌شود', () {
      expect(formatIsoDateTime('نامعلوم'), 'نامعلوم');
    });

    test('زمان نسبی', () {
      final now = DateTime(2026, 10, 16, 12);
      expect(formatRelativeTime(now, now.subtract(const Duration(seconds: 10))), 'همین الان');
      expect(formatRelativeTime(now, now.subtract(const Duration(minutes: 5))), '۵ دقیقه پیش');
      expect(formatRelativeTime(now, now.subtract(const Duration(hours: 3))), '۳ ساعت پیش');
      expect(formatRelativeTime(now, now.subtract(const Duration(days: 2))), '۲ روز پیش');
    });
  });
}
