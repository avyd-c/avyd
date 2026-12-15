import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:equatable/equatable.dart';

// ─────────────────────────────────────────────────────────────────────────────
// پیش‌نویس ویرایش یک آیتم منو (#304، برش ۲ از #227).
//
// تصمیم ثبت‌شده Draft + Publish است (docs/09-mobile/roadmap.md): تغییرات در
// حافظه می‌مانند، «منتشرنشده» علامت می‌خورند و فقط با انتشار به سرور می‌روند.
// این فایل خالص است: هیچ ویجت، هیچ شبکه و هیچ متن فارسی نمایشی.
//
// بدنهٔ ارسال دقیقاً همان فیلدهای مستند `UpdateItemDto` است
// (backend/src/menu/dto/update-item.dto.ts) و فقط فیلدهای عوض‌شده را دارد؛
// سرور با `whitelist + forbidNonWhitelisted` هر کلید اضافه را ۴۰۰ می‌کند.
// ─────────────────────────────────────────────────────────────────────────────

/// یکی از فیلدهای قابل ویرایش این برش: قیمت، توضیحات، موجودی.
///
/// نام تصویر و ترجمه‌ها عمداً اینجا نیستند؛ آن‌ها برش‌های دیگرند.
enum MenuEditField { price, description, available }

/// کلید سیم/خطای هر فیلد — همان نام فیلد در `UpdateItemDto`.
extension MenuEditFieldKey on MenuEditField {
  String get key => switch (this) {
    MenuEditField.price => 'price',
    MenuEditField.description => 'description',
    MenuEditField.available => 'available',
  };
}

/// کلید خطای سطح فرم در [MenuEditDraft.fieldErrors] — خطاهایی که به یک فیلد
/// مشخص نمی‌رسند (`(body)`، `itemId` یا کلید ناشناخته).
const String menuEditFormErrorKey = '';

/// عکس فوری فیلدهای قابل ویرایش یک آیتم.
///
/// همان چیزی که «نسخهٔ بارگذاری‌شده» با آن مقایسه می‌شود: سرور روی سیم
/// `updatedAt`/نسخه نمی‌فرستد (نگاشت `menu.repository.ts` فقط id/name/… را
/// می‌دهد)، پس تعارض با مقایسهٔ همین سه فیلد تشخیص داده می‌شود.
class MenuItemEditable extends Equatable {
  const MenuItemEditable({
    required this.price,
    required this.description,
    required this.available,
  });

  factory MenuItemEditable.fromItem(MenuItem item) => MenuItemEditable(
    price: item.price,
    description: item.description,
    available: item.available,
  );

  final int price;
  final String description;
  final bool available;

  @override
  List<Object?> get props => <Object?>[price, description, available];
}

/// بدنهٔ `POST /item/update` — فقط فیلدهای مستند و فقط عوض‌شده‌ها.
///
/// فیلد `null` یعنی «فرستاده نشود» (سرور مقدار ذخیره‌شده را نگه می‌دارد)؛
/// `0`، رشتهٔ خالی و `false` مقدارهای واقعی‌اند و فرستاده می‌شوند.
class UpdateItemBody extends Equatable {
  const UpdateItemBody({
    required this.itemId,
    this.price,
    this.description,
    this.available,
  });

  final String itemId;
  final int? price;
  final String? description;
  final bool? available;

  /// دقیقاً کلیدهای `UpdateItemDto`؛ هیچ کلید دیگری اضافه نشود.
  Map<String, dynamic> toJson() => <String, dynamic>{
    'itemId': itemId,
    if (price != null) 'price': price,
    if (description != null) 'description': description,
    if (available != null) 'available': available,
  };

  @override
  List<Object?> get props => <Object?>[itemId, price, description, available];
}

/// تعارض ویرایش هم‌زمان: نسخهٔ سرور از نسخه‌ای که بار کردیم فرق دارد.
class MenuEditConflict extends Equatable {
  const MenuEditConflict({required this.server, required this.fields});

  /// آخرین نسخهٔ خوانده‌شده از سرور.
  final MenuItemEditable server;

  /// فیلدهایی که روی سرور عوض شده‌اند (به ترتیب ثابت enum).
  final List<MenuEditField> fields;

  @override
  List<Object?> get props => <Object?>[server, fields];
}

/// آیا سرور از زمان بارگذاری عوض شده؟ `null` یعنی نه.
///
/// فقط [baseline] و [server] مقایسه می‌شوند: تغییرات خود کاربر تعارض نیستند.
MenuEditConflict? classifyMenuEditConflict({
  required MenuItemEditable baseline,
  required MenuItemEditable server,
}) {
  final fields = <MenuEditField>[
    if (server.price != baseline.price) MenuEditField.price,
    if (server.description != baseline.description) MenuEditField.description,
    if (server.available != baseline.available) MenuEditField.available,
  ];
  if (fields.isEmpty) {
    return null;
  }
  return MenuEditConflict(server: server, fields: fields);
}

/// پیش‌نویس یک آیتم: مقدارهای بارگذاری‌شده (baseline)، مقدارهای جاری و
/// وضعیت انتشار/خطا/تعارض.
///
/// immutable است؛ هر تغییر یک نمونهٔ تازه برمی‌گرداند تا state فقط از راه
/// همان توابع عوض شود و بدون ویجت تست شود.
class MenuEditDraft extends Equatable {
  const MenuEditDraft({
    required this.itemId,
    required this.baseline,
    required this.price,
    required this.description,
    required this.available,
    this.publishing = false,
    this.fieldErrors = const <String, String>{},
    this.conflict,
  });

  factory MenuEditDraft.fromItem(MenuItem item) {
    final baseline = MenuItemEditable.fromItem(item);
    return MenuEditDraft(
      itemId: item.id,
      baseline: baseline,
      price: baseline.price,
      description: baseline.description,
      available: baseline.available,
    );
  }

  /// نگه‌داشتن مقدار وقتی copyWith آن را نمی‌دهد (برای `conflict` که خودش
  /// می‌تواند null باشد).
  static const Object _keep = Object();

  final String itemId;
  final MenuItemEditable baseline;
  final int price;
  final String description;
  final bool available;

  /// درخواست انتشار در جریان است؛ فرم باید غیرفعال شود.
  final bool publishing;

  /// کلید فیلد (یا [menuEditFormErrorKey]) → پیام آمادهٔ نمایش.
  final Map<String, String> fieldErrors;

  /// هشدار تعارض تا وقتی کاربر نسخهٔ سرور را بگیرد یا تغییراتش را بریزد.
  final MenuEditConflict? conflict;

  /// حداقل یکی از سه فیلد با نسخهٔ بارگذاری‌شده فرق دارد.
  bool get hasChanges =>
      price != baseline.price ||
      description != baseline.description ||
      available != baseline.available;

  /// فیلدهای عوض‌شده، به ترتیب ثابت enum.
  List<MenuEditField> get changedFields => <MenuEditField>[
    if (price != baseline.price) MenuEditField.price,
    if (description != baseline.description) MenuEditField.description,
    if (available != baseline.available) MenuEditField.available,
  ];

  /// بدنهٔ ارسال، یا `null` وقتی چیزی برای فرستادن نیست.
  ///
  /// همین `null` گارد دوبار-ارسال و «انتشار بدون تغییر» است.
  UpdateItemBody? buildUpdateItemBody() {
    if (!hasChanges) {
      return null;
    }
    return UpdateItemBody(
      itemId: itemId,
      price: price != baseline.price ? price : null,
      description: description != baseline.description ? description : null,
      available: available != baseline.available ? available : null,
    );
  }

  MenuEditDraft copyWith({
    MenuItemEditable? baseline,
    int? price,
    String? description,
    bool? available,
    bool? publishing,
    Map<String, String>? fieldErrors,
    Object? conflict = _keep,
  }) => MenuEditDraft(
    itemId: itemId,
    baseline: baseline ?? this.baseline,
    price: price ?? this.price,
    description: description ?? this.description,
    available: available ?? this.available,
    publishing: publishing ?? this.publishing,
    fieldErrors: fieldErrors ?? this.fieldErrors,
    conflict: identical(conflict, _keep)
        ? this.conflict
        : conflict as MenuEditConflict?,
  );

  MenuEditDraft editPrice(int value) =>
      copyWith(price: value, fieldErrors: _errorsWithout(MenuEditField.price));

  MenuEditDraft editDescription(String value) => copyWith(
    description: value,
    fieldErrors: _errorsWithout(MenuEditField.description),
  );

  MenuEditDraft editAvailable(bool value) => copyWith(
    available: value,
    fieldErrors: _errorsWithout(MenuEditField.available),
  );

  MenuEditDraft markPublishing(bool value) => copyWith(publishing: value);

  MenuEditDraft withFieldErrors(Map<String, String> errors) =>
      copyWith(fieldErrors: errors);

  MenuEditDraft clearFieldErrors() =>
      copyWith(fieldErrors: const <String, String>{});

  MenuEditDraft withConflict(MenuEditConflict value) =>
      copyWith(conflict: value);

  MenuEditDraft clearConflict() => copyWith(conflict: null);

  /// بازگشت به نسخهٔ بارگذاری‌شده (دکمهٔ «دور انداختن تغییرات»).
  MenuEditDraft revert() => copyWith(
    price: baseline.price,
    description: baseline.description,
    available: baseline.available,
    fieldErrors: const <String, String>{},
    conflict: null,
  );

  /// گرفتن baseline تازه بعد از انتشار موفق.
  ///
  /// فقط فیلدهایی که در [sent] واقعاً فرستاده شدند مقدار محلی را نگه می‌دارند
  /// (همان چیزی که سرور ذخیره کرد)؛ بقیه مقدار سرور را می‌پذیرند. وگرنه تغییر
  /// هم‌زمان وب روی فیلدی که ما نفرستادیم، یک تغییر فانتوم «منتشرنشده»
  /// می‌شد و انتشار دوم آن را پاک می‌کرد.
  MenuEditDraft rebase(MenuItemEditable server, UpdateItemBody sent) =>
      copyWith(
        baseline: server,
        price: sent.price != null ? price : server.price,
        description: sent.description != null
            ? description
            : server.description,
        available: sent.available != null ? available : server.available,
      );

  /// پذیرفتن کامل نسخهٔ سرور و انداختن ویرایش‌های محلی.
  MenuEditDraft adoptServer(MenuItemEditable server) => copyWith(
    baseline: server,
    price: server.price,
    description: server.description,
    available: server.available,
    fieldErrors: const <String, String>{},
    conflict: null,
  );

  Map<String, String> _errorsWithout(MenuEditField field) {
    if (!fieldErrors.containsKey(field.key)) {
      return fieldErrors;
    }
    return <String, String>{
      for (final entry in fieldErrors.entries)
        if (entry.key != field.key) entry.key: entry.value,
    };
  }

  @override
  List<Object?> get props => <Object?>[
    itemId,
    baseline,
    price,
    description,
    available,
    publishing,
    fieldErrors,
    conflict,
  ];
}

/// سقف ستون قیمت: Prisma `Int` روی PostgreSQL `INTEGER` است (۳۲ بیت علامت‌دار).
///
/// عدد بزرگ‌تر از این، سمت سرور به خطای ذخیره می‌خورد؛ فرم همان‌جا رد می‌کند.
const int menuPriceMax = 2147483647;

/// متن ورودی قیمت → عدد صحیح نامنفی، یا `null` وقتی قابل استفاده نیست.
///
/// ارقام فارسی/عربی اول نرمال می‌شوند (کاربر ممکن است بچسباند)، ولی رشتهٔ
/// خالی صفر نیست: صفر باید صریح تایپ شود. همان قاعدهٔ `@Min(0)` سرور به‌علاوهٔ
/// سقف ستون [menuPriceMax].
int? parseMenuPrice(String raw) {
  final normalized = normalizeNumericInput(raw);
  if (!RegExp(r'^[0-9]+$').hasMatch(normalized)) {
    return null;
  }
  final value = int.tryParse(normalized);
  if (value == null || value > menuPriceMax) {
    return null;
  }
  return value;
}

/// خطاهای فیلد ۴۰۰ سرور → کلید فیلد پیش‌نویس (اولین خطا هر فیلد).
///
/// فیلدهای مستند همان نام را نگه می‌دارند؛ هر چیز دیگر (مثل `(body)` یا
/// `itemId`) زیر [menuEditFormErrorKey] می‌رود تا UI دورش نریزد.
Map<String, String> mapItemUpdateFieldErrors(List<ApiFieldError> errors) {
  final result = <String, String>{};
  for (final error in errors) {
    final key = switch (error.field) {
      'price' => MenuEditField.price.key,
      'description' => MenuEditField.description.key,
      'available' => MenuEditField.available.key,
      _ => menuEditFormErrorKey,
    };
    result.putIfAbsent(key, () => error.message);
  }
  return result;
}
