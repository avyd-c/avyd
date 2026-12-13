import 'package:avyd_mobile/core/debts/debt_models.dart';
import 'package:avyd_mobile/core/debts/debt_pagination.dart';
import 'package:flutter_test/flutter_test.dart';

DebtRow _row(String id) => DebtRow.fromJson(<String, dynamic>{
  'orderId': id,
  'customerName': 'مشتری $id',
  'customerPhone': '0912',
  'orderNumber': 'A-$id',
  'status': 'served',
  'total': 100000,
  'paid': 0,
  'balance': 100000,
});

void main() {
  group('صفحهٔ بعد', () {
    test('از هیچ به صفحهٔ اول می‌رسد', () {
      expect(DebtPagination.nextPage(0), 1);
    });

    test('هر صفحه یکی جلو می‌رود و منفی به اول برمی‌گردد', () {
      expect(DebtPagination.nextPage(1), 2);
      expect(DebtPagination.nextPage(4), 5);
      expect(DebtPagination.nextPage(-3), 1);
    });
  });

  group('ادامه دارد؟', () {
    test('total بیشتر از پوشش صفحه‌ها یعنی صفحهٔ بعد', () {
      expect(
        DebtPagination.hasMore(page: 1, total: 21, limit: 20, received: 20),
        isTrue,
      );
    });

    test('total برابر پوشش یعنی تمام', () {
      expect(
        DebtPagination.hasMore(page: 1, total: 20, limit: 20, received: 20),
        isFalse,
      );
      expect(
        DebtPagination.hasMore(page: 2, total: 40, limit: 20, received: 20),
        isFalse,
      );
    });

    test('صفحهٔ خالی یعنی تمام، حتی با total کهنه', () {
      expect(
        DebtPagination.hasMore(page: 3, total: 100, limit: 20, received: 0),
        isFalse,
      );
    });

    test('limit نامعتبر یعنی تمام', () {
      expect(
        DebtPagination.hasMore(page: 1, total: 100, limit: 0, received: 5),
        isFalse,
      );
    });
  });

  group('ادغام صفحه‌ها', () {
    test('صفحهٔ بعد به انتهای ردیف‌ها اضافه می‌شود', () {
      final merged = DebtPagination.appendPage(
        current: <DebtRow>[_row('1')],
        incoming: <DebtRow>[_row('2'), _row('3')],
      );
      expect(merged.map((row) => row.orderId), <String>['1', '2', '3']);
    });

    test('ردیف تکراری مرز صفحه دوباره اضافه نمی‌شود', () {
      final merged = DebtPagination.appendPage(
        current: <DebtRow>[_row('1'), _row('2')],
        incoming: <DebtRow>[_row('2'), _row('3')],
      );
      expect(merged.map((row) => row.orderId), <String>['1', '2', '3']);
    });

    test('orderId خالی یکسان‌سازی نمی‌شود و رد می‌شود', () {
      final empty = DebtRow.fromJson(<String, dynamic>{});
      final merged = DebtPagination.appendPage(
        current: const <DebtRow>[],
        incoming: <DebtRow>[empty, empty],
      );
      expect(merged, hasLength(2));
    });

    test('صفحهٔ خالی چیزی را عوض نمی‌کند', () {
      final current = <DebtRow>[_row('1')];
      expect(
        DebtPagination.appendPage(
          current: current,
          incoming: const <DebtRow>[],
        ),
        current,
      );
    });
  });
}
