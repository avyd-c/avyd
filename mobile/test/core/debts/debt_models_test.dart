import 'package:avyd_mobile/core/debts/debt_models.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _rowJson() => <String, dynamic>{
  'orderId': 'order-1',
  'customerPhone': '09123456789',
  'customerName': 'علی',
  'orderNumber': 'A-1001',
  'status': 'served',
  'total': 300000,
  'paid': 100000,
  'balance': 200000,
};

void main() {
  group('ردیف فهرست بدهی', () {
    test('همهٔ فیلدهای سرور را می‌خواند', () {
      final row = DebtRow.fromJson(_rowJson());
      expect(row.orderId, 'order-1');
      expect(row.customerName, 'علی');
      expect(row.customerPhone, '09123456789');
      expect(row.orderNumber, 'A-1001');
      expect(row.status, 'served');
      expect(row.total, 300000);
      expect(row.paid, 100000);
      expect(row.balance, 200000);
      expect(row.settled, isFalse);
    });

    test('فیلد گمشده خطا نیست و مانده از total - paid می‌آید', () {
      final row = DebtRow.fromJson(<String, dynamic>{
        'total': 500000,
        'paid': 200000,
      });
      expect(row.orderId, isEmpty);
      expect(row.customerName, isEmpty);
      expect(row.status, isEmpty);
      expect(row.balance, 300000);
    });

    test('ماندهٔ صفر یعنی تسویه‌شده', () {
      final row = DebtRow.fromJson(<String, dynamic>{
        'orderId': 'o',
        'total': 100,
        'paid': 100,
        'balance': 0,
      });
      expect(row.settled, isTrue);
    });

    test('withLedger فقط ردیف همان سفارش را وصله می‌کند', () {
      final row = DebtRow.fromJson(_rowJson());
      final patched = row.withLedger(
        const DebtLedger(
          orderId: 'order-1',
          customerPhone: '09120000000',
          total: 300000,
          paid: 300000,
          balance: 0,
        ),
      );
      expect(patched.paid, 300000);
      expect(patched.balance, 0);
      expect(patched.customerPhone, '09120000000');
      expect(patched.customerName, 'علی');

      final untouched = row.withLedger(
        const DebtLedger(
          orderId: 'order-2',
          customerPhone: '',
          total: 1,
          paid: 1,
          balance: 0,
        ),
      );
      expect(untouched, row);
    });
  });

  group('صفحهٔ فهرست', () {
    test('items و total و totals را می‌خواند', () {
      final page = DebtPage.fromJson(<String, dynamic>{
        'items': <Object?>[_rowJson()],
        'total': 7,
        'totals': <String, dynamic>{
          'count': 7,
          'total': 900000,
          'paid': 300000,
          'balance': 600000,
        },
      });
      expect(page.items, hasLength(1));
      expect(page.items.single.orderId, 'order-1');
      expect(page.total, 7);
      expect(page.totals.count, 7);
      expect(page.totals.balance, 600000);
    });

    test('totals گمشده خالی است، نه null', () {
      final page = DebtPage.fromJson(<String, dynamic>{});
      expect(page.items, isEmpty);
      expect(page.total, 0);
      expect(page.totals, DebtTotals.empty);
    });

    test('ردیف نامعتبر در items نادیده گرفته می‌شود', () {
      final page = DebtPage.fromJson(<String, dynamic>{
        'items': <Object?>['x', 1, _rowJson()],
      });
      expect(page.items, hasLength(1));
    });
  });

  group('جزئیات بدهی', () {
    test('دفتر، سفارش و تاریخچه را می‌خواند', () {
      final detail = DebtDetail.fromJson(<String, dynamic>{
        'debt': <String, dynamic>{
          'orderId': 'order-1',
          'customerPhone': '09123456789',
          'total': 500000,
          'paid': 200000,
          'balance': 300000,
        },
        'order': <String, dynamic>{
          'orderNumber': 'A-1001',
          'customerName': 'علی',
          'customerPhone': '09123456789',
          'total': 500000,
          'status': 'served',
        },
        'history': <Object?>[
          <String, dynamic>{
            'from': 'pending',
            'to': 'served',
            'at': '2026-10-26T08:00:00.000Z',
            'by': 'owner-1',
            'note': '',
          },
        ],
      });
      expect(detail.debt.orderId, 'order-1');
      expect(detail.debt.balance, 300000);
      expect(detail.order.orderNumber, 'A-1001');
      expect(detail.order.status, 'served');
      expect(detail.history, hasLength(1));
      expect(detail.history.single.to, 'served');
    });

    test('فیلد گمشده خطا نیست', () {
      final detail = DebtDetail.fromJson(<String, dynamic>{});
      expect(detail.debt.orderId, isEmpty);
      expect(detail.debt.balance, 0);
      expect(detail.order.orderNumber, isEmpty);
      expect(detail.history, isEmpty);
    });

    test('withLedger فقط دفتر را عوض می‌کند', () {
      final detail = DebtDetail.fromJson(<String, dynamic>{
        'debt': <String, dynamic>{
          'orderId': 'order-1',
          'total': 500,
          'paid': 100,
          'balance': 400,
        },
        'order': <String, dynamic>{'orderNumber': 'A-1', 'status': 'served'},
      });
      final patched = detail.withLedger(
        const DebtLedger(
          orderId: 'order-1',
          customerPhone: '',
          total: 500,
          paid: 500,
          balance: 0,
        ),
      );
      expect(patched.debt.balance, 0);
      expect(patched.order.orderNumber, 'A-1');
      expect(patched.order.status, 'served');
    });
  });
}
