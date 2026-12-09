import 'package:equatable/equatable.dart';

/// آینهٔ `frontend/src/features/order/constants.ts` (`OWNER_NEXT`) و
/// `backend/src/order/order-status.ts` (`allowedNext` با actor=`owner`).
///
/// خالص و بدون I/O تا مستقیم تست شود. رشتهٔ فارسی اینجا نیست — برچسب نمایشی
/// از `lib/l10n/*.arb` می‌آید و این فایل فقط کدهای ماشین را می‌دهد.
abstract final class OwnerOrderTransitions {
  /// گذارهای مجاز مالک از هر وضعیت — سرور دوباره اعتبارسنجی می‌کند، این فقط
  /// برای تصمیم دکمه‌هاست.
  static const Map<String, List<String>> next = <String, List<String>>{
    'pending': <String>['confirmed', 'cancelled'],
    'confirmed': <String>['preparing', 'cancelled'],
    'preparing': <String>['ready', 'cancelled'],
    'ready': <String>['served', 'cancelled'],
    'served': <String>['completed', 'cancelled'],
    'completed': <String>[],
    'cancelled': <String>[],
  };

  /// ترتیب نمایش وضعیت‌ها — همان `ORDER_STATUSES` بک‌اند.
  static const List<String> order = <String>[
    'pending',
    'confirmed',
    'preparing',
    'ready',
    'served',
    'completed',
    'cancelled',
  ];
}

/// دکمه‌های «قدم بعدی مجاز» برای یک وضعیت.
///
/// وضعیت ناشناخته → لیست خالی (دکمه‌ای نشان نده، به‌جای حدس).
List<String> ownerAllowedNext(String status) =>
    OwnerOrderTransitions.next[status] ?? const <String>[];

 /// آیا سفارش دیگر نمی‌تواند حرکت کند — پولر جزئیات می‌تواند بایستد.
bool isTerminalOrderStatus(String? status) =>
    status == 'completed' || status == 'cancelled';

/// کد وضعیت را به `OrderStatus` تم (برای نشان هفت‌رنگ) تبدیل می‌کند.
///
/// ناشناخته → `pending` نیست؛ `null` برمی‌گرداند تا UI به‌جای رنگ اشتباه،
/// نشان خنثی بگذارد.
String? normalizeOrderStatus(String? status) =>
    OwnerOrderTransitions.order.contains(status) ? status : null;

/// برچسب نمایشی نوع سفارش — توکن برای `l10n`، نه متن فارسی.
String orderTypeToken(String type) => switch (type) {
  'dine_in' => 'dineIn',
  'takeaway' => 'takeaway',
  'delivery' => 'delivery',
  _ => 'unknown',
};

/// کلید مرتب‌سازی کارت خلاصه — امروز اول، بعد همان ترتیب ماشین.
int orderStatusSortKey(String status) {
  final index = OwnerOrderTransitions.order.indexOf(status);
  return index < 0 ? OwnerOrderTransitions.order.length : index;
}

/// آیا این گذار از نظر مالک مجاز است — همان چیزی که دکمه‌ها نشان می‌دهند.
bool isOwnerTransitionAllowed(String from, String to) =>
    ownerAllowedNext(from).contains(to);

/// وضعیت‌های فعال — همان تعریف `countByStatus` بک‌اند.
const List<String> activeOrderStatuses = <String>[
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
];

/// آیا سفارش هنوز فعال است (در شمار «فعال» می‌آید).
bool isActiveOrderStatus(String status) => activeOrderStatuses.contains(status);

/// ردیف خلاصهٔ شمارش — برای کارت‌های امروز/وضعیت.
class OrderStatusCount extends Equatable {
  const OrderStatusCount({required this.status, required this.count});

  final String status;
  final int count;

  @override
  List<Object?> get props => <Object?>[status, count];
}
