import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('OrderCreated.fromJson', () {
    test('زیرمجموعهٔ پاسخ را از data می‌خواند', () {
      final created = OrderCreated.fromJson(<String, dynamic>{
        'id': 'order-1',
        'orderNumber': 'A-1001',
        'status': 'pending',
        'total': 250000,
        'createdAt': '2026-12-14T10:00:00.000Z',
        'items': <Object?>[],
      });

      expect(created.id, 'order-1');
      expect(created.orderNumber, 'A-1001');
      expect(created.status, 'pending');
      expect(created.total, 250000);
      expect(created.createdAtDate, DateTime.utc(2026, 12, 14, 10));
    });

    test('پوشش کامل {success, data} را هم می‌پذیرد', () {
      final created = OrderCreated.fromJson(<String, dynamic>{
        'success': true,
        'message': 'سفارش ثبت شد',
        'statusCode': 201,
        'data': <String, dynamic>{
          'id': 'order-1',
          'orderNumber': 'A-1001',
          'status': 'pending',
          'total': 1000,
          'createdAt': '2026-12-14T10:00:00.000Z',
        },
      });

      expect(created.orderNumber, 'A-1001');
      expect(created.total, 1000);
    });

    test('فیلد گمشده با پیش‌فرض امن خوانده می‌شود', () {
      final created = OrderCreated.fromJson(<String, dynamic>{});

      expect(created.id, '');
      expect(created.orderNumber, '');
      expect(created.status, 'pending');
      expect(created.total, 0);
      expect(created.createdAt, '');
      expect(created.createdAtDate, isNull);
    });

    test('_id قدیمی fallback است', () {
      final created = OrderCreated.fromJson(<String, dynamic>{
        '_id': 'legacy-1',
        'orderNumber': 'A-1',
      });

      expect(created.id, 'legacy-1');
    });
  });

  group('مدل‌های بدنه', () {
    test('OrderLineSelection.fromJson هر دو فیلد را می‌خواند', () {
      final parsed = OrderLineSelection.fromJson(<String, dynamic>{
        'groupName': 'اندازه',
        'optionName': 'بزرگ',
      });

      expect(
        parsed,
        const OrderLineSelection(groupName: 'اندازه', optionName: 'بزرگ'),
      );
    });

    test('OrderLineSelection.fromJson فیلد گمشده را خالی می‌گذارد', () {
      final parsed = OrderLineSelection.fromJson(<String, dynamic>{});

      expect(parsed.groupName, '');
      expect(parsed.optionName, '');
    });

    test('selected options فقط groupName/optionName را می‌فرستد', () {
      const selection = OrderLineSelection(
        groupName: 'اندازه',
        optionName: 'بزرگ',
      );

      expect(selection.toJson(), <String, dynamic>{
        'groupName': 'اندازه',
        'optionName': 'بزرگ',
      });
      expect(selection.toJson().keys, hasLength(2));
    });

    test('خط سفارش selections خالی را حذف می‌کند', () {
      const line = ManualOrderLine(menuItemId: 'item-1', qty: 2);

      expect(line.toJson(), <String, dynamic>{
        'menuItemId': 'item-1',
        'qty': 2,
      });
      expect(line.toJson().keys, hasLength(2));
    });

    test('خط سفارش selections را وقتی هست می‌فرستد', () {
      const line = ManualOrderLine(
        menuItemId: 'item-1',
        qty: 1,
        selections: <OrderLineSelection>[
          OrderLineSelection(groupName: 'g', optionName: 'o'),
        ],
      );

      expect(line.toJson()['selections'], <Object?>[
        <String, dynamic>{'groupName': 'g', 'optionName': 'o'},
      ]);
    });
  });
}
