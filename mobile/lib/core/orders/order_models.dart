import 'package:equatable/equatable.dart';

/// مدل‌های دامنهٔ سفارش — آینهٔ `OrderResponse` و `OrderSummaryResponse` بک‌اند.
///
/// همه `fromJson`ها خالص‌اند و فیلد گمشده را با پیش‌فرض امن می‌خوانند تا فید
/// سبک (`OrderFeedItem`) و پاسخ کامل (`OrderDetail`) هر دو بدون شبکه تست شوند.
/// هیچ رشتهٔ فارسی نمایشی اینجا نیست — برچسب‌ها از `lib/l10n` می‌آیند.
class OrderSelectedOption extends Equatable {
  const OrderSelectedOption({
    required this.groupName,
    required this.optionName,
    required this.priceDelta,
  });

  factory OrderSelectedOption.fromJson(Map<String, dynamic> json) =>
      OrderSelectedOption(
        groupName: json['groupName'] as String? ?? '',
        optionName: json['optionName'] as String? ?? '',
        priceDelta: (json['priceDelta'] as num?)?.toInt() ?? 0,
      );

  final String groupName;
  final String optionName;
  final int priceDelta;

  @override
  List<Object?> get props => <Object?>[groupName, optionName, priceDelta];
}

class OrderItem extends Equatable {
  const OrderItem({
    required this.menuItemId,
    required this.nameSnapshot,
    required this.unitPriceSnapshot,
    required this.qty,
    required this.lineTotal,
    this.selectedOptions = const <OrderSelectedOption>[],
  });

  factory OrderItem.fromJson(Map<String, dynamic> json) => OrderItem(
    menuItemId: json['menuItemId'] as String? ?? '',
    nameSnapshot: json['nameSnapshot'] as String? ?? '',
    unitPriceSnapshot: (json['unitPriceSnapshot'] as num?)?.toInt() ?? 0,
    qty: (json['qty'] as num?)?.toInt() ?? 0,
    lineTotal: (json['lineTotal'] as num?)?.toInt() ?? 0,
    selectedOptions: (json['selectedOptions'] as List?)
            ?.whereType<Map<String, dynamic>>()
            .map(OrderSelectedOption.fromJson)
            .toList(growable: false) ??
        const <OrderSelectedOption>[],
  );

  final String menuItemId;
  final String nameSnapshot;
  final int unitPriceSnapshot;
  final int qty;
  final int lineTotal;
  final List<OrderSelectedOption> selectedOptions;

  int get effectiveUnitPrice =>
      unitPriceSnapshot +
      selectedOptions.fold<int>(0, (sum, opt) => sum + opt.priceDelta);

  @override
  List<Object?> get props => <Object?>[
    menuItemId,
    nameSnapshot,
    unitPriceSnapshot,
    qty,
    lineTotal,
    selectedOptions,
  ];
}

class OrderStatusEntry extends Equatable {
  const OrderStatusEntry({
    required this.from,
    required this.to,
    required this.at,
    required this.by,
    required this.note,
  });

  factory OrderStatusEntry.fromJson(Map<String, dynamic> json) =>
      OrderStatusEntry(
        from: json['from'] as String? ?? '',
        to: json['to'] as String? ?? '',
        at: json['at']?.toString() ?? '',
        by: json['by']?.toString() ?? '',
        note: json['note'] as String? ?? '',
      );

  final String from;
  final String to;
  final String at;
  final String by;
  final String note;

  @override
  List<Object?> get props => <Object?>[from, to, at, by, note];
}

/// سفارش کامل — پاسخ `GET /order/:id` و آیتم‌های `GET /orders`.
class OrderDetail extends Equatable {
  const OrderDetail({
    required this.id,
    required this.orderNumber,
    required this.type,
    required this.customerName,
    required this.status,
    required this.items,
    required this.subtotal,
    required this.discount,
    required this.total,
    required this.statusHistory,
    required this.notes,
    required this.source,
    required this.cancelReason,
    required this.createdAt,
    required this.updatedAt,
    this.table,
    this.customerPhone,
    this.lang,
    this.userId,
    this.menuId,
    this.paymentMethod,
    this.employeeId,
    this.cashRegisterId,
  });

  factory OrderDetail.fromJson(Map<String, dynamic> json) => OrderDetail(
    id: (json['id'] ?? json['_id'])?.toString() ?? '',
    orderNumber: json['orderNumber'] as String? ?? '',
    type: json['type'] as String? ?? 'dine_in',
    table: json['table'] as String?,
    customerName: json['customerName'] as String? ?? '',
    customerPhone: json['customerPhone'] as String?,
    lang: json['lang'] as String?,
    userId: json['userId']?.toString(),
    menuId: json['menuId']?.toString(),
    items: (json['items'] as List?)
            ?.whereType<Map<String, dynamic>>()
            .map(OrderItem.fromJson)
            .toList(growable: false) ??
        const <OrderItem>[],
    subtotal: (json['subtotal'] as num?)?.toInt() ?? 0,
    discount: (json['discount'] as num?)?.toInt() ?? 0,
    total: (json['total'] as num?)?.toInt() ?? 0,
    status: json['status'] as String? ?? 'pending',
    statusHistory: (json['statusHistory'] as List?)
            ?.whereType<Map<String, dynamic>>()
            .map(OrderStatusEntry.fromJson)
            .toList(growable: false) ??
        const <OrderStatusEntry>[],
    notes: json['notes'] as String? ?? '',
    source: json['source'] as String? ?? '',
    cancelReason: json['cancelReason'] as String? ?? '',
    paymentMethod: json['paymentMethod'] as String?,
    employeeId: json['employeeId']?.toString(),
    cashRegisterId: json['cashRegisterId']?.toString(),
    createdAt: json['createdAt']?.toString() ?? '',
    updatedAt: json['updatedAt']?.toString() ?? '',
  );

  final String id;
  final String orderNumber;
  final String type;
  final String? table;
  final String customerName;
  final String? customerPhone;
  final String? lang;
  final String? userId;
  final String? menuId;
  final List<OrderItem> items;
  final int subtotal;
  final int discount;
  final int total;
  final String status;
  final List<OrderStatusEntry> statusHistory;
  final String notes;
  final String source;
  final String cancelReason;
  final String? paymentMethod;
  final String? employeeId;
  final String? cashRegisterId;
  final String createdAt;
  final String updatedAt;

  DateTime? get createdAtDate => DateTime.tryParse(createdAt);

  @override
  List<Object?> get props => <Object?>[
    id,
    orderNumber,
    type,
    table,
    customerName,
    customerPhone,
    lang,
    userId,
    menuId,
    items,
    subtotal,
    discount,
    total,
    status,
    statusHistory,
    notes,
    source,
    cancelReason,
    paymentMethod,
    employeeId,
    cashRegisterId,
    createdAt,
    updatedAt,
  ];
}

class RevenueSummary extends Equatable {
  const RevenueSummary({
    required this.total,
    required this.today,
    required this.active,
  });

  factory RevenueSummary.fromJson(Map<String, dynamic> json) => RevenueSummary(
    total: (json['total'] as num?)?.toInt() ?? 0,
    today: (json['today'] as num?)?.toInt() ?? 0,
    active: (json['active'] as num?)?.toInt() ?? 0,
  );

  final int total;
  final int today;
  final int active;

  @override
  List<Object?> get props => <Object?>[total, today, active];
}

class TopOrderItem extends Equatable {
  const TopOrderItem({
    required this.name,
    required this.qty,
    required this.revenue,
  });

  factory TopOrderItem.fromJson(Map<String, dynamic> json) => TopOrderItem(
    name: json['name'] as String? ?? '',
    qty: (json['qty'] as num?)?.toInt() ?? 0,
    revenue: (json['revenue'] as num?)?.toInt() ?? 0,
  );

  final String name;
  final int qty;
  final int revenue;

  @override
  List<Object?> get props => <Object?>[name, qty, revenue];
}

/// خلاصهٔ `GET /orders/summary` — همان که در `summary` فید هم سوار است.
class OrderSummary extends Equatable {
  const OrderSummary({
    required this.byStatus,
    required this.today,
    required this.active,
    required this.revenue,
    required this.topItems,
  });

  factory OrderSummary.fromJson(Map<String, dynamic> json) {
    final rawCounts = json['byStatus'];
    final counts = <String, int>{};
    if (rawCounts is Map) {
      for (final entry in rawCounts.entries) {
        counts[entry.key.toString()] =
            (entry.value as num?)?.toInt() ?? 0;
      }
    }
    return OrderSummary(
      byStatus: counts,
      today: (json['today'] as num?)?.toInt() ?? 0,
      active: (json['active'] as num?)?.toInt() ?? 0,
      revenue: json['revenue'] is Map<String, dynamic>
          ? RevenueSummary.fromJson(json['revenue'] as Map<String, dynamic>)
          : json['revenue'] is Map
              ? RevenueSummary.fromJson(
                  (json['revenue'] as Map).map(
                    (key, value) => MapEntry(key.toString(), value),
                  ),
                )
              : const RevenueSummary(total: 0, today: 0, active: 0),
      topItems: (json['topItems'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(TopOrderItem.fromJson)
              .toList(growable: false) ??
          const <TopOrderItem>[],
    );
  }

  /// خالی — قبل از اولین پاسخ، به‌جای `null` تا UI حدس نزند.
  static const OrderSummary empty = OrderSummary(
    byStatus: <String, int>{},
    today: 0,
    active: 0,
    revenue: RevenueSummary(total: 0, today: 0, active: 0),
    topItems: <TopOrderItem>[],
  );

  final Map<String, int> byStatus;
  final int today;
  final int active;
  final RevenueSummary revenue;
  final List<TopOrderItem> topItems;

  int countFor(String status) => byStatus[status] ?? 0;

  @override
  List<Object?> get props => <Object?>[
    byStatus,
    today,
    active,
    revenue,
    topItems,
  ];
}
