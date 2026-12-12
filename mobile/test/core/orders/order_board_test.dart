import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/orders/order_board.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';

OrderFeedItem row(String id, {String status = 'pending'}) =>
    OrderFeedItem.fromJson(<String, dynamic>{
      'id': id,
      'orderNumber': 'A-$id',
      'type': 'dine_in',
      'table': '3',
      'customerName': 'علی',
      'status': status,
      'total': 100000,
      'createdAt': '2026-10-26T08:00:00.000Z',
      'updatedAt': '2026-10-26T08:00:00.000Z',
    });

void main() {
  group('دروازهٔ چرخهٔ عمر', () {
    test('فقط پیش‌زمینهٔ آنلاین پول می‌زند', () {
      expect(orderCanPoll(foreground: true, online: true), isTrue);
    });

    test('پس‌زمینه یعنی توقف، حتی اگر آنلاین باشیم', () {
      expect(orderCanPoll(foreground: false, online: true), isFalse);
    });

    test('آفلاین توقف نیست؛ پولر با backoff ادامه می‌دهد و خودکار وصل می‌شود', () {
      expect(orderCanPoll(foreground: true, online: false), isTrue);
    });

    test('هر دو خاموش هم توقف است', () {
      expect(orderCanPoll(foreground: false, online: false), isFalse);
    });
  });

  group('ادغام فید در فهرست', () {
    test('سطر تازه جلو می‌نشیند', () {
      final merged = mergeFeedRows(
        current: <OrderFeedItem>[row('1')],
        updated: <OrderFeedItem>[row('2')],
      );
      expect(merged.map((item) => item.id), <String>['2', '1']);
    });

    test('سطر دیده‌شده سر جایش وصله می‌شود', () {
      final merged = mergeFeedRows(
        current: <OrderFeedItem>[row('1'), row('2')],
        updated: <OrderFeedItem>[row('1', status: 'confirmed')],
      );
      expect(merged.map((item) => item.id), <String>['1', '2']);
      expect(merged.first.status, 'confirmed');
    });

    test('به‌روزرسانی خالی چیزی را تکان نمی‌دهد', () {
      final current = <OrderFeedItem>[row('1')];
      expect(mergeFeedRows(current: current, updated: const <OrderFeedItem>[]), current);
    });

    test('تکرار داخل همان پاسخ دو سطر نمی‌سازد', () {
      final merged = mergeFeedRows(
        current: const <OrderFeedItem>[],
        updated: <OrderFeedItem>[row('1'), row('1')],
      );
      expect(merged, hasLength(1));
    });
  });

  group('فیلتر نمایشی', () {
    final orders = <OrderFeedItem>[
      row('1', status: 'pending'),
      row('2', status: 'ready'),
    ];

    test('فیلتر وضعیت', () {
      expect(
        filterBoard(orders: orders, status: 'ready').map((item) => item.id),
        <String>['2'],
      );
    });

    test('جستجو روی شماره و نام', () {
      expect(filterBoard(orders: orders, search: 'A-1'), hasLength(1));
      expect(filterBoard(orders: orders, search: 'ناموجود'), isEmpty);
    });

    test('بدون فیلتر همه می‌آیند', () {
      expect(filterBoard(orders: orders), hasLength(2));
    });
  });
}
