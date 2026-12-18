import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/orders/order_board.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';

OrderFeedItem row(String id, {String status = 'pending', String? phone}) =>
    OrderFeedItem.fromJson(<String, dynamic>{
      'id': id,
      'orderNumber': 'A-$id',
      'type': 'dine_in',
      'table': '3',
      'customerName': 'علی',
      'customerPhone': phone,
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

    test('وصلهٔ فید تلفن ردیف را پاک نمی‌کند', () {
      // فید تلفن را عمداً نمی‌فرستد؛ ردیفی که از پاسخ کامل آمده باید نگهش دارد.
      final merged = mergeFeedRows(
        current: <OrderFeedItem>[row('1', phone: '09123456789')],
        updated: <OrderFeedItem>[row('1', status: 'ready')],
      );
      expect(merged.single.status, 'ready');
      expect(merged.single.customerPhone, '09123456789');
    });

    test('اگر روزی فید تلفن بفرستد، همان جایگزین می‌شود', () {
      final merged = mergeFeedRows(
        current: <OrderFeedItem>[row('1', phone: '09120000000')],
        updated: <OrderFeedItem>[row('1', phone: '09330000000')],
      );
      expect(merged.single.customerPhone, '09330000000');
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

    final withPhones = <OrderFeedItem>[
      row('1', phone: '09123456789'),
      row('2', phone: '09331234567'),
    ];

    test('جستجوی تلفن با ارقام لاتین و فارسی', () {
      expect(
        filterBoard(orders: withPhones, search: '0912').map((item) => item.id),
        <String>['1'],
      );
      expect(
        filterBoard(orders: withPhones, search: '۰۹۱۲').map((item) => item.id),
        <String>['1'],
      );
    });

    test('فاصله، خط تیره، پرانتز و کد کشور در مقایسه نادیده می‌شوند', () {
      final formatted = <OrderFeedItem>[
        row('3', phone: '+98 (912) 345-6789'),
      ];
      expect(filterBoard(orders: formatted, search: '9123456789'), hasLength(1));
      expect(filterBoard(orders: formatted, search: '+98-912'), hasLength(1));
    });

    test('تلفن نامطابق ردیف را نمی‌آورد', () {
      expect(filterBoard(orders: withPhones, search: '0999'), isEmpty);
    });

    test('ردیف بدون تلفن با جستجوی تلفن نمی‌آید', () {
      expect(filterBoard(orders: <OrderFeedItem>[row('1')], search: '0912'), isEmpty);
    });

    test('جستجوی غیرشماره به تلفن نمی‌چسبد', () {
      // «A-9» بعد از نرمال‌سازی فقط «9» است؛ نباید هر تلفنی با رقم ۹ را بیاورد.
      final onlyPhone = <OrderFeedItem>[row('1', phone: '09123456789')];
      expect(filterBoard(orders: onlyPhone, search: 'A-9'), isEmpty);
    });
  });
}
