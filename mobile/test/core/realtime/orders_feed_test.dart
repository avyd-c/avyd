import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/realtime/orders_feed.dart';

void main() {
  Map<String, dynamic> itemJson(String id, {String status = 'pending'}) =>
      <String, dynamic>{
        'id': id,
        'orderNumber': 'A-$id',
        'type': 'dine_in',
        'table': '3',
        'customerName': 'علی',
        'status': status,
        'total': 125000,
        'createdAt': '2026-10-16T08:00:00.000Z',
        'updatedAt': '2026-10-16T08:00:00.000Z',
      };

  group('تفسیر پاسخ فید', () {
    test('نویسه‌های لازم را می‌خواند و بقیه را نادیده می‌گیرد', () {
      final page = parseOrderFeed(<String, dynamic>{
        'serverTime': '2026-10-16T08:05:00.000Z',
        'hasChanges': true,
        'hasMore': false,
        'updated': <Object?>[
          itemJson('1'),
          // فیلدهای اضافه‌ای که شاید بعداً سرور اضافه کند نباید بشکنند.
          <String, dynamic>{...itemJson('2'), 'brandNewField': 42},
        ],
        // سرور summary هم می‌فرستد؛ اپ فعلاً آن را نمی‌خواند.
        'summary': <String, dynamic>{'today': 4, 'active': 2},
      });

      expect(page.serverTime, '2026-10-16T08:05:00.000Z');
      expect(page.hasChanges, isTrue);
      expect(page.updated, hasLength(2));
      expect(page.updated.first.orderNumber, 'A-1');
      expect(page.updated.first.status, 'pending');
      expect(page.updated.first.total, 125000);
      expect(page.updated.first.createdAtDate, isNotNull);
    });

    test('updated خالی، خطا نیست', () {
      final page = parseOrderFeed(<String, dynamic>{
        'serverTime': '2026-10-16T08:05:00.000Z',
        'hasChanges': false,
        'hasMore': false,
      });
      expect(page.updated, isEmpty);
      expect(page.hasChanges, isFalse);
    });

    test('تلفن اگر در پاسخ باشد خوانده می‌شود و غایب null می‌ماند', () {
      final page = parseOrderFeed(<String, dynamic>{
        'serverTime': '2026-10-16T08:05:00.000Z',
        'updated': <Object?>[
          <String, dynamic>{...itemJson('1'), 'customerPhone': '09123456789'},
          itemJson('2'),
        ],
      });
      expect(page.updated.first.customerPhone, '09123456789');
      expect(page.updated.last.customerPhone, isNull);
    });

    test('جفت کِرسر ادامه را می‌خواند و غایب را null می‌گذارد', () {
      final page = parseOrderFeed(<String, dynamic>{
        'serverTime': '2026-10-16T08:05:00.000Z',
        'hasChanges': true,
        'hasMore': true,
        'nextCursorUpdatedAt': '2026-10-16T08:04:59.123Z',
        'nextCursorId': 'a9',
      });
      expect(page.nextCursorUpdatedAt, '2026-10-16T08:04:59.123Z');
      expect(page.nextCursorId, 'a9');

      // سرور قدیمی این فیلدها را ندارد.
      final old = parseOrderFeed(<String, dynamic>{
        'serverTime': '2026-10-16T08:05:00.000Z',
        'hasChanges': false,
        'hasMore': true,
      });
      expect(old.nextCursorUpdatedAt, isNull);
      expect(old.nextCursorId, isNull);
    });
  });

  group('نشانهٔ زمانی (watermark)', () {
    final page = OrderFeedPage(
      serverTime: '2026-10-16T08:05:00.000Z',
      hasChanges: true,
      updated: const <OrderFeedItem>[],
      hasMore: false,
    );

    test('وقتی همهٔ صفحه‌ها آمده‌اند، جلو می‌رود', () {
      expect(nextWatermark(current: '2026-10-16T08:00:00.000Z', page: page), '2026-10-16T08:05:00.000Z');
    });

    test('وقتی hasMore است، **جلو نمی‌رود**', () {
      // جلو رفتن در این حالت یعنی آن سفارش‌ها برای همیشه از فید گم می‌شوند.
      const partial = OrderFeedPage(
        serverTime: '2026-10-16T08:05:00.000Z',
        hasChanges: true,
        updated: <OrderFeedItem>[],
        hasMore: true,
      );
      expect(nextWatermark(current: '2026-10-16T08:00:00.000Z', page: partial), '2026-10-16T08:00:00.000Z');
    });

    test('اولین دور (current == null) نشانه را می‌سازد', () {
      expect(nextWatermark(current: null, page: page), '2026-10-16T08:05:00.000Z');
    });
  });

  group('قدم فید (walk)', () {
    OrderFeedPage page(
      String serverTime, {
      bool hasMore = false,
      String? cursorUpdatedAt,
      String? cursorId,
      List<OrderFeedItem> updated = const <OrderFeedItem>[],
    }) => OrderFeedPage(
      serverTime: serverTime,
      hasChanges: updated.isNotEmpty,
      updated: updated,
      hasMore: hasMore,
      nextCursorUpdatedAt: cursorUpdatedAt,
      nextCursorId: cursorId,
    );

    test('صفحهٔ اول قدم را باز می‌کند و serverTime را نگه می‌دارد', () {
      final walk = advanceWalk(
        const FeedWalk(since: 's0'),
        page('t1', hasMore: true, cursorUpdatedAt: 'u1', cursorId: 'c1'),
      );
      expect(walk.since, 's0');
      expect(walk.walkSince, 't1');
      expect(walk.cursorUpdatedAt, 'u1');
      expect(walk.cursorId, 'c1');
    });

    test('hasMore با کِرسر، since را عوض نمی‌کند', () {
      const walk = FeedWalk(
        since: 's0',
        walkSince: 't1',
        cursorUpdatedAt: 'u1',
        cursorId: 'c1',
      );
      final next = advanceWalk(
        walk,
        page('t2', hasMore: true, cursorUpdatedAt: 'u2', cursorId: 'c2'),
      );
      expect(next.since, 's0');
      expect(next.walkSince, 't1');
      expect(next.cursorUpdatedAt, 'u2');
      expect(next.cursorId, 'c2');
    });

    test('پایان قدم، نشانه را به serverTime صفحهٔ اول می‌رساند نه آخر', () {
      const walk = FeedWalk(
        since: 's0',
        walkSince: 't1',
        cursorUpdatedAt: 'u1',
        cursorId: 'c1',
      );
      final next = advanceWalk(walk, page('t3'));
      expect(next.since, 't1');
      expect(next.walkSince, isNull);
      expect(next.cursorUpdatedAt, isNull);
      expect(next.cursorId, isNull);
    });

    test('سرور قدیمی: hasMore بدون کِرسر، since را نگه می‌دارد و کِرسر را پاک می‌کند', () {
      const walk = FeedWalk(
        since: 's0',
        walkSince: 't1',
        cursorUpdatedAt: 'u1',
        cursorId: 'c1',
      );
      final next = advanceWalk(walk, page('t2', hasMore: true));
      expect(next.since, 's0');
      expect(next.hasCursor, isFalse);
    });

    test('پاسخ خالی قدم را تکان نمی‌دهد', () {
      const walk = FeedWalk(
        since: 's0',
        walkSince: 't1',
        cursorUpdatedAt: 'u1',
        cursorId: 'c1',
      );
      expect(advanceWalk(walk, null), walk);
    });

    test('نیمهٔ جفت هرگز فرستاده نمی‌شود', () {
      final half = feedWalkQuery(
        const FeedWalk(since: 's0', cursorUpdatedAt: 'u1'),
      );
      expect(half.since, 's0');
      expect(half.cursorUpdatedAt, isNull);
      expect(half.cursorId, isNull);

      final full = feedWalkQuery(
        const FeedWalk(since: 's0', cursorUpdatedAt: 'u1', cursorId: 'c1'),
      );
      expect(full.cursorUpdatedAt, 'u1');
      expect(full.cursorId, 'c1');
    });
  });

  group('یکسان‌سازی ردیف‌ها', () {
    test('ردیف تکراری با همان id یک سطر می‌شود و آخرین نسخه می‌ماند', () {
      final rows = dedupeFeedRows(<OrderFeedItem>[
        OrderFeedItem.fromJson(itemJson('1')),
        OrderFeedItem.fromJson(itemJson('2')),
        OrderFeedItem.fromJson(itemJson('1', status: 'ready')),
      ]);
      expect(rows.map((row) => row.id), <String>['1', '2']);
      expect(rows.first.status, 'ready');
    });
  });

  group('عقب‌نشینی', () {
    test('اولین خطا: ۳۰ ثانیه + ۳۰ = یک دقیقه', () {
      expect(feedBackoff(failures: 1, throttled: false), const Duration(seconds: 60));
    });

    test('خطاهای پیاپی جمع می‌شوند', () {
      expect(feedBackoff(failures: 2, throttled: false), const Duration(seconds: 90));
    });

    test('سقف پنج دقیقه', () {
      expect(feedBackoff(failures: 50, throttled: false), FeedDefaults.maxInterval);
    });

    test('۴۲۹ یعنی مستقیم به سقف', () {
      expect(feedBackoff(failures: 1, throttled: true), FeedDefaults.maxInterval);
    });
  });

  group('تشخیص سفارش تازه', () {
    final items = <OrderFeedItem>[
      OrderFeedItem.fromJson(itemJson('1')),
      OrderFeedItem.fromJson(itemJson('2')),
    ];

    test('گرم‌کردن: ثبت می‌شود ولی اعلام نمی‌شود', () {
      final detector = NewOrderDetector();
      expect(detector.accept(items, warmUp: true), isEmpty);
      expect(detector.seenCount, 2);
    });

    test('بعد از گرم‌کردن، همان‌ها تازه نیستند', () {
      final detector = NewOrderDetector();
      detector.accept(items, warmUp: true);
      expect(detector.accept(items), isEmpty);
    });

    test('سفارش تازه جدا می‌شود', () {
      final detector = NewOrderDetector();
      detector.accept(items, warmUp: true);
      final fresh = detector.accept(<OrderFeedItem>[
        ...items,
        OrderFeedItem.fromJson(itemJson('3')),
      ]);
      expect(fresh.map((item) => item.id), <String>['3']);
    });

    test('تغییر وضعیتِ سفارش دیده‌شده، «تازه» نیست', () {
      // سفارش ۱ را دیده‌ایم، حالا وضعیتش عوض شده و دوباره در فید آمده.
      final detector = NewOrderDetector();
      detector.accept(<OrderFeedItem>[OrderFeedItem.fromJson(itemJson('1'))], warmUp: true);
      final changed = OrderFeedItem.fromJson(itemJson('1', status: 'preparing'));
      expect(detector.accept(<OrderFeedItem>[changed]), isEmpty);
    });

    test('تعویض نشست، شمارنده را صفر می‌کند', () {
      final detector = NewOrderDetector();
      detector.accept(items, warmUp: true);
      detector.reset();
      expect(detector.seenCount, 0);
      expect(detector.accept(items), hasLength(2));
    });
  });
}
