import 'dart:async';

import 'package:avyd_mobile/core/realtime/orders_feed.dart';

/// نتیجهٔ یک دور پولینگ.
///
/// به‌جای `try/catch` در پولر، callback **نتیجه را برمی‌گرداند**. دلیل: اپ وقتی
/// به پس‌زمینه می‌رود یا آفلاین می‌شود هیچ exceptionی رخ نمی‌دهد و نباید مثل
/// خطای شبکه عقب‌نشینی کند.
enum PollOutcome {
  /// داده رسید (حتی اگر خالی بود).
  ok,

  /// خطای شبکه یا سرور.
  failed,

  /// ۴۲۹ — سقف نرخ. بلافاصله به بیشترین فاصله می‌رویم.
  throttled,
}

typedef PollCallback = Future<PollOutcome> Function();

/// پولر زنجیره‌ای: تا وقتی یک درخواست تمام نشده، درخواست بعدی شروع نمی‌شود.
///
/// چرا `Timer` زنجیره‌ای و نه `Timer.periodic`: با `periodic` اگر یک درخواست
/// ۳۰ ثانیه طول بکشد، دو درخواست هم‌زمان روی شبکه می‌افتند و سقف نرخ سرور
/// (۶۰ در دقیقه برای `/orders/feed`) را می‌خورید. وب هم دقیقاً همین کار را
/// می‌کند (`use-orders-live.ts`).
///
/// [shouldPoll] یک دروازهٔ اختیاری است: اپ آن را به «اپ در پس‌زمینه است یا
/// آفلاین» وصل می‌کند. در آن حالت پولر اصلاً درخواست نمی‌زند و فقط تایمر را
/// نگه می‌دارد — و به محض برگشتن به foreground بلافاصله یک دور می‌زند.
class FeedPoller {
  FeedPoller({required this.onPoll, Duration? interval, this.shouldPoll})
    : _interval = interval ?? FeedDefaults.interval;

  final PollCallback onPoll;
  final bool Function()? shouldPoll;

  final Duration _interval;

  Timer? _timer;
  Duration _wait = FeedDefaults.interval;
  int _failures = 0;
  bool _running = false;
  bool _busy = false;

  bool get isRunning => _running;

  /// آیا تایمر بعدی مسلح است؟ برای تستِ بازه‌بندی مجدد پس از شکست.
  bool get isScheduled => _timer?.isActive ?? false;

  /// فاصلهٔ فعلی بین دورها — برای نمایش/دیباگ، و برای تست.
  Duration get currentInterval => _wait;

  void start() {
    if (_running) {
      return;
    }
    _running = true;
    _schedule(Duration.zero);
  }

  void stop() {
    _running = false;
    _timer?.cancel();
    _timer = null;
  }

  /// برگشت به foreground: یک دور فوری، بدون انتظار فاصلهٔ قبلی.
  void poke() {
    if (!_running) {
      start();
      return;
    }
    _schedule(Duration.zero);
  }

  void dispose() => stop();

  /// یک دور. عمومی است تا تست بتواند بدون تایمر، منطق را صدا بزند.
  Future<PollOutcome> pollOnce() async {
    if (_busy) {
      return PollOutcome.ok;
    }
    final gate = shouldPoll;
    if (gate != null && !gate()) {
      _schedule(_wait);
      return PollOutcome.ok;
    }

    _busy = true;
    PollOutcome outcome;
    try {
      outcome = await onPoll();
    } on Object {
      // استثنای پیش‌بینی‌نشده هم نباید زنجیره را بشکند؛ مثل خطای شبکه رفتار کن.
      outcome = PollOutcome.failed;
    } finally {
      _busy = false;
    }

    _failures = outcome == PollOutcome.ok ? 0 : _failures + 1;
    _wait = switch (outcome) {
      PollOutcome.ok => _interval,
      PollOutcome.failed => feedBackoff(failures: _failures, throttled: false),
      PollOutcome.throttled => feedBackoff(failures: _failures, throttled: true),
    };
    _schedule(_wait);
    return outcome;
  }

  void _schedule(Duration delay) {
    _timer?.cancel();
    if (!_running) {
      return;
    }
    _timer = Timer(delay, () {
      unawaited(pollOnce());
    });
  }
}
