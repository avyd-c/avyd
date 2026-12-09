import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/orders/order_status.dart';

void main() {
  group('دکمه‌های قدم بعدی مجاز', () {
    test('pending فقط تایید و لغو می‌دهد', () {
      expect(ownerAllowedNext('pending'), <String>['confirmed', 'cancelled']);
    });

    test('زنجیرهٔ کامل مثل وب است', () {
      expect(ownerAllowedNext('confirmed'), <String>['preparing', 'cancelled']);
      expect(ownerAllowedNext('preparing'), <String>['ready', 'cancelled']);
      expect(ownerAllowedNext('ready'), <String>['served', 'cancelled']);
      expect(ownerAllowedNext('served'), <String>['completed', 'cancelled']);
    });

    test('وضعیت پایانی دکمه‌ای ندارد', () {
      expect(ownerAllowedNext('completed'), isEmpty);
      expect(ownerAllowedNext('cancelled'), isEmpty);
    });

    test('وضعیت ناشناخته دکمه‌ای نمی‌سازد', () {
      expect(ownerAllowedNext('shipped'), isEmpty);
      expect(ownerAllowedNext(''), isEmpty);
    });

    test('گذار مجاز بودن را می‌سنجد', () {
      expect(isOwnerTransitionAllowed('pending', 'confirmed'), isTrue);
      expect(isOwnerTransitionAllowed('pending', 'ready'), isFalse);
      expect(isOwnerTransitionAllowed('served', 'cancelled'), isTrue);
      expect(isOwnerTransitionAllowed('completed', 'cancelled'), isFalse);
    });
  });

  group('وضعیت پایانی', () {
    test('completed و cancelled پایانی‌اند', () {
      expect(isTerminalOrderStatus('completed'), isTrue);
      expect(isTerminalOrderStatus('cancelled'), isTrue);
    });

    test('بقیه فعال‌اند', () {
      for (final status in <String>[
        'pending',
        'confirmed',
        'preparing',
        'ready',
        'served',
      ]) {
        expect(isTerminalOrderStatus(status), isFalse);
      }
    });

    test('null و ناشناخته پایانی نیستند', () {
      expect(isTerminalOrderStatus(null), isFalse);
      expect(isTerminalOrderStatus('shipped'), isFalse);
    });
  });

  group('فعال بودن', () {
    test('پنج وضعیت میانی فعال‌اند', () {
      expect(isActiveOrderStatus('pending'), isTrue);
      expect(isActiveOrderStatus('served'), isTrue);
      expect(isActiveOrderStatus('completed'), isFalse);
      expect(isActiveOrderStatus('cancelled'), isFalse);
    });
  });
}
