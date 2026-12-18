import 'package:equatable/equatable.dart';


// ─────────────────────────────────────────────────────────────────────────────
// منطق خالص کانال بلادرنگ.
//
// این فایل **هیچ I/O ندارد** — همان چیزی که `live-feed.ts` در وب هست و همان
// چیزی که تست می‌شود. منطق از سرور آمده، از خودمان نیست:
//
//   GET /orders/feed?since=<serverTime قبلی>&limit=50
//   → { serverTime, hasChanges, updated[], hasMore, nextCursor*, summary }
//
// وقتی تغییرها از limit بیشتر شوند، قدم (walk) خوانده می‌شود: صفحهٔ بعد همان
// since و جفت کِرسر صفحهٔ قبل را می‌فرستد. `since` تا پایان قدم عوض نمی‌شود و
// نشانه فقط به serverTimeِ **اولین** صفحه می‌رسد (docs/05-api/contract.md).
//
// چرا پولینگ و نه WebSocket/SSE؟ چون بک‌اند هیچ‌کدام را ندارد
// (`known-gaps.md` §۷: «setInterval — آگاهانه ساده نگه داشته شده») و ساختن
// آن یک تصمیم جداگانه با اثر روی زیرساخت است، نه جزئیات اپ.
// ─────────────────────────────────────────────────────────────────────────────

/// یک ردیف فشردهٔ سفارش — همان ۹ فیلدی که سرور می‌فرستد.
///
/// عمداً آیتم‌های سفارش و تاریخچه اینجا **نیست**: `OrderFeedItemResponse` در
/// بک‌اند هم آن‌ها را نمی‌فرستد تا فید سبک بماند
/// (`backend/src/order/services/order.service.ts`).
///
/// تلفن مشتری هم در فید نمی‌آید (اعتبار پیگیری سفارش است)، ولی اگر ردیف از
/// پاسخ کامل فهرست/جزئیات ساخته شود نگه داشته می‌شود تا جستجوی تلفن بعد از
/// پول بعدی از دست نرود (#384).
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
    this.customerPhone,
  });

  factory OrderFeedItem.fromJson(Map<String, dynamic> json) => OrderFeedItem(
    id: json['id'] as String? ?? '',
    orderNumber: json['orderNumber'] as String? ?? '',
    // dine_in | takeaway | delivery
    type: json['type'] as String? ?? 'dine_in',
    // برای سفارش سرو در محل.
    table: json['table'] as String?,
    customerName: json['customerName'] as String? ?? '',
    // فید آن را ندارد؛ فهرست/جزئیات دارد. خالی یعنی «نمی‌دانیم».
    customerPhone: _wireText(json['customerPhone'] as String?),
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

  /// تلفن مشتری اگر از پاسخ کامل (فهرست/جزئیات) شناخته شده باشد؛ `null` یعنی
  /// فید چیزی نگفته و نمی‌دانیم.
  final String? customerPhone;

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
    customerPhone,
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
    this.nextCursorUpdatedAt,
    this.nextCursorId,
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
    // سرور قدیمی این‌ها را ندارد؛ null یعنی نمی‌توان قدم را ادامه داد.
    nextCursorUpdatedAt: json['nextCursorUpdatedAt'] as String?,
    nextCursorId: json['nextCursorId'] as String?,
  );

  /// مهر زمانی سرور — همان چیزی که دفعهٔ بعد به‌عنوان `since` می‌فرستیم.
  final String serverTime;

  final bool hasChanges;
  final List<OrderFeedItem> updated;

  /// صفحهٔ بعدی هم هست ⇒ نباید نشانه را جلو ببریم.
  final bool hasMore;

  /// `updatedAt` آخرین ردیف این صفحه — ادامهٔ قدم. سرور قدیمی `null` می‌دهد.
  final String? nextCursorUpdatedAt;

  /// `id` آخرین ردیف این صفحه. همیشه با [nextCursorUpdatedAt] جفت است.
  final String? nextCursorId;

  @override
  List<Object?> get props => <Object?>[
    serverTime,
    hasChanges,
    updated,
    hasMore,
    nextCursorUpdatedAt,
    nextCursorId,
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

/// متن سیم را تمیز می‌کند: خالی و غایب روی سیم یکی‌اند.
String? _wireText(String? value) {
  final trimmed = value?.trim();
  return trimmed == null || trimmed.isEmpty ? null : trimmed;
}

/// یک «قدم» (walk) فید که بین پول‌ها نگه داشته می‌شود.
///
/// تغییرهای بیشتر از `limit` صفحه‌به‌صفحه خوانده می‌شوند: `since` کف کل قدم
/// است و تا پایانش عوض نمی‌شود، جفت `cursor*` ادامهٔ آن است، و `walkSince`
/// `serverTime`ِ **اولین** صفحه — تنها آبی که امن است نشانه را به آن برسانیم،
/// چون `serverTime` صفحه‌های بعد بعدتر مهر خورده و به‌روزرسانی هم‌زمانی را که
/// وسط قدم از کنارش گذشته‌ایم جا می‌اندازد.
class FeedWalk extends Equatable {
  const FeedWalk({
    this.since,
    this.walkSince,
    this.cursorUpdatedAt,
    this.cursorId,
  });

  /// کف بازه؛ در تمام یک قدم ثابت.
  final String? since;

  /// `serverTime` صفحهٔ اول؛ با پایان قدم به [since] می‌رسد.
  final String? walkSince;

  /// ادامهٔ کلیدمحور؛ همیشه جفت یا هیچ‌کدام.
  final String? cursorUpdatedAt;
  final String? cursorId;

  /// جفت کِرسر کامل است؟ نیمهٔ جفت هرگز فرستاده نمی‌شود (سرور ۴۰۰ می‌دهد).
  bool get hasCursor =>
      _wireText(cursorUpdatedAt) != null && _wireText(cursorId) != null;

  @override
  List<Object?> get props => <Object?>[
    since,
    walkSince,
    cursorUpdatedAt,
    cursorId,
  ];
}

/// پارامترهای یک درخواست فید — همان چیزی که قدم بعدی می‌فرستد.
typedef FeedWalkQuery = ({
  String? since,
  String? cursorUpdatedAt,
  String? cursorId,
});

/// درخواست بعدی: `since` به‌علاوهٔ جفت کِرسر، فقط اگر هر دو باشند.
FeedWalkQuery feedWalkQuery(FeedWalk walk) {
  if (!walk.hasCursor) {
    return (since: _wireText(walk.since), cursorUpdatedAt: null, cursorId: null);
  }
  return (
    since: _wireText(walk.since),
    cursorUpdatedAt: _wireText(walk.cursorUpdatedAt),
    cursorId: _wireText(walk.cursorId),
  );
}

/// قدم پس از یک پاسخ فید.
///
/// - درخواست بدون کِرسر، قدم را باز می‌کند و `serverTime`ش را `walkSince`
///   می‌کند؛
/// - `hasMore` با جفت `nextCursor*` قدم را ادامه می‌دهد و `since` را نگه
///   می‌دارد؛
/// - `hasMore` بدون جفت یعنی سرور قدیمی: کِرسر پاک می‌شود، `since` می‌ماند و
///   حلقهٔ این دور قطع می‌شود؛
/// - `!hasMore` قدم را تمام می‌کند: `since` به `walkSince` می‌رسد و کِرسر پاک
///   می‌شود.
///
/// پاسخ خالی یا شکست‌خورده قدم را تکان نمی‌دهد.
FeedWalk advanceWalk(FeedWalk walk, OrderFeedPage? page) {
  if (page == null) {
    return walk;
  }

  final requestedCursor = walk.hasCursor;
  final serverTime = _wireText(page.serverTime);
  // فقط درخواست بدون کِرسر قدم را باز می‌کند؛ serverTime صفحهٔ بعد امن نیست.
  final walkSince = requestedCursor
      ? walk.walkSince
      : (serverTime ?? walk.walkSince);

  if (page.hasMore) {
    final cursorUpdatedAt = _wireText(page.nextCursorUpdatedAt);
    final cursorId = _wireText(page.nextCursorId);
    if (cursorUpdatedAt != null && cursorId != null) {
      return FeedWalk(
        since: walk.since,
        walkSince: walkSince,
        cursorUpdatedAt: cursorUpdatedAt,
        cursorId: cursorId,
      );
    }
    // سرور قدیمی: ردیف بیشتر دارد ولی نمی‌تواند ادامه بدهد.
    return FeedWalk(since: walk.since);
  }

  return FeedWalk(since: walkSince ?? walk.since);
}

/// نشانهٔ زمانی (watermark) بعدی.
///
/// فقط وقتی `hasMore == false` جلو می‌رود. اگر صفحهٔ بعدی هم هست و ما نشانه را
/// جلو ببریم، آن سفارش‌ها برای همیشه از فید گم می‌شوند — همان باگی که وب با همین
/// شرط جلویش را گرفته است.
String? nextWatermark({required String? current, required OrderFeedPage page}) =>
    advanceWalk(FeedWalk(since: current), page).since;

/// یکسان‌سازی ردیف‌های چند صفحهٔ یک قدم با `id`.
///
/// مرز `since` شامل است، پس ردیف مرزی بین دو قدم تکرار می‌شود؛ آخرین نسخه
/// سر جای اولش می‌نشیند تا نه دو سطر بسازد نه ترتیب صفحه‌ها را به‌هم بزند.
List<OrderFeedItem> dedupeFeedRows(Iterable<OrderFeedItem> rows) {
  final result = <OrderFeedItem>[];
  final indexById = <String, int>{};
  for (final row in rows) {
    if (row.id.isEmpty) {
      // بی‌id را نمی‌توان یکسان‌سازی کرد؛ دست‌نخورده رد می‌شود.
      result.add(row);
      continue;
    }
    final index = indexById[row.id];
    if (index == null) {
      indexById[row.id] = result.length;
      result.add(row);
    } else {
      result[index] = row;
    }
  }
  return result;
}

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
