import 'dart:async';

import 'package:equatable/equatable.dart';

import 'package:avyd_mobile/core/realtime/orders_feed.dart';

/// يک يادداشتِ پخته: به ازای هر سفارش **جذید** در فید، یک‌بار ساخته
/// می‌شود. فقط فیلدهای **تمیز** (بدون متن UI) را نگه می‌دارد تا پیاده‌سازی
/// محض باقی بماند و محصول بتواند متن را هر طور می‌خواهد بسازد — وب LOCALE را
/// عوض می‌کند، اپ هم باید بتواند.
///
/// UI copy اینجا **نباید** باشد: text lookup در `lib/l10n` است حتى اگر pattern
/// template به صورت "new order / number / customer" ثابته.
class NewOrderNotice extends Equatable {
  const NewOrderNotice({
    required this.orderId,
    required this.orderNumber,
    this.customerName,
  });

  /// از روی ردیف فید. هر سفارشی فقط هنگامی تبدیل می‌شود که اولین‌بار دیده
  /// شده باشد (`NewOrderDetector`) — بار دوم نیست، حتی اگر status عوض شده.
  factory NewOrderNotice.from(OrderFeedItem item) => NewOrderNotice(
    orderId: item.id,
    orderNumber: item.orderNumber,
    customerName: item.customerName,
  );

  final String orderId;
  final String orderNumber;
  final String? customerName;

  @override
  List<Object?> get props => <Object?>[orderId, orderNumber, customerName];
}

/// ساخت یادداشت‌ها از تازه‌ها — pure و تست‌شده.
List<NewOrderNotice> noticesFrom(List<OrderFeedItem> fresh) =>
    fresh.map(NewOrderNotice.from).toList(growable: false);

/// یک رویداد UI: متن حتمی (نه توکن) + زمان + شناسهٔ مسیر.
///
/// `title` و `body` اینجا آمادهٔ نمایش هستند؛ تولیدشان از `lib/l10n` در فاز
/// سفارش‌ها اتفاق می‌افتد و به همین رویداد تزریق می‌شود. این کلاس فقط یک
/// envelope حمل است — همان چیزی که وب در `notifySuccess('سفارش جدید …')`
/// صدا می‌کند به صورت raw `fetch`.
class NotificationEvent extends Equatable {
  const NotificationEvent({
    required this.kind,
    required this.title,
    required this.body,
    required this.at,
    this.orderId,
  });

  final NotificationKind kind;
  final String title;
  final String body;
  final DateTime at;

  /// برای ناوبری به صفحهٔ سفارش. `null` یعنی اعلان مسیری ندارد.
  final String? orderId;

  @override
  List<Object?> get props => <Object?>[kind, title, body, at, orderId];
}

enum NotificationKind {
  orderCreated,

  /// تغییر وضعیت سفارشی که کاربر همین حالا در صفحه‌اش باز است.
  orderStatusChanged,
}

/// گذرگاه اعلان درون‌برنامه‌ای.
///
/// یک `Stream` broadcast است تا هر بخشی از UI که لازم دارد گوش بدهد، بدون
/// اینکه `NotificationCenter` بداند چه کسی مشترک است.
class NotificationCenter {
  NotificationCenter();

  final StreamController<NotificationEvent> _controller =
      StreamController<NotificationEvent>.broadcast();

  Stream<NotificationEvent> get events => _controller.stream;

  void publish(NotificationEvent event) {
    if (_controller.isClosed) {
      return;
    }
    _controller.add(event);
  }

  Future<void> dispose() => _controller.close();
}
