import 'package:avyd_mobile/core/orders/order_models.dart';
import 'package:equatable/equatable.dart';

/// مدل‌های دفتر بدهی مشتری (#226) — آینهٔ پاسخ‌های `OrderController` بک‌اند.
///
/// سه شکل روی سیم:
/// * `GET /order/debt` → `{ items: [...], total, totals }`
/// * `GET /order/debt/:orderId` → `{ debt, order, history }`
/// * `POST /order/debt/settle` → یک ردیف دفتر (`CustomerDebtView`)
///
/// همهٔ `fromJson`ها خالص‌اند و فیلد گمشده را با پیش‌فرض امن می‌خوانند تا
/// بدون شبکه تست شوند. هیچ رشتهٔ فارسی نمایشی اینجا نیست.

/// یک ردیف دفتر بدهی پس از تسویه (`CustomerDebtView` بک‌اند).
///
/// `balance = total - paid`؛ صفر یعنی کاملاً تسویه‌شده. اگر سرور `balance` را
/// نفرستد، همان تفریق انجام می‌شود تا UI هرگز ماندهٔ کهنه نشان ندهد.
class DebtLedger extends Equatable {
  const DebtLedger({
    required this.orderId,
    required this.customerPhone,
    required this.total,
    required this.paid,
    required this.balance,
  });

  factory DebtLedger.fromJson(Map<String, dynamic> json) {
    final total = (json['total'] as num?)?.toInt() ?? 0;
    final paid = (json['paid'] as num?)?.toInt() ?? 0;
    return DebtLedger(
      orderId: (json['orderId'] ?? json['_id'])?.toString() ?? '',
      customerPhone: json['customerPhone'] as String? ?? '',
      total: total,
      paid: paid,
      balance: (json['balance'] as num?)?.toInt() ?? total - paid,
    );
  }

  final String orderId;
  final String customerPhone;
  final int total;
  final int paid;
  final int balance;

  bool get settled => balance <= 0;

  @override
  List<Object?> get props => <Object?>[
    orderId,
    customerPhone,
    total,
    paid,
    balance,
  ];
}

/// یک ردیف فهرست بدهی‌ها (`GET /order/debt`).
///
/// علاوه بر دفتر، خلاصهٔ سفارش هم سوار است: نام و شمارهٔ مشتری و وضعیت سفارش.
class DebtRow extends Equatable {
  const DebtRow({
    required this.orderId,
    required this.customerName,
    required this.customerPhone,
    required this.orderNumber,
    required this.status,
    required this.total,
    required this.paid,
    required this.balance,
  });

  factory DebtRow.fromJson(Map<String, dynamic> json) {
    final total = (json['total'] as num?)?.toInt() ?? 0;
    final paid = (json['paid'] as num?)?.toInt() ?? 0;
    return DebtRow(
      orderId: (json['orderId'] ?? json['_id'])?.toString() ?? '',
      customerName: json['customerName'] as String? ?? '',
      customerPhone: json['customerPhone'] as String? ?? '',
      orderNumber: json['orderNumber'] as String? ?? '',
      status: json['status'] as String? ?? '',
      total: total,
      paid: paid,
      balance: (json['balance'] as num?)?.toInt() ?? total - paid,
    );
  }

  final String orderId;
  final String customerName;
  final String customerPhone;
  final String orderNumber;
  final String status;
  final int total;
  final int paid;
  final int balance;

  bool get settled => balance <= 0;

  /// همان ردیف با دفتر تازهٔ سرور (پاسخ تسویه) — بدهی‌های دیگر دست‌نخورده.
  DebtRow withLedger(DebtLedger ledger) => orderId == ledger.orderId
      ? DebtRow(
          orderId: orderId,
          customerName: customerName,
          customerPhone: ledger.customerPhone.isEmpty
              ? customerPhone
              : ledger.customerPhone,
          orderNumber: orderNumber,
          status: status,
          total: ledger.total,
          paid: ledger.paid,
          balance: ledger.balance,
        )
      : this;

  @override
  List<Object?> get props => <Object?>[
    orderId,
    customerName,
    customerPhone,
    orderNumber,
    status,
    total,
    paid,
    balance,
  ];
}

/// جمع کل دفتر بدهی (`totals` در پاسخ فهرست).
///
/// روی **همهٔ** بدهی‌های مالک حساب می‌شود، نه فقط صفحه یا نتیجهٔ جستجو؛ برای
/// همین در UI کنار فهرست فیلترشده می‌نشیند و عدد صفحه نیست.
class DebtTotals extends Equatable {
  const DebtTotals({
    required this.count,
    required this.total,
    required this.paid,
    required this.balance,
  });

  factory DebtTotals.fromJson(Map<String, dynamic> json) => DebtTotals(
    count: (json['count'] as num?)?.toInt() ?? 0,
    total: (json['total'] as num?)?.toInt() ?? 0,
    paid: (json['paid'] as num?)?.toInt() ?? 0,
    balance: (json['balance'] as num?)?.toInt() ?? 0,
  );

  /// خالی — قبل از اولین پاسخ، به‌جای `null` تا UI حدس نزند.
  static const DebtTotals empty = DebtTotals(
    count: 0,
    total: 0,
    paid: 0,
    balance: 0,
  );

  final int count;
  final int total;
  final int paid;
  final int balance;

  @override
  List<Object?> get props => <Object?>[count, total, paid, balance];
}

/// یک صفحهٔ فهرست بدهی‌ها.
class DebtPage extends Equatable {
  const DebtPage({
    required this.items,
    required this.total,
    required this.totals,
  });

  factory DebtPage.fromJson(Map<String, dynamic> json) {
    final rawTotals = json['totals'];
    return DebtPage(
      items:
          (json['items'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(DebtRow.fromJson)
              .toList(growable: false) ??
          const <DebtRow>[],
      total: (json['total'] as num?)?.toInt() ?? 0,
      totals: rawTotals is Map<String, dynamic>
          ? DebtTotals.fromJson(rawTotals)
          : rawTotals is Map
          ? DebtTotals.fromJson(
              rawTotals.map((key, value) => MapEntry(key.toString(), value)),
            )
          : DebtTotals.empty,
    );
  }

  final List<DebtRow> items;

  /// تعداد کل ردیف‌های منطبق با جستجو (برای صفحه‌بندی).
  final int total;

  final DebtTotals totals;

  @override
  List<Object?> get props => <Object?>[items, total, totals];
}

/// خلاصهٔ سفارشی که بدهی به آن وصل است (`order` در پاسخ جزئیات).
class DebtOrderInfo extends Equatable {
  const DebtOrderInfo({
    required this.orderNumber,
    required this.customerName,
    required this.customerPhone,
    required this.total,
    required this.status,
  });

  factory DebtOrderInfo.fromJson(Map<String, dynamic> json) => DebtOrderInfo(
    orderNumber: json['orderNumber'] as String? ?? '',
    customerName: json['customerName'] as String? ?? '',
    customerPhone: json['customerPhone'] as String? ?? '',
    total: (json['total'] as num?)?.toInt() ?? 0,
    status: json['status'] as String? ?? '',
  );

  final String orderNumber;
  final String customerName;
  final String customerPhone;
  final int total;
  final String status;

  @override
  List<Object?> get props => <Object?>[
    orderNumber,
    customerName,
    customerPhone,
    total,
    status,
  ];
}

/// جزئیات یک بدهی (`GET /order/debt/:orderId`).
class DebtDetail extends Equatable {
  const DebtDetail({
    required this.debt,
    required this.order,
    required this.history,
  });

  factory DebtDetail.fromJson(Map<String, dynamic> json) {
    final rawDebt = json['debt'];
    final rawOrder = json['order'];
    return DebtDetail(
      debt: rawDebt is Map<String, dynamic>
          ? DebtLedger.fromJson(rawDebt)
          : rawDebt is Map
          ? DebtLedger.fromJson(
              rawDebt.map((key, value) => MapEntry(key.toString(), value)),
            )
          : const DebtLedger(
              orderId: '',
              customerPhone: '',
              total: 0,
              paid: 0,
              balance: 0,
            ),
      order: rawOrder is Map<String, dynamic>
          ? DebtOrderInfo.fromJson(rawOrder)
          : rawOrder is Map
          ? DebtOrderInfo.fromJson(
              rawOrder.map((key, value) => MapEntry(key.toString(), value)),
            )
          : const DebtOrderInfo(
              orderNumber: '',
              customerName: '',
              customerPhone: '',
              total: 0,
              status: '',
            ),
      history:
          (json['history'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(OrderStatusEntry.fromJson)
              .toList(growable: false) ??
          const <OrderStatusEntry>[],
    );
  }

  final DebtLedger debt;
  final DebtOrderInfo order;
  final List<OrderStatusEntry> history;

  /// همان جزئیات با دفتر تازهٔ سرور؛ سفارش و تاریخچه دست‌نخورده می‌مانند.
  DebtDetail withLedger(DebtLedger ledger) =>
      DebtDetail(debt: ledger, order: order, history: history);

  @override
  List<Object?> get props => <Object?>[debt, order, history];
}
