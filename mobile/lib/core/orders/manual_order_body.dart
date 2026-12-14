import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:avyd_mobile/core/validation/validators.dart';
import 'package:equatable/equatable.dart';

/// قواعد `CreateManualOrderDto` (وارث `CreatePublicOrderDto`) و
/// `ItemOptionGroupDto` بک‌اند، دقیقاً همان‌جا که سرور اعتبارسنجی می‌کند:
/// `backend/src/order/dto/create-manual-order.dto.ts`,
/// `create-public-order.dto.ts` و `backend/src/menu/dto/item-option-group.dto.ts`.
///
/// این‌ها فقط راحتی کاربرند، نه امنیت: سرور همیشه دوباره اعتبارسنجی می‌کند.
/// اگر DTO بک‌اند عوض شد، این فایل باید همان لحظه عوض شود.
abstract final class ManualOrderRules {
  /// `ORDER_TYPES` در `backend/src/order/order-status.ts`.
  static const List<String> types = <String>['dine_in', 'takeaway', 'delivery'];

  /// `ORDER_PAYMENT_METHODS` همان فایل.
  static const List<String> paymentMethods = <String>['cash', 'card', 'credit'];

  /// `@IsIn(['qr', 'owner'])` روی `source`؛ `pos` فقط سرور-side است.
  static const List<String> sources = <String>['qr', 'owner'];

  /// `ArrayMaxSize(100)` روی `items`.
  static const int maxItems = 100;

  /// `@Max(1000)` روی `qty` (`@Min(1)`).
  static const int maxQty = 1000;

  /// `ArrayMaxSize(10)` روی `selections`.
  static const int maxSelectionsPerLine = 10;

  /// `MaxLength(80)` روی نام گروه/گزینه و `customerName`.
  static const int maxNameLength = 80;

  /// `MaxLength(40)` روی `table`.
  static const int maxTableLength = 40;

  /// `MaxLength(500)` روی `notes`.
  static const int maxNotesLength = 500;

  /// `MaxLength(40)` روی `discountCode`.
  static const int maxDiscountCodeLength = 40;

  /// `MaxLength(100)` روی `idempotencyKey`.
  static const int maxIdempotencyKeyLength = 100;

  /// `@IsUUID('all')` روی `items[].menuItemId`، `menuId`، `cashRegisterId` و
  /// `customerId` — همان الگوی generic validator.js: نسخه و واریانت آزاد.
  static final RegExp uuid = RegExp(
    r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
  );
}

/// توکن‌های خطا — نه متن فارسی. UI آن‌ها را با `AppLocalizations` ترجمه
/// می‌کند (قاعدهٔ `mobile/AGENTS.md` §۶ برای `core/`).
abstract final class ManualOrderErrorCode {
  static const String required = 'required';
  static const String invalid = 'invalid';
  static const String min = 'min';
  static const String max = 'max';
  static const String maxLength = 'maxLength';
  static const String unknownGroup = 'unknownGroup';
  static const String unknownOption = 'unknownOption';
}

/// خطای یک گروه گزینه: نام گروه + کد ماشین.
class OptionGroupError extends Equatable {
  const OptionGroupError({required this.groupName, required this.code});

  final String groupName;
  final String code;

  @override
  List<Object?> get props => <Object?>[groupName, code];
}

/// نتیجهٔ اعتبارسنجی گزینه‌های یک خط.
class LineOptionsResult extends Equatable {
  const LineOptionsResult({
    this.groupErrors = const <OptionGroupError>[],
    this.lineError,
  });

  /// خطاهای هر گروه (اجباری، تکراری، ناشناخته، طول).
  final List<OptionGroupError> groupErrors;

  /// خطای کل خط، نه یک گروه (فعلاً فقط بیش از ۱۰ انتخاب).
  final String? lineError;

  bool get isValid => lineError == null && groupErrors.isEmpty;

  @override
  List<Object?> get props => <Object?>[groupErrors, lineError];
}

/// یک خط ورودی UI برای ساخت سفارش دستی.
///
/// `optionGroups` گروه‌های خود آیتم است وقتی UI آن‌ها را دارد؛ فقط برای
/// اعتبارسنجی کلاینت و **هرگز روی سیم نمی‌رود** (`ManualOrderLine` را ببینید).
class ManualOrderLineInput {
  const ManualOrderLineInput({
    required this.menuItemId,
    required this.qty,
    this.selections = const <OrderLineSelection>[],
    this.optionGroups,
  });

  final String menuItemId;
  final int qty;
  final List<OrderLineSelection> selections;

  /// `null` یعنی «UI گروه‌ها را نمی‌داند»: فقط قواعد ساختاری اعمال می‌شود.
  final List<MenuOptionGroup>? optionGroups;
}

/// ورودی کامل ساخت سفارش دستی.
///
/// `isEmployee` قرارداد صندوق را رمز می‌کند (#143/#144): برای کارمند
/// `paymentMethod` اجباری است و `cashRegisterId` هرگز فرستاده نمی‌شود چون سرور
/// آن را از شیفت باز خودش پیدا می‌کند.
class ManualOrderInput {
  const ManualOrderInput({
    required this.items,
    required this.type,
    required this.customerName,
    this.isEmployee = false,
    this.table = '',
    this.customerPhone = '',
    this.notes = '',
    this.discountCode = '',
    this.lang = '',
    this.source = '',
    this.menuId = '',
    this.slug = '',
    this.cashRegisterId = '',
    this.paymentMethod = '',
    this.customerId = '',
    this.idempotencyKey = '',
  });

  final List<ManualOrderLineInput> items;
  final String type;
  final String customerName;
  final bool isEmployee;
  final String table;
  final String customerPhone;
  final String notes;
  final String discountCode;
  final String lang;
  final String source;
  final String menuId;
  final String slug;
  final String cashRegisterId;
  final String paymentMethod;
  final String customerId;
  final String idempotencyKey;

  /// همان ورودی با کلید تکرارپذیری داده‌شده — بقیهٔ فیلدها دست‌نخورده.
  ///
  /// برای `manual_order_key.dart` که کلید را از بدنهٔ نهایی مشتق می‌کند و
  /// باید آن را روی ورودی بگذارد.
  ManualOrderInput withIdempotencyKey(String idempotencyKey) =>
      ManualOrderInput(
        items: items,
        type: type,
        customerName: customerName,
        isEmployee: isEmployee,
        table: table,
        customerPhone: customerPhone,
        notes: notes,
        discountCode: discountCode,
        lang: lang,
        source: source,
        menuId: menuId,
        slug: slug,
        cashRegisterId: cashRegisterId,
        paymentMethod: paymentMethod,
        customerId: customerId,
        idempotencyKey: idempotencyKey,
      );
}

/// یک خطای بدنه با مسیر نقطه‌دار فیلد (مثل `items.0.qty`) و کد ماشین.
class ManualOrderValidationError extends Equatable {
  const ManualOrderValidationError({
    required this.field,
    required this.code,
    this.groupName,
  });

  /// مسیر از ریشهٔ DTO؛ برای گزینه‌ها `items.<i>.selections` است و نام گروه
  /// جدا در [groupName] می‌آید.
  final String field;
  final String code;

  /// فقط برای خطاهای گروه گزینه پر است.
  final String? groupName;

  @override
  List<Object?> get props => <Object?>[field, code, groupName];
}

/// نتیجهٔ ساخت بدنه: یا بدنه، یا فهرست خطاها (هرگز هر دو).
class ManualOrderBuildResult {
  const ManualOrderBuildResult._({this.body, this.errors = const []});

  const ManualOrderBuildResult.success(ManualOrderBody body)
    : this._(body: body);

  const ManualOrderBuildResult.failure(List<ManualOrderValidationError> errors)
    : this._(errors: errors);

  final ManualOrderBody? body;
  final List<ManualOrderValidationError> errors;

  bool get isValid => body != null;
}

/// شکل متعارف انتخاب‌های یک خط: trim، حذف خالی، حداکثر یکی از هر گروه
/// (اولی می‌ماند) و مرتب بر اساس نام گروه سپس گزینه.
///
/// همان چیزی که سرور به‌عنوان کلید ادغام خطوط می‌بیند: دو خط با همان انتخاب‌ها
/// در ترتیب دیگر یک خط‌اند.
List<OrderLineSelection> normalizeSelections(
  List<OrderLineSelection> selections,
) {
  if (selections.isEmpty) {
    return const <OrderLineSelection>[];
  }
  final seenGroups = <String>{};
  final normalized = <OrderLineSelection>[];
  for (final selection in selections) {
    final groupName = selection.groupName.trim();
    final optionName = selection.optionName.trim();
    if (groupName.isEmpty || optionName.isEmpty || !seenGroups.add(groupName)) {
      continue;
    }
    normalized.add(
      OrderLineSelection(groupName: groupName, optionName: optionName),
    );
  }
  normalized.sort((a, b) {
    final byGroup = a.groupName.compareTo(b.groupName);
    return byGroup != 0 ? byGroup : a.optionName.compareTo(b.optionName);
  });
  return normalized;
}

/// قواعد سرور برای گزینه‌های یک خط، قبل از درخواست — همان
/// `createOrderFromMenu` در `backend/src/order/services/order.service.ts:1527-1543`:
///
/// * هر انتخاب نام گروه و گزینهٔ غیرخالی و حداکثر ۸۰ کاراکتر دارد؛
/// * هر گروه تک‌انتخابی است: تکرار در همان گروه `max` است؛
/// * حداکثر ۱۰ انتخاب در یک خط؛
/// * اگر [groups] معلوم باشد، هر انتخاب باید گروه/گزینهٔ واقعی باشد و هر
///   گروه `required` باید دقیقاً یک انتخاب داشته باشد.
///
/// `groups == null` یعنی «گروه‌ها را نمی‌دانیم»: فقط قواعد ساختاری اعمال
/// می‌شود. لیست خالی یعنی «آیتم هیچ گروهی ندارد» و هر انتخاب ناشناخته است.
LineOptionsResult validateLineOptions({
  required List<MenuOptionGroup>? groups,
  required List<OrderLineSelection> selections,
}) {
  final groupErrors = <OptionGroupError>[];
  final seenGroups = <String>{};

  for (final selection in selections) {
    final groupName = selection.groupName.trim();
    final optionName = selection.optionName.trim();
    if (groupName.isEmpty || optionName.isEmpty) {
      groupErrors.add(
        OptionGroupError(
          groupName: groupName,
          code: ManualOrderErrorCode.required,
        ),
      );
      continue;
    }
    if (groupName.length > ManualOrderRules.maxNameLength ||
        optionName.length > ManualOrderRules.maxNameLength) {
      groupErrors.add(
        OptionGroupError(
          groupName: groupName,
          code: ManualOrderErrorCode.maxLength,
        ),
      );
    }
    if (!seenGroups.add(groupName)) {
      groupErrors.add(
        OptionGroupError(groupName: groupName, code: ManualOrderErrorCode.max),
      );
    }
  }

  final normalized = normalizeSelections(selections);
  if (normalized.length > ManualOrderRules.maxSelectionsPerLine) {
    return LineOptionsResult(
      groupErrors: groupErrors,
      lineError: ManualOrderErrorCode.max,
    );
  }

  if (groups != null) {
    final pickedGroups = <String>{};
    for (final selection in normalized) {
      pickedGroups.add(selection.groupName);
      final group = _groupNamed(groups, selection.groupName);
      if (group == null) {
        groupErrors.add(
          OptionGroupError(
            groupName: selection.groupName,
            code: ManualOrderErrorCode.unknownGroup,
          ),
        );
      } else if (group.optionNamed(selection.optionName) == null) {
        groupErrors.add(
          OptionGroupError(
            groupName: selection.groupName,
            code: ManualOrderErrorCode.unknownOption,
          ),
        );
      }
    }
    for (final group in groups) {
      if (group.required && !pickedGroups.contains(group.name)) {
        groupErrors.add(
          OptionGroupError(
            groupName: group.name,
            code: ManualOrderErrorCode.required,
          ),
        );
      }
    }
  }

  return LineOptionsResult(groupErrors: groupErrors);
}

/// Σ `priceDelta` انتخاب‌هایی که در گروه‌های شناخته‌شده پیدا می‌شوند.
///
/// انتخاب ناشناخته صفر حساب می‌شود (مثل وب)؛ عدد نهایی همیشه از سرور می‌آید و
/// این فقط برای نمایش قیمت تقریبی است.
int selectionsPriceDelta(
  List<MenuOptionGroup>? groups,
  List<OrderLineSelection> selections,
) {
  if (groups == null) {
    return 0;
  }
  var sum = 0;
  for (final selection in normalizeSelections(selections)) {
    final option = _groupNamed(
      groups,
      selection.groupName,
    )?.optionNamed(selection.optionName);
    sum += option?.priceDelta ?? 0;
  }
  return sum;
}

/// قیمت واحد تقریبی برای نمایش: پایهٔ آیتم + دلتای انتخاب‌ها.
int lineUnitPrice(
  int basePrice,
  List<MenuOptionGroup>? groups,
  List<OrderLineSelection> selections,
) => basePrice + selectionsPriceDelta(groups, selections);

/// ساخت بدنهٔ `POST /order/create` — خالص، بدون I/O و بدون Flutter.
///
/// قواعد ساختاری همان `buildManualOrderBody` وب
/// (`frontend/src/store/order/action.ts`) است، ولی این نسخه **عمداً سخت‌گیرتر**
/// از وب است: طول‌های `MaxLength`، قالب UUID، شمارهٔ تلفن و «میز برای سفارش
/// حضوری» هم قبل از درخواست چک می‌شوند تا ۴۰۰ سرور اولین بازخورد نباشد.
/// خطاها **توکن** برمی‌گردند، نه متن فارسی.
/// بدنه فقط وقتی ساخته می‌شود که هیچ خطایی نباشد؛ فیلدهای اختیاری خالی اصلاً
/// روی سیم نمی‌روند (`""` هم برای whitelist بک‌اند نامعتبر است).
ManualOrderBuildResult buildManualOrderBody(ManualOrderInput input) {
  final errors = <ManualOrderValidationError>[];

  void reject(String field, String code, {String? groupName}) {
    errors.add(
      ManualOrderValidationError(
        field: field,
        code: code,
        groupName: groupName,
      ),
    );
  }

  if (input.items.isEmpty) {
    reject('items', ManualOrderErrorCode.required);
  } else if (input.items.length > ManualOrderRules.maxItems) {
    reject('items', ManualOrderErrorCode.max);
  }

  final lines = <ManualOrderLine>[];
  for (var index = 0; index < input.items.length; index++) {
    final line = input.items[index];
    final field = 'items.$index';
    final menuItemId = line.menuItemId.trim();
    if (menuItemId.isEmpty) {
      reject('$field.menuItemId', ManualOrderErrorCode.required);
    } else if (!ManualOrderRules.uuid.hasMatch(menuItemId)) {
      reject('$field.menuItemId', ManualOrderErrorCode.invalid);
    }
    if (line.qty < 1) {
      reject('$field.qty', ManualOrderErrorCode.min);
    } else if (line.qty > ManualOrderRules.maxQty) {
      reject('$field.qty', ManualOrderErrorCode.max);
    }

    final options = validateLineOptions(
      groups: line.optionGroups,
      selections: line.selections,
    );
    if (options.lineError != null) {
      reject('$field.selections', options.lineError!);
    }
    for (final groupError in options.groupErrors) {
      reject(
        '$field.selections',
        groupError.code,
        groupName: groupError.groupName,
      );
    }

    lines.add(
      ManualOrderLine(
        menuItemId: menuItemId,
        qty: line.qty,
        selections: normalizeSelections(line.selections),
      ),
    );
  }

  final type = input.type.trim();
  if (type.isEmpty) {
    reject('type', ManualOrderErrorCode.required);
  } else if (!ManualOrderRules.types.contains(type)) {
    reject('type', ManualOrderErrorCode.invalid);
  }

  final customerName = input.customerName.trim();
  if (customerName.isEmpty) {
    reject('customerName', ManualOrderErrorCode.required);
  } else if (customerName.length > ManualOrderRules.maxNameLength) {
    reject('customerName', ManualOrderErrorCode.maxLength);
  }

  final table = input.table.trim();
  if (table.length > ManualOrderRules.maxTableLength) {
    reject('table', ManualOrderErrorCode.maxLength);
  }
  // `order.table_required` برای سفارش حضوری (order.service.ts:1424-1426).
  if (type == 'dine_in' && table.isEmpty) {
    reject('table', ManualOrderErrorCode.required);
  }

  final customerPhone = input.customerPhone.trim();
  if (customerPhone.isNotEmpty && !Validators.phone.hasMatch(customerPhone)) {
    reject('customerPhone', ManualOrderErrorCode.invalid);
  }

  final notes = input.notes.trim();
  if (notes.length > ManualOrderRules.maxNotesLength) {
    reject('notes', ManualOrderErrorCode.maxLength);
  }

  final discountCode = input.discountCode.trim();
  if (discountCode.length > ManualOrderRules.maxDiscountCodeLength) {
    reject('discountCode', ManualOrderErrorCode.maxLength);
  }

  final lang = input.lang.trim();

  final source = input.source.trim();
  if (source.isNotEmpty && !ManualOrderRules.sources.contains(source)) {
    reject('source', ManualOrderErrorCode.invalid);
  }

  final menuId = input.menuId.trim();
  if (menuId.isNotEmpty && !ManualOrderRules.uuid.hasMatch(menuId)) {
    reject('menuId', ManualOrderErrorCode.invalid);
  }
  final slug = input.slug.trim();
  final customerId = input.customerId.trim();
  if (customerId.isNotEmpty && !ManualOrderRules.uuid.hasMatch(customerId)) {
    reject('customerId', ManualOrderErrorCode.invalid);
  }

  final paymentMethod = input.paymentMethod.trim();
  if (paymentMethod.isNotEmpty &&
      !ManualOrderRules.paymentMethods.contains(paymentMethod)) {
    reject('paymentMethod', ManualOrderErrorCode.invalid);
  }
  if (input.isEmployee && paymentMethod.isEmpty) {
    reject('paymentMethod', ManualOrderErrorCode.required);
  }
  if (paymentMethod == 'credit' && customerPhone.isEmpty) {
    reject('customerPhone', ManualOrderErrorCode.required);
  }

  // کارمند هرگز رجیستر نمی‌فرستد؛ سرور آن را از شیفت باز خودش پیدا می‌کند.
  final cashRegisterId = input.isEmployee ? '' : input.cashRegisterId.trim();
  if (cashRegisterId.isNotEmpty &&
      !ManualOrderRules.uuid.hasMatch(cashRegisterId)) {
    reject('cashRegisterId', ManualOrderErrorCode.invalid);
  }

  final idempotencyKey = input.idempotencyKey.trim();
  if (idempotencyKey.length > ManualOrderRules.maxIdempotencyKeyLength) {
    reject('idempotencyKey', ManualOrderErrorCode.maxLength);
  }

  if (errors.isNotEmpty) {
    return ManualOrderBuildResult.failure(errors);
  }

  return ManualOrderBuildResult.success(
    ManualOrderBody(
      items: lines,
      type: type,
      customerName: customerName,
      table: table.isEmpty ? null : table,
      customerPhone: customerPhone.isEmpty ? null : customerPhone,
      notes: notes.isEmpty ? null : notes,
      discountCode: discountCode.isEmpty ? null : discountCode,
      lang: lang.isEmpty ? null : lang,
      source: source.isEmpty ? null : source,
      menuId: menuId.isEmpty ? null : menuId,
      slug: slug.isEmpty ? null : slug,
      cashRegisterId: cashRegisterId.isEmpty ? null : cashRegisterId,
      paymentMethod: paymentMethod.isEmpty ? null : paymentMethod,
      customerId: customerId.isEmpty ? null : customerId,
      idempotencyKey: idempotencyKey.isEmpty ? null : idempotencyKey,
    ),
  );
}

MenuOptionGroup? _groupNamed(List<MenuOptionGroup> groups, String name) {
  for (final group in groups) {
    if (group.name == name) {
      return group;
    }
  }
  return null;
}
