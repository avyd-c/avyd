import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:equatable/equatable.dart';

/// مدل‌های سیم سفارش دستی (#225) — آینهٔ `CreateManualOrderDto` و زیرمجموعهٔ
/// پاسخ ساخت سفارش بک‌اند.
///
/// بدنه‌ها را فقط `buildManualOrderBody` می‌سازد؛ این کلاس‌ها فقط شکل دقیق
/// فیلدها را نگه می‌دارند تا `forbidNonWhitelisted` بک‌اند چیزی برای رد کردن
/// نداشته باشد. هیچ رشتهٔ فارسی نمایشی اینجا نیست.

/// یک انتخاب تک‌گزینه‌ای روی خط سفارش (`OrderLineSelectionDto`).
///
/// نام‌ها باید دقیقاً با گروه/گزینهٔ ذخیره‌شده یکی باشند؛ سرور قیمت را از گروه
/// حساب می‌کند و کلاینت هرگز پول نمی‌فرستد.
class OrderLineSelection extends Equatable {
  const OrderLineSelection({required this.groupName, required this.optionName});

  factory OrderLineSelection.fromJson(Map<String, dynamic> json) =>
      OrderLineSelection(
        groupName: json['groupName'] as String? ?? '',
        optionName: json['optionName'] as String? ?? '',
      );

  final String groupName;
  final String optionName;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'groupName': groupName,
    'optionName': optionName,
  };

  @override
  List<Object?> get props => <Object?>[groupName, optionName];
}

/// یک خط سفارش روی سیم (`PublicOrderLineDto`).
class ManualOrderLine extends Equatable {
  const ManualOrderLine({
    required this.menuItemId,
    required this.qty,
    this.selections = const <OrderLineSelection>[],
  });

  final String menuItemId;
  final int qty;

  /// حداکثر ۱۰ انتخاب، حداکثر یکی از هر گروه؛ خالی اصلاً فرستاده نمی‌شود.
  final List<OrderLineSelection> selections;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'menuItemId': menuItemId,
    'qty': qty,
    if (selections.isNotEmpty)
      'selections': <Object?>[
        for (final selection in selections) selection.toJson(),
      ],
  };

  @override
  List<Object?> get props => <Object?>[menuItemId, qty, selections];
}

/// بدنهٔ `POST /order/create`.
///
/// فیلدهای اختیاری `null` یعنی «نفرست»؛ سازندهٔ این کلاس
/// (`buildManualOrderBody`) هرگز رشتهٔ خالی نمی‌گذارد، چون `whitelist` بک‌اند
/// یک `""` را هم به‌عنوان مقدار نامعتبر ۴۰۰ می‌کند.
class ManualOrderBody {
  const ManualOrderBody({
    required this.items,
    required this.type,
    required this.customerName,
    this.table,
    this.customerPhone,
    this.notes,
    this.discountCode,
    this.lang,
    this.source,
    this.menuId,
    this.slug,
    this.cashRegisterId,
    this.paymentMethod,
    this.customerId,
    this.idempotencyKey,
  });

  final List<ManualOrderLine> items;

  /// `dine_in | takeaway | delivery`.
  final String type;

  final String customerName;
  final String? table;
  final String? customerPhone;
  final String? notes;
  final String? discountCode;
  final String? lang;

  /// `qr | owner` (منبع `pos` فقط سرور-side برای صندوق است).
  final String? source;
  final String? menuId;
  final String? slug;
  final String? cashRegisterId;

  /// `cash | card | credit`؛ برای کارمند اجباری است.
  final String? paymentMethod;
  final String? customerId;
  final String? idempotencyKey;

  /// دقیقاً همان کلیدهای مستند DTO؛ هیچ کلید دیگری.
  Map<String, dynamic> toJson() => <String, dynamic>{
    'items': <Object?>[for (final line in items) line.toJson()],
    'type': type,
    if (table != null) 'table': table,
    'customerName': customerName,
    if (customerPhone != null) 'customerPhone': customerPhone,
    if (notes != null) 'notes': notes,
    if (discountCode != null) 'discountCode': discountCode,
    if (lang != null) 'lang': lang,
    if (source != null) 'source': source,
    if (menuId != null) 'menuId': menuId,
    if (slug != null) 'slug': slug,
    if (cashRegisterId != null) 'cashRegisterId': cashRegisterId,
    if (paymentMethod != null) 'paymentMethod': paymentMethod,
    if (customerId != null) 'customerId': customerId,
    if (idempotencyKey != null) 'idempotencyKey': idempotencyKey,
  };
}

/// زیرمجموعهٔ پاسخ ساخت سفارش (`OrderCreateResponse`) که صفحهٔ موبایل لازم
/// دارد: شماره و وضعیت و مبلغ برای اعلام موفقیت و رفتن به جزئیات.
class OrderCreated extends Equatable {
  const OrderCreated({
    required this.id,
    required this.orderNumber,
    required this.status,
    required this.total,
    required this.createdAt,
  });

  /// پوشش `{success, data}` هم پذیرفته می‌شود (`unwrapApiData`).
  factory OrderCreated.fromJson(Map<String, dynamic> json) {
    final body = unwrapApiData(json);
    return OrderCreated(
      id: (body['id'] ?? body['_id'])?.toString() ?? '',
      orderNumber: body['orderNumber'] as String? ?? '',
      status: body['status'] as String? ?? 'pending',
      total: (body['total'] as num?)?.toInt() ?? 0,
      createdAt: body['createdAt']?.toString() ?? '',
    );
  }

  final String id;
  final String orderNumber;
  final String status;
  final int total;

  /// ISO از سرور؛ ممکن است خالی باشد و UI تاریخ نشان ندهد.
  final String createdAt;

  DateTime? get createdAtDate => DateTime.tryParse(createdAt);

  @override
  List<Object?> get props => <Object?>[
    id,
    orderNumber,
    status,
    total,
    createdAt,
  ];
}
