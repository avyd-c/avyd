import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/network/single_flight.dart';

void main() {
  group('بدون نرمال‌سازی بoby', () {
    test('اولین صدا sync شروع می‌شود و مقدار را برمی‌گرداند', () async {
      final flight = SingleFlight<int>();
      var calls = 0;
      final result = await flight.run(() async {
        calls += 1;
        return 42;
      });
      expect(result, 42);
      expect(calls, 1);
    });

    test('چند صدا هم‌زمان = یک اجرا', () async {
      final flight = SingleFlight<int>();
      var calls = 0;
      final first = flight.run(() async {
        calls += 1;
        await Future<void>.delayed(const Duration(milliseconds: 10));
        return 7;
      });
      final second = flight.run(() async {
        calls += 1;
        return 99;
      });
      expect(await first, 7);
      expect(await second, 7, reason: 'همه باید نتیجهٔ یک‌بار اجرا را بگیرند');
      expect(calls, 1);
    });

    test('پس از کامل شدن، اجرای بعدی دوباره یک صدا می‌زند', () async {
      final flight = SingleFlight<int>();
      await flight.run(() async => 1);
      var calls = 0;
      final result = await flight.run(() async {
        calls += 1;
        return 2;
      });
      expect(result, 2);
      expect(calls, 1);
    });

    test('Exception پرتاب می‌شود و حالت درونی ترخیص می‌شود', () async {
      final flight = SingleFlight<int>();
      await expectLater(
        flight.run(() async => throw StateError('boom')),
        throwsA(isA<StateError>()),
      );
      // یک اصرارِ دیگر باید مجدداً «یک» صدا داشته باشد — و بکنش نبود.
      var calls = 0;
      final result = await flight.run(() async {
        calls += 1;
        return 5;
      });
      expect(result, 5);
      expect(calls, 1);
    });

    test('پرواز در حال انجام cancelled صدا می‌کند یک‌بار', () async {
      final flight = SingleFlight<void>();
      final first = flight.run(() {
        return Future<void>.delayed(const Duration(milliseconds: 50));
      });
      final second = flight.run(() async {});
      expect(first, same(second));
      expect(identical(first, second), isTrue);
      await first;
    });
  });
}
