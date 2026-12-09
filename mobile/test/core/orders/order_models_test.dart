import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/orders/order_models.dart';

void main() {
  Map<String, dynamic> detailJson() => <String, dynamic>{
    'id': 'order-1',
    'orderNumber': 'A-1001',
    'type': 'dine_in',
    'table': '3',
    'customerName': 'علی',
    'customerPhone': '09123456789',
    'status': 'pending',
    'items': <Object?>[
      <String, dynamic>{
        'menuItemId': 'm1',
        'nameSnapshot': 'چلوکباب',
        'unitPriceSnapshot': 120000,
        'qty': 2,
        'lineTotal': 240000,
      },
    ],
    'subtotal': 240000,
    'discount': 0,
    'total': 240000,
    'statusHistory': <Object?>[
      <String, dynamic>{
        'from': '',
        'to': 'pending',
        'at': '2026-10-26T08:00:00.000Z',
        'by': 'owner-1',
        'note': '',
      },
    ],
    'notes': '',
    'source': 'owner',
    'cancelReason': '',
    'createdAt': '2026-10-26T08:00:00.000Z',
    'updatedAt': '2026-10-26T08:05:00.000Z',
  };

  group('جزئیات سفارش', () {
    test('همهٔ فیلدهای بک‌اند را می‌خواند', () {
      final detail = OrderDetail.fromJson(detailJson());
      expect(detail.id, 'order-1');
      expect(detail.orderNumber, 'A-1001');
      expect(detail.items, hasLength(1));
      expect(detail.items.single.nameSnapshot, 'چلوکباب');
      expect(detail.items.single.lineTotal, 240000);
      expect(detail.total, 240000);
      expect(detail.statusHistory, hasLength(1));
      expect(detail.createdAtDate, isNotNull);
    });

    test('فیلد گمشده خطا نیست', () {
      final detail = OrderDetail.fromJson(<String, dynamic>{});
      expect(detail.id, isEmpty);
      expect(detail.status, 'pending');
      expect(detail.items, isEmpty);
      expect(detail.total, 0);
    });

    test('_id بک‌اند هم خوانده می‌شود', () {
      final detail = OrderDetail.fromJson(<String, dynamic>{'_id': 'abc'});
      expect(detail.id, 'abc');
    });

    test('selectedOptions پارس و قیمت مؤثر محاسبه می‌شود', () {
      final json = detailJson();
      final items = json['items'] as List;
      final rawItem = items.single as Map<String, dynamic>;
      rawItem['selectedOptions'] = <Object?>[
        <String, dynamic>{
          'groupName': 'پنیر',
          'optionName': 'پنیر اضافه',
          'priceDelta': 20000,
        },
      ];
      rawItem['lineTotal'] = 280000;
      final detail = OrderDetail.fromJson(json);
      final item = detail.items.single;
      expect(item.selectedOptions, hasLength(1));
      expect(item.selectedOptions.single.groupName, 'پنیر');
      expect(item.selectedOptions.single.optionName, 'پنیر اضافه');
      expect(item.selectedOptions.single.priceDelta, 20000);
      expect(item.effectiveUnitPrice, 140000);
      expect(item.lineTotal, 280000);
    });

    test('بدون selectedOptions قیمت مؤثر برابر پایه است', () {
      final detail = OrderDetail.fromJson(detailJson());
      final item = detail.items.single;
      expect(item.selectedOptions, isEmpty);
      expect(item.effectiveUnitPrice, item.unitPriceSnapshot);
    });
  });

  group('خلاصه', () {
    test('شمارش و درآمد را می‌خواند', () {
      final summary = OrderSummary.fromJson(<String, dynamic>{
        'byStatus': <String, dynamic>{'pending': 2, 'ready': 1},
        'today': 3,
        'active': 3,
        'revenue': <String, dynamic>{'total': 500000, 'today': 300000, 'active': 200000},
        'topItems': <Object?>[
          <String, dynamic>{'name': 'چلوکباب', 'qty': 4, 'revenue': 480000},
        ],
      });
      expect(summary.countFor('pending'), 2);
      expect(summary.countFor('served'), 0);
      expect(summary.today, 3);
      expect(summary.revenue.today, 300000);
      expect(summary.topItems.single.name, 'چلوکباب');
    });

    test('خلاصهٔ گمشده خالی است نه null', () {
      final summary = OrderSummary.fromJson(<String, dynamic>{});
      expect(summary.today, 0);
      expect(summary.countFor('pending'), 0);
      expect(summary.topItems, isEmpty);
    });
  });
}
