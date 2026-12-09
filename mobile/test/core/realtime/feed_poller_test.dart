import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/realtime/feed_poller.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';

void main() {
  // این تست‌ها `pollOnce` را مستقیم صدا می‌زنند و هرگز `start()` نمی‌کنند،
  // پس هیچ تایمری ساخته نمی‌شود و تست قطعی و فوری است.
  group('FeedPoller', () {
    test('موفقیت، فاصله را به بازهٔ پایه برمی‌گرداند', () async {
      final poller = FeedPoller(onPoll: () async => PollOutcome.ok);
      expect(await poller.pollOnce(), PollOutcome.ok);
      expect(poller.currentInterval, FeedDefaults.interval);
    });

    test('خطای شبکه فاصله را زیاد می‌کند', () async {
      final poller = FeedPoller(onPoll: () async => PollOutcome.failed);
      expect(await poller.pollOnce(), PollOutcome.failed);
      expect(poller.currentInterval, const Duration(seconds: 60));
    });

    test('خطاهای پیاپی جمع می‌شوند', () async {
      final poller = FeedPoller(onPoll: () async => PollOutcome.failed);
      await poller.pollOnce();
      await poller.pollOnce();
      expect(poller.currentInterval, const Duration(seconds: 90));
    });

    test('موفقیت بعد از خطا، شمارنده را صفر می‌کند', () async {
      var fail = true;
      final poller = FeedPoller(
        onPoll: () async => fail ? PollOutcome.failed : PollOutcome.ok,
      );
      await poller.pollOnce();
      await poller.pollOnce();
      fail = false;
      await poller.pollOnce();
      expect(poller.currentInterval, FeedDefaults.interval);
    });

    test('۴۲۹ مستقیم به سقف پنج دقیقه می‌رود', () async {
      final poller = FeedPoller(onPoll: () async => PollOutcome.throttled);
      expect(await poller.pollOnce(), PollOutcome.throttled);
      expect(poller.currentInterval, FeedDefaults.maxInterval);
    });

    test('استثنای پیش‌بینی‌نشده مثل خطای شبکه رفتار می‌شود و زنجیره نمی‌شکند', () async {
      final poller = FeedPoller(
        onPoll: () async {
          throw Exception('boom');
        },
      );
      expect(await poller.pollOnce(), PollOutcome.failed);
    });

    test('دروازهٔ shouldPoll وقتی اپ در پس‌زمینه است درخواست نمی‌زند', () async {
      var calls = 0;
      final poller = FeedPoller(
        shouldPoll: () => false,
        onPoll: () async {
          calls += 1;
          return PollOutcome.ok;
        },
      );
      await poller.pollOnce();
      expect(calls, 0);
      // فاصله دست‌نخورده می‌ماند تا وقتی برگردیم، جهش نکند.
      expect(poller.currentInterval, FeedDefaults.interval);
    });

    test('پس از شکست، زنجیره دوباره زمان‌بندی می‌شود و گیر نمی‌کند', () async {
      var calls = 0;
      final poller = FeedPoller(
        onPoll: () async {
          calls += 1;
          return PollOutcome.failed;
        },
      );
      addTearDown(poller.stop);

      poller.start();
      await Future<void>.delayed(const Duration(milliseconds: 50));

      expect(calls, 1);
      expect(poller.currentInterval, const Duration(seconds: 60));
      expect(poller.isScheduled, isTrue);

      expect(await poller.pollOnce(), PollOutcome.failed);
      expect(calls, 2);
    });

    test('دور هم‌زمان دوم رد می‌شود', () async {
      var calls = 0;
      final poller = FeedPoller(
        onPoll: () async {
          calls += 1;
          await Future<void>.delayed(const Duration(milliseconds: 20));
          return PollOutcome.ok;
        },
      );
      final first = poller.pollOnce();
      final second = await poller.pollOnce();
      expect(second, PollOutcome.ok);
      await first;
      expect(calls, 1);
    });
  });
}
