import 'package:avyd_mobile/core/debts/debt_models.dart';

/// صفحه‌بندی فهرست بدهی‌ها — منطق خالص، بدون شبکه و ویجت.
///
/// فهرست با `GET /order/debt?page=&limit=` می‌آید و تعداد کل در `data.total`
/// است (نه `meta`؛ کنترلر `results.message(data, …)` برمی‌گرداند).
abstract final class DebtPagination {
  /// اندازهٔ صفحهٔ فهرست — سقف DTO ۱۰۰ است و ۲۰ همان پیش‌فرض سرور.
  static const int pageSize = 20;

  /// صفحهٔ بعد؛ از هیچ (`0`) به صفحهٔ اول می‌رسد.
  static int nextPage(int current) => current < 1 ? 1 : current + 1;

  /// آیا بعد از این صفحه هنوز ردیفی روی سرور هست؟
  ///
  /// `received` تعداد ردیف‌های واقعی همان پاسخ است: صفحهٔ خالی یعنی «تمام»،
  /// حتی اگر `total` کهنه مانده باشد.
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

  /// افزودن صفحهٔ بعد به ردیف‌های فعلی، با یکسان‌سازی `orderId`.
  ///
  /// ردیف‌های فعلی سر جایشان می‌مانند و ردیف تکراری مرز صفحه دوباره اضافه
  /// نمی‌شود؛ `orderId` خالی را نمی‌توان یکسان‌سازی کرد، پس رد می‌شود.
  static List<DebtRow> appendPage({
    required List<DebtRow> current,
    required List<DebtRow> incoming,
  }) {
    if (incoming.isEmpty) {
      return current;
    }
    final seen = <String>{
      for (final row in current)
        if (row.orderId.isNotEmpty) row.orderId,
    };
    final merged = <DebtRow>[...current];
    for (final row in incoming) {
      if (row.orderId.isNotEmpty && !seen.add(row.orderId)) {
        continue;
      }
      merged.add(row);
    }
    return merged;
  }
}
