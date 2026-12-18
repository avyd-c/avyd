import 'package:avyd_mobile/core/realtime/orders_feed.dart';
import 'package:avyd_mobile/core/validation/validators.dart';

/// منطق خالص تابلوی سفارش‌ها — دروازهٔ چرخهٔ عمر و ادغام فید.
///
/// آینهٔ `frontend/src/features/order/live-feed.ts` (`canPoll`) و
/// `frontend/src/store/order/orderSlice.ts` (ادغام فید در فهرست). خالص است تا
/// بدون شبکه و بدون ویجت تست شود؛ `FeedPoller.shouldPoll` و کنترلر فقط همین
/// توابع را صدا می‌زنند.
abstract final class OrderBoard {
  /// اندازهٔ صفحهٔ فهرست — همان `PAGE_SIZE` وب (۱۰) نیست؛ وب جدول دارد و اپ
  /// کارت. ۲۰ همان `pageSize` پیش‌فرض بک‌اند است.
  static const int listPageSize = 20;
}

/// دروازهٔ چرخهٔ عمر پولر — آینهٔ `canPoll(visible, online)` وب.
///
/// * `foreground`: اپ در پیش‌زمینه است (`AppLifecycleState.resumed`).
/// * `online`: آخرین وضعیت اتصال (از خطای `offline` یا شنوندهٔ اتصال).
///
/// عمداً فقط `foreground` دروازه است: آفلاین یعنی پولر با backoff ادامه بدهد
/// (`FeedPoller`) تا خودکار وصل شود؛ بنر آفلاین هم همین را می‌گوید و تازه‌کردن
/// دستی فقط یک راه فوری‌تر است.
bool orderCanPoll({required bool foreground, bool online = true}) =>
    foreground;

/// ادغام ردیف‌های فید در فهرست فعلی.
///
/// * ردیف تازه (id ناآشنا) **جلو** می‌نشیند، به ترتیب فید.
/// * ردیف دیده‌شده **سر جایش** با نه فیلد تازه جایگزین می‌شود.
/// * ترتیب بقیه دست نمی‌خورد.
///
/// این همان کاری است که reducer وب می‌کند: فید نه فیلد `items` دارد نه
/// `statusHistory`، پس فقط همان نه فیلد را وصله می‌زند و سطر کامل بعدی با
/// `GET /orders` جایگزین می‌شود.
List<OrderFeedItem> mergeFeedRows({
  required List<OrderFeedItem> current,
  required List<OrderFeedItem> updated,
}) {
  if (updated.isEmpty) {
    return current;
  }
  final byId = <String, OrderFeedItem>{for (final row in current) row.id: row};
  final fresh = <OrderFeedItem>[];
  for (final row in updated) {
    final existing = byId[row.id];
    if (existing != null) {
      byId[row.id] = _mergeRow(existing, row);
    } else {
      // تکرار داخل همان پاسخ فید نباید دو سطر بسازد.
      if (!fresh.any((item) => item.id == row.id)) {
        fresh.add(row);
      }
      byId[row.id] = row;
    }
  }
  if (fresh.isEmpty) {
    return <OrderFeedItem>[
      for (final row in current) byId[row.id] ?? row,
    ];
  }
  final freshIds = <String>{for (final row in fresh) row.id};
  return <OrderFeedItem>[
    ...fresh,
    for (final row in current)
      if (!freshIds.contains(row.id)) byId[row.id] ?? row,
  ];
}

/// ردیف دیده‌شده با نه فیلد فید وصله می‌شود، ولی تلفنی که فید عمداً نمی‌فرستد
/// از ردیف قبلی می‌ماند (#384) — وگرنه جستجوی تلفن در پول بعدی ردیف را
/// می‌اندازد.
OrderFeedItem _mergeRow(OrderFeedItem current, OrderFeedItem updated) =>
    OrderFeedItem(
      id: updated.id,
      orderNumber: updated.orderNumber,
      type: updated.type,
      table: updated.table,
      customerName: updated.customerName,
      customerPhone: updated.customerPhone ?? current.customerPhone,
      status: updated.status,
      total: updated.total,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    );

/// فیلتر نمایشی تابلوی موبایل — آینهٔ فیلترهای سروری وب.
///
/// فهرست اصلی با `GET /orders?status=&type=&search=` از سرور می‌آید؛ این فقط
/// برای اعمال همان فیلتر روی ردیف‌های تازهٔ فید است تا سطر تازهٔ «پنهان» با
/// فیلتر فعلی قاطی نشود. جستجو روی شماره، نام، تلفن (ارقام نرمال‌شده) و میز است.
List<OrderFeedItem> filterBoard({
  required List<OrderFeedItem> orders,
  String status = '',
  String type = '',
  String search = '',
}) {
  final query = search.trim().toLowerCase();
  final phoneQuery = _phoneQuery(search);
  return <OrderFeedItem>[
    for (final row in orders)
      if ((status.isEmpty || row.status == status) &&
          (type.isEmpty || row.type == type) &&
          (query.isEmpty ||
              row.orderNumber.toLowerCase().contains(query) ||
              row.customerName.toLowerCase().contains(query) ||
              (row.table ?? '').toLowerCase().contains(query) ||
              (phoneQuery != null &&
                  Validators.normalizePhone(
                    row.customerPhone ?? '',
                  ).contains(phoneQuery))))
        row,
  ];
}

/// متن فقط شماره‌مانند است: رقم (لاتین/فارسی/عربی)، فاصله، `+ - ( )`.
final RegExp _phoneLike = RegExp(r'^[0-9۰-۹٠-٩\s+\-()]+$');

/// ارقام جستجو اگر متن شماره‌مانند باشد؛ وگرنه `null`.
///
/// «A-1» یا نام مشتری نباید فقط به‌خاطر رقم‌هایش با تلفن مطابقت کند، ولی عدد
/// محض مثل سرور زیررشته است. ارقام فارسی/عربی و فاصله/خط تیره با همان
/// `Validators.normalizePhone` یکی می‌شوند.
String? _phoneQuery(String search) {
  final trimmed = search.trim();
  if (trimmed.isEmpty || !_phoneLike.hasMatch(trimmed)) {
    return null;
  }
  final digits = Validators.normalizePhone(trimmed);
  return digits.isEmpty ? null : digits;
}
