import 'package:equatable/equatable.dart';


// ─────────────────────────────────────────────────────────────────────────────
// منطق خالص کانال بلادرنگ.
//
// این فایل **هیچ I/O ندارد** — همان چیزی که `live-feed.ts` در وب هست و همان
// چیزی که تست می‌شود. منطق از سرور آمده، از خودمان نیست:
//
//   GET /orders/feed?since=<serverTime قبلی>&limit=50
//   → { serverTime, hasChanges, updated[], hasMore, summary }
//
// چرا پولینگ و نه WebSocket/SSE؟ چون بک‌اند هیچ‌کدام را ندارد
// (`known-gaps.md` §۷: «setInterval — آگاهانه ساده نگه داشته شده») و ساختن
// آن یک تصمیم جداگانه با اثر روی زیرساخت است، نه جزئیات اپ.
// ─────────────────────────────────────────────────────────────────────────────

/// یک ردیف فشردهٔ سفارش — همان ۹ فیلدی که سرور می‌فرستد.
///
/// عمداً آیتم‌های سفارش، شمارهٔ مشتری و تاریخچه اینجا **نیست**:
// `OrderFeedItemResponse` در بک‌اند هم آن‌ها را نمی‌فرستد تا فید سبک بماند
/// (`backend/src/order/order.service.ts:93-98`).
class OrderFeedItem extends Equatable {
  const OrderFeedItem({
    required this.id,
    required this.orderNumber,
    required this.type,
    required this.customerName,
    required this.status,
    required this.total,
    required this.createdAt,
    required this.updatedAt,
    this.table,
  });

  factory OrderFeedItem.fromJson(Map<String, dynamic> json) => OrderFeedItem(
    id: json['id'] as String? ?? '',
    orderNumber: json['orderNumber'] as String? ?? '',
    // dine_in | takeaway | delivery
    type: json['type'] as String? ?? 'dine_in',
    // برای سفارش سرو در محل.
    table: json['table'] as String?,
    customerName: json['customerName'] as String? ?? '',
    status: json['status'] as String? ?? 'pending',
    total: (json['total'] as num?)?.toInt() ?? 0,
    createdAt: json['createdAt'] as String? ?? '',
    updatedAt: json['updatedAt'] as String? ?? '',
  );

  final String id;
  final String orderNumber;

  /// `dine_in | takeaway | delivery`
  final String type;

  final String? table;
  final String customerName;

  /// `pending confirmed preparing ready served completed cancelled`
  final String status;

  /// تومان.
  final int total;

  final String createdAt;
  final String updatedAt;

  DateTime? get createdAtDate => DateTime.tryParse(createdAt);

  DateTime? get updatedAtDate => DateTime.tryParse(updatedAt);

  @override
  List<Object?> get props => <Object?>[
    id,
    orderNumber,
    type,
    table,
    customerName,
    status,
    total,
    createdAt,
    updatedAt,
  ];
}

/// یک پاسخ کامل از `/orders/feed`.
class OrderFeedPage extends Equatable {
  const OrderFeedPage({
    required this.serverTime,
    required this.hasChanges,
    required this.updated,
    required this.hasMore,
  });

  factory OrderFeedPage.fromJson(Map<String, dynamic> json) => OrderFeedPage(
    // `serverTime` **قبل از** خواندن از دیتابیس مهر می‌شود
    // (`order.service.ts:486`)، پس اگر چیزی بین مهر و خواندن تغییر کند، در
    // پاسخ بعدی می‌آید و چیزی گم نمی‌شود.
    serverTime: json['serverTime'] as String? ?? '',
    hasChanges: json['hasChanges'] as bool? ?? false,
    hasMore: json['hasMore'] as bool? ?? false,
    updated: (json['updated'] as List?)
            ?.whereType<Map<String, dynamic>>()
            .map(OrderFeedItem.fromJson)
            .toList(growable: false) ??
        const <OrderFeedItem>[],
  );

  /// مهر زمانی سرور — همان چیزی که دفعهٔ بعد به‌عنوان `since` می‌فرستیم.
  final String serverTime;

  final bool hasChanges;
  final List<OrderFeedItem> updated;

  /// صفحهٔ بعدی هم هست ⇒ نباید نشانه را جلو ببریم.
  final bool hasMore;

  @override
  List<Object?> get props => <Object?>[
    serverTime,
    hasChanges,
    updated,
    hasMore,
  ];
}

/// پارامترهای ثابت پولینگ.
///
/// این‌ها **همان اعداد وب‌اند** (`frontend/src/features/order/live-feed.ts`) تا
/// دو کلاینت رفتار یکسان داشته باشند و بتوان مقایسه‌شان کرد.
abstract final class FeedDefaults {
  /// فاصلهٔ عادی بین دو درخواست.
  static const Duration interval = Duration(seconds: 30);

  /// سقف عقب‌نشینی.
  static const Duration maxInterval = Duration(minutes: 5);

  /// گام افزایشی عقب‌نشینی.
  static const Duration backoffStep = Duration(seconds: 30);

  /// `limit` هر درخواست. سقف سرور ۱۰۰ است.
  static const int pageSize = 50;
}

/// عقب‌نشینی: `base + step × failures`، سقف [FeedDefaults.maxInterval].
///
/// سقف‌ها و گام عیناً از وب کپی شده‌اند. ۴۲۹ یعنی سقف نرخ خورده‌ایم و
/// بلافاصله می‌رویم روی بیشترین فاصله — زیرا سرور گفته کند نرو.
Duration feedBackoff({required int failures, required bool throttled}) {
  if (throttled) {
    return FeedDefaults.maxInterval;
  }
  final step = FeedDefaults.backoffStep * failures;
  final next = FeedDefaults.interval + step;
  return next > FeedDefaults.maxInterval ? FeedDefaults.maxInterval : next;
}

/// نشانهٔ زمانی (watermark) بعدی.
///
/// فقط وقتی `hasMore == false` جلو می‌رود. اگر صفحهٔ بعدی هم هست و ما نشانه را
/// جلو ببریم، آن سفارش‌ها برای همیشه از فید گم می‌شوند — همان باگی که وب با همین
/// شرط جلویش را گرفته است.
String? nextWatermark({required String? current, required OrderFeedPage page}) =>
    page.hasMore ? current : page.serverTime;

/// تشخیص سفارش «تازه» در برابر تغییر وضعیت.
///
/// همان چیزی که `freshItems()` در وب می‌کند: مجموعهٔ idهایی که در این نشست
/// دیده شده. اولین پاسخ **گرم‌کردن** است — وگرنه ورود به صفحه، ۵۰ سفارش
/// قدیمی را به‌عنوان «سفارش جدید» اعلام می‌کند.
class NewOrderDetector {
  NewOrderDetector();

  final Set<String> _seen = <String>{};

  int get seenCount => _seen.length;

  /// [warmUp] یعنی «این‌ها را ثبت کن ولی اعلام نکن».
  List<OrderFeedItem> accept(
    List<OrderFeedItem> items, {
    bool warmUp = false,
  }) {
    final fresh = <OrderFeedItem>[];
    for (final item in items) {
      if (_seen.add(item.id)) {
        if (!warmUp) {
          fresh.add(item);
        }
      }
    }
    return fresh;
  }

  /// با تعویض نشست باید صفر شود، وگرنه سفارش‌های نشست قبلی «تازه» حساب
  /// نمی‌شوند.
  void reset() => _seen.clear();
}

/// ساخت مدل از پاسخ خام — جداسازی parsing از منطق تا تست‌ها ورودی JSON
/// واقعی بدهند.
OrderFeedPage parseOrderFeed(Map<String, dynamic> json) =>
    OrderFeedPage.fromJson(json);
