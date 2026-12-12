import 'package:avyd_mobile/core/orders/order_pagination.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';
import 'package:flutter_test/flutter_test.dart';

OrderFeedItem row(String id) => OrderFeedItem.fromJson(<String, dynamic>{
  'id': id,
  'orderNumber': 'A-$id',
  'type': 'dine_in',
  'table': '3',
  'customerName': 'علی',
  'status': 'pending',
  'total': 100000,
  'createdAt': '2026-10-26T08:00:00.000Z',
  'updatedAt': '2026-10-26T08:00:00.000Z',
});

void main() {
  group('صفحهٔ بعد', () {
    test('از هیچ به صفحهٔ اول می‌رسد', () {
      expect(OrderPagination.nextPage(0), 1);
    });

    test('هر صفحه یکی جلو می‌رود', () {
      expect(OrderPagination.nextPage(1), 2);
      expect(OrderPagination.nextPage(4), 5);
    });

    test('شمارهٔ منفی به صفحهٔ اول برمی‌گردد', () {
      expect(OrderPagination.nextPage(-3), 1);
    });
  });

  group('ادامه دارد؟', () {
    test('total بیشتر از پوشش صفحه‌ها یعنی صفحهٔ بعد', () {
      expect(
        OrderPagination.hasMore(page: 1, total: 21, limit: 20, received: 20),
        isTrue,
      );
    });

    test('total برابر پوشش یعنی تمام', () {
      expect(
        OrderPagination.hasMore(page: 1, total: 20, limit: 20, received: 20),
        isFalse,
      );
      expect(
        OrderPagination.hasMore(page: 2, total: 40, limit: 20, received: 20),
        isFalse,
      );
    });

    test('صفحهٔ خالی یعنی تمام، حتی با total کهنه', () {
      expect(
        OrderPagination.hasMore(page: 3, total: 100, limit: 20, received: 0),
        isFalse,
      );
    });

    test('limit نامعتبر یعنی تمام', () {
      expect(
        OrderPagination.hasMore(page: 1, total: 100, limit: 0, received: 5),
        isFalse,
      );
    });
  });

  group('ادغام صفحه‌ها', () {
    test('صفحهٔ بعد به انتهای ردیف‌ها اضافه می‌شود', () {
      final merged = OrderPagination.appendPage(
        current: <OrderFeedItem>[row('1')],
        incoming: <OrderFeedItem>[row('2'), row('3')],
      );
      expect(merged.map((item) => item.id), <String>['1', '2', '3']);
    });

    test('ردیف تکراری مرز صفحه دوباره اضافه نمی‌شود', () {
      final merged = OrderPagination.appendPage(
        current: <OrderFeedItem>[row('1'), row('2')],
        incoming: <OrderFeedItem>[row('2'), row('3')],
      );
      expect(merged.map((item) => item.id), <String>['1', '2', '3']);
    });

    test('تکرار داخل همان صفحه هم یک ردیف می‌شود', () {
      final merged = OrderPagination.appendPage(
        current: const <OrderFeedItem>[],
        incoming: <OrderFeedItem>[row('1'), row('1')],
      );
      expect(merged, hasLength(1));
    });

    test('صفحهٔ خالی چیزی را عوض نمی‌کند', () {
      final current = <OrderFeedItem>[row('1')];
      expect(
        OrderPagination.appendPage(
          current: current,
          incoming: const <OrderFeedItem>[],
        ),
        current,
      );
    });
  });
}
