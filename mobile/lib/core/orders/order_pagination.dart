import 'package:avyd_mobile/core/realtime/orders_feed.dart';

/// صفحه‌بندی فهرست سفارش‌ها — منطق خالص، بدون شبکه و ویجت.
///
/// فهرست با `GET /orders?page=&limit=` می‌آید و `total` در `meta` پاسخ است؛
/// همان قرارداد وب. این توابع فقط با عدد و ردیف کار می‌کنند تا کنترلر و
/// تست‌های pure همین‌ها را صدا بزنند.
abstract final class OrderPagination {
  /// صفحهٔ بعد؛ از هیچ (`0`) به صفحهٔ اول می‌رسد.
  static int nextPage(int current) => current < 1 ? 1 : current + 1;

  /// آیا بعد از این صفحه هنوز ردیفی روی سرور هست؟
  ///
  /// `received` باید تعداد ردیف‌های واقعی همان پاسخ باشد: صفحهٔ خالی یعنی
  /// «تمام»، حتی اگر `total` کهنه مانده باشد.
  static bool hasMore({
    required int page,
    required int total,
    required int limit,
    required int received,
  }) {
    if (page < 1 || limit < 1 || received < 1) {
      return false;
    }
    return page * limit < total;
  }

  /// افزودن صفحهٔ بعد به ردیف‌های فعلی، با یکسان‌سازی `id`.
  ///
  /// ردیف‌های فعلی سر جایشان می‌مانند (آخرین وضعیتشان از فید آمده) و ردیف
  /// تکراری صفحهٔ بعد دوباره اضافه نمی‌شود؛ مرز صفحه‌ها می‌تواند یک سفارش را
  /// دو بار برگرداند.
  static List<OrderFeedItem> appendPage({
    required List<OrderFeedItem> current,
    required List<OrderFeedItem> incoming,
  }) {
    if (incoming.isEmpty) {
      return current;
    }
    final seen = <String>{
      for (final row in current)
        if (row.id.isNotEmpty) row.id,
    };
    final merged = <OrderFeedItem>[...current];
    for (final row in incoming) {
      // id خالی را نمی‌توان یکسان‌سازی کرد؛ مثل `dedupeFeedRows` رد می‌شود.
      if (row.id.isNotEmpty && !seen.add(row.id)) {
        continue;
      }
      merged.add(row);
    }
    return merged;
  }
}
