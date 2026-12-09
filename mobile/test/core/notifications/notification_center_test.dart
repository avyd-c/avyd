import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/notifications/notification_center.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';

void main() {
  Map<String, dynamic> itemJson(String id) => <String, dynamic>{
    'id': id,
    'orderNumber': 'A-$id',
    'type': 'dine_in',
    'customerName': 'علی',
    'status': 'pending',
    'total': 100,
    'createdAt': '2026-10-16T08:00:00.000Z',
    'updatedAt': '2026-10-16T08:00:00.000Z',
  };

  group('noticesFrom', () {
    test('از هر تازه یک NewOrderNotice می‌سازد', () {
      final items = <OrderFeedItem>[
        OrderFeedItem.fromJson(itemJson('1')),
        OrderFeedItem.fromJson(itemJson('2')),
      ];
      final notices = noticesFrom(items);
      expect(notices, hasLength(2));
      expect(notices.map((n) => n.orderNumber), containsAll(<String>['A-1', 'A-2']));
      expect(notices.first.orderId, '1');
    });

    test('لیست خالی → لیست خالی', () {
      expect(noticesFrom(<OrderFeedItem>[]), isEmpty);
    });

    test('ضمیمهٔ نام مشتری', () {
      final notice = noticesFrom(<OrderFeedItem>[OrderFeedItem.fromJson(itemJson('x'))]).single;
      expect(notice.customerName, 'علی');
    });
  });

  group('NotificationCenter', () {
    test('رویداد منتشرشده به تمام مشترکان می‌رسد', () async {
      final center = NotificationCenter();
      final received = <NotificationEvent>[];
      final sub = center.events.listen(received.add);

      center.publish(
        NotificationEvent(
          kind: NotificationKind.orderCreated,
          title: 't',
          body: 'b',
          at: DateTime.now(),
        ),
      );
      await pumpEventQueue();
      expect(received, hasLength(1));
      await sub.cancel();
      await center.dispose();
    });
  });
}
