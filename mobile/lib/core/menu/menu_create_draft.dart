import 'package:avyd_mobile/core/menu/menu_edit_draft.dart'
    show menuEditFormErrorKey, menuPriceMax;
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_multipart.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:equatable/equatable.dart';

// ─────────────────────────────────────────────────────────────────────────────
// ساخت آیتم منو و مدیریت دسته‌ها (#305، برش ۳ از #227).
//
// تصمیم ثبت‌شده Draft + Publish است (docs/09-mobile/roadmap.md): فرم محلی
// می‌ماند، «منتشرنشده» علامت می‌خورد و فقط با تأیید مالک به سرور می‌رود.
// این فایل خالص است: هیچ ویجت، هیچ شبکه و هیچ متن فارسی نمایشی.
//
// بدنهٔ ارسال دقیقاً فیلدهای مستند DTOهای بک‌اند است:
// `CreateItemDto`، `CreateCategoryDto` و `UpdateCategoryDto`
// (backend/src/menu/dto/). هر دو مسیر نوشتن multipart‌اند، پس بدنه
// `Map<String, String>` براکتی از [flattenMultipart] است.
// ─────────────────────────────────────────────────────────────────────────────

/// سقف طول نام آیتم — همان `@MaxLength(80)` در `CreateItemDto`/`UpdateItemDto`.
const int menuItemNameMaxLength = 80;

/// سقف طول توضیحات آیتم — `@MaxLength(500)` همان DTOها.
const int menuItemDescriptionMaxLength = 500;

/// فیلدهای قابل ورود در فرم ساخت آیتم.
enum MenuItemCreateField { category, name, price, description, available }

/// کلید سیم/خطای هر فیلد — همان نام فیلد در `CreateItemDto`.
extension MenuItemCreateFieldKey on MenuItemCreateField {
  String get key => switch (this) {
    MenuItemCreateField.category => 'categoryId',
    MenuItemCreateField.name => 'name',
    MenuItemCreateField.price => 'price',
    MenuItemCreateField.description => 'description',
    MenuItemCreateField.available => 'available',
  };
}

/// فیلدهای فرم دسته.
enum MenuCategoryField { name }

extension MenuCategoryFieldKey on MenuCategoryField {
  String get key => switch (this) {
    MenuCategoryField.name => 'name',
  };
}

/// بدنهٔ `POST /item/create` — فقط فیلدهای مستند و فقط مقدارهای موجود.
///
/// `image`، `translations`، `optionGroups` و `recipe` عمداً اینجا نیستند:
/// این برش تصویر و مترجم ندارد و سرور غیبتشان را می‌پذیرد.
class CreateItemBody extends Equatable {
  const CreateItemBody({
    required this.categoryId,
    required this.name,
    required this.price,
    required this.available,
    this.description = '',
  });

  final String categoryId;
  final String name;
  final int price;
  final bool available;
  final String description;

  /// فیلدهای multipart؛ توضیحات خالی اصلاً کلید نمی‌گیرد.
  Map<String, String> toMultipart() => flattenMultipart(<String, Object?>{
    'categoryId': categoryId,
    'name': name,
    'price': price,
    'available': available,
    if (description.isNotEmpty) 'description': description,
  });

  @override
  List<Object?> get props => <Object?>[
    categoryId,
    name,
    price,
    available,
    description,
  ];
}

/// بدنهٔ `POST /category/create`.
class CreateCategoryBody extends Equatable {
  const CreateCategoryBody({required this.menuId, required this.name});

  final String menuId;
  final String name;

  Map<String, String> toMultipart() =>
      flattenMultipart(<String, Object?>{'menuId': menuId, 'name': name});

  @override
  List<Object?> get props => <Object?>[menuId, name];
}

/// بدنهٔ `POST /category/update` — فقط فیلدهای عوض‌شده.
class UpdateCategoryBody extends Equatable {
  const UpdateCategoryBody({required this.categoryId, this.name});

  final String categoryId;
  final String? name;

  Map<String, String> toMultipart() => flattenMultipart(<String, Object?>{
    'categoryId': categoryId,
    if (name != null) 'name': name,
  });

  @override
  List<Object?> get props => <Object?>[categoryId, name];
}

/// پیش‌نویس ساخت یک آیتم: مقدارهای فرم + وضعیت انتشار/خطای سرور.
///
/// immutable است؛ هر تغییر یک نمونهٔ تازه برمی‌گرداند. `price` عمداً
/// `int?` است: خالی یعنی «وارد نشده»، نه صفر. `fieldErrors` فقط پیام‌های
/// سرور است؛ اعتبارسنجی محلی از [validate] می‌آید و UI آن را ترجمه می‌کند.
class MenuItemCreateDraft extends Equatable {
  const MenuItemCreateDraft({
    this.categoryId = '',
    this.name = '',
    this.price,
    this.description = '',
    this.available = true,
    this.publishing = false,
    this.fieldErrors = const <String, String>{},
  });

  /// نگه‌داشتن مقدار وقتی copyWith آن را نمی‌دهد (فیلد nullable).
  static const Object _keep = Object();

  final String categoryId;
  final String name;
  final int? price;
  final String description;
  final bool available;

  /// درخواست ساخت در جریان است؛ فرم باید غیرفعال شود.
  final bool publishing;

  /// کلید فیلد (یا [menuEditFormErrorKey]) → پیام آمادهٔ نمایش از سرور.
  final Map<String, String> fieldErrors;

  /// چیزی برای فرستادن هست؟ (فرم دست‌نخورده بدنه ندارد.)
  ///
  /// نام با متن خام سنجیده می‌شود، نه trim: نامی که فقط فاصله است «تغییر» است
  /// و بعد در [validate] با `required` رد می‌شود؛ اگر اینجا هم نادیده گرفته
  /// می‌شد، کاربر بدون هیچ پیامی «بدون تغییر» می‌دید.
  ///
  /// انتخاب دسته تنها تغییر محسوب نمی‌شود: هنگام باز شدن فرم، اولین دسته
  /// خودکار انتخاب می‌شود و این نباید «منتشرنشده» یا هشدار خروج بسازد.
  /// بدنهٔ کامل [buildCreateItemBody] هنوز دسته را همیشه دارد.
  bool get hasChanges =>
      name.isNotEmpty ||
      price != null ||
      description.trim().isNotEmpty ||
      !available;

  /// توکن خطای هر فیلد (`'required'`، `'maxLength'`، `'price'`) — نه متن.
  ///
  /// همان قیدهای DTO سرور: نام اجباری و حداکثر [menuItemNameMaxLength]،
  /// قیمت اجباری و در بازهٔ ستون، توضیحات حداکثر [menuItemDescriptionMaxLength]،
  /// دسته اجباری.
  Map<String, String> validate() {
    final errors = <String, String>{};
    if (categoryId.trim().isEmpty) {
      errors[MenuItemCreateField.category.key] = 'required';
    }
    final trimmedName = name.trim();
    if (trimmedName.isEmpty) {
      errors[MenuItemCreateField.name.key] = 'required';
    } else if (trimmedName.length > menuItemNameMaxLength) {
      errors[MenuItemCreateField.name.key] = 'maxLength';
    }
    final value = price;
    if (value == null) {
      errors[MenuItemCreateField.price.key] = 'required';
    } else if (value < 0 || value > menuPriceMax) {
      errors[MenuItemCreateField.price.key] = 'price';
    }
    if (description.trim().length > menuItemDescriptionMaxLength) {
      errors[MenuItemCreateField.description.key] = 'maxLength';
    }
    return errors;
  }

  bool get isValid => validate().isEmpty;

  /// بدنهٔ ارسال، یا `null` وقتی چیزی برای فرستادن نیست یا فرم معتبر نیست.
  ///
  /// همین `null` گارد دوبار-ارسال و «انتشار فرم ناقص» است.
  CreateItemBody? buildCreateItemBody() {
    final value = price;
    if (!hasChanges || !isValid || value == null) {
      return null;
    }
    return CreateItemBody(
      categoryId: categoryId,
      name: name.trim(),
      price: value,
      available: available,
      description: description.trim(),
    );
  }

  MenuItemCreateDraft copyWith({
    String? categoryId,
    String? name,
    Object? price = _keep,
    String? description,
    bool? available,
    bool? publishing,
    Map<String, String>? fieldErrors,
  }) => MenuItemCreateDraft(
    categoryId: categoryId ?? this.categoryId,
    name: name ?? this.name,
    price: identical(price, _keep) ? this.price : price as int?,
    description: description ?? this.description,
    available: available ?? this.available,
    publishing: publishing ?? this.publishing,
    fieldErrors: fieldErrors ?? this.fieldErrors,
  );

  MenuItemCreateDraft editCategory(String value) => copyWith(
    categoryId: value,
    fieldErrors: _errorsWithout(fieldErrors, MenuItemCreateField.category.key),
  );

  MenuItemCreateDraft editName(String value) => copyWith(
    name: value,
    fieldErrors: _errorsWithout(fieldErrors, MenuItemCreateField.name.key),
  );

  /// `null` یعنی فیلد قیمت خالی شد (متن نامعتبر هم به همین می‌رسد؛ UI با
  /// اعتبار متن جلوی انتشار را می‌گیرد).
  MenuItemCreateDraft editPrice(int? value) => copyWith(
    price: value,
    fieldErrors: _errorsWithout(fieldErrors, MenuItemCreateField.price.key),
  );

  MenuItemCreateDraft editDescription(String value) => copyWith(
    description: value,
    fieldErrors: _errorsWithout(
      fieldErrors,
      MenuItemCreateField.description.key,
    ),
  );

  MenuItemCreateDraft editAvailable(bool value) => copyWith(
    available: value,
    fieldErrors: _errorsWithout(fieldErrors, MenuItemCreateField.available.key),
  );

  MenuItemCreateDraft markPublishing(bool value) => copyWith(publishing: value);

  MenuItemCreateDraft withFieldErrors(Map<String, String> errors) =>
      copyWith(fieldErrors: errors);

  MenuItemCreateDraft clearFieldErrors() =>
      copyWith(fieldErrors: const <String, String>{});

  /// پاک کردن فرم؛ دستهٔ انتخاب‌شده می‌ماند چون انتخاب ساختاری است، نه محتوا.
  MenuItemCreateDraft revert() => MenuItemCreateDraft(categoryId: categoryId);

  @override
  List<Object?> get props => <Object?>[
    categoryId,
    name,
    price,
    description,
    available,
    publishing,
    fieldErrors,
  ];
}

/// پیش‌نویس یک دسته: ساخت (`categoryId` خالی) یا تغییر نام.
///
/// `baselineName` نسخهٔ سرور است؛ «منتشرنشده» یعنی نام جاری با آن فرق دارد.
class MenuCategoryDraft extends Equatable {
  const MenuCategoryDraft({
    this.categoryId = '',
    this.baselineName = '',
    this.name = '',
    this.publishing = false,
    this.fieldErrors = const <String, String>{},
  });

  factory MenuCategoryDraft.create() => const MenuCategoryDraft();

  factory MenuCategoryDraft.rename(MenuCategory category) => MenuCategoryDraft(
    categoryId: category.id,
    baselineName: category.name,
    name: category.name,
  );

  /// شناسهٔ دستهٔ در حال تغییر نام؛ خالی یعنی حالت ساخت.
  final String categoryId;

  /// نام نسخهٔ سرور، برای diff.
  final String baselineName;

  final String name;
  final bool publishing;

  /// کلید فیلد (یا [menuEditFormErrorKey]) → پیام سرور.
  final Map<String, String> fieldErrors;

  bool get isRename => categoryId.isNotEmpty;

  /// در حالت ساخت، نام خام (حتی فقط فاصله) «تغییر» است تا [validate] آن را
  /// با `required` رد کند؛ در حالت تغییر نام، مقایسه trim است تا فقط تغییر
  /// واقعی بدنه بسازد.
  bool get hasChanges =>
      isRename ? name.trim() != baselineName.trim() : name.isNotEmpty;

  /// توکن خطا؛ نام دسته اجباری است و تغییر نام به رشتهٔ خالی مجاز نیست.
  Map<String, String> validate() {
    if (!hasChanges) {
      return const <String, String>{};
    }
    if (name.trim().isEmpty) {
      return const <String, String>{'name': 'required'};
    }
    return const <String, String>{};
  }

  bool get isValid => validate().isEmpty;

  /// بدنهٔ ساخت، یا `null` وقتی حالت تغییر نام است / چیزی عوض نشده /
  /// نام معتبر نیست.
  CreateCategoryBody? buildCreateCategoryBody(String menuId) {
    if (isRename || !hasChanges || !isValid) {
      return null;
    }
    return CreateCategoryBody(menuId: menuId, name: name.trim());
  }

  /// بدنهٔ تغییر نام، یا `null` وقتی حالت ساخت است / نام عوض نشده /
  /// نام معتبر نیست.
  UpdateCategoryBody? buildUpdateCategoryBody() {
    if (!isRename || !hasChanges || !isValid) {
      return null;
    }
    return UpdateCategoryBody(categoryId: categoryId, name: name.trim());
  }

  MenuCategoryDraft copyWith({
    String? categoryId,
    String? baselineName,
    String? name,
    bool? publishing,
    Map<String, String>? fieldErrors,
  }) => MenuCategoryDraft(
    categoryId: categoryId ?? this.categoryId,
    baselineName: baselineName ?? this.baselineName,
    name: name ?? this.name,
    publishing: publishing ?? this.publishing,
    fieldErrors: fieldErrors ?? this.fieldErrors,
  );

  MenuCategoryDraft editName(String value) => copyWith(
    name: value,
    fieldErrors: _errorsWithout(fieldErrors, MenuCategoryField.name.key),
  );

  MenuCategoryDraft markPublishing(bool value) => copyWith(publishing: value);

  MenuCategoryDraft withFieldErrors(Map<String, String> errors) =>
      copyWith(fieldErrors: errors);

  MenuCategoryDraft clearFieldErrors() =>
      copyWith(fieldErrors: const <String, String>{});

  /// بازگشت به نسخهٔ سرور (یا فرم خالی در حالت ساخت).
  MenuCategoryDraft revert() => MenuCategoryDraft(
    categoryId: categoryId,
    baselineName: baselineName,
    name: baselineName,
  );

  @override
  List<Object?> get props => <Object?>[
    categoryId,
    baselineName,
    name,
    publishing,
    fieldErrors,
  ];
}

/// خطاهای فیلد ۴۰۰ سرور برای ساخت آیتم → کلید فیلد فرم (اولین خطا هر فیلد).
///
/// فیلدهای مستند همان نام را نگه می‌دارند؛ هر چیز دیگر (مثل `(body)` یا
/// `translations`) زیر [menuEditFormErrorKey] می‌رود تا UI دورش نریزد.
Map<String, String> mapItemCreateFieldErrors(List<ApiFieldError> errors) =>
    _mapFieldErrors(errors, <String, String>{
      'categoryId': MenuItemCreateField.category.key,
      'name': MenuItemCreateField.name.key,
      'price': MenuItemCreateField.price.key,
      'description': MenuItemCreateField.description.key,
      'available': MenuItemCreateField.available.key,
    });

/// خطاهای فیلد ۴۰۰ سرور برای دسته → کلید فیلد فرم.
Map<String, String> mapCategoryFieldErrors(List<ApiFieldError> errors) =>
    _mapFieldErrors(errors, <String, String>{
      'name': MenuCategoryField.name.key,
    });

Map<String, String> _mapFieldErrors(
  List<ApiFieldError> errors,
  Map<String, String> known,
) {
  final result = <String, String>{};
  for (final error in errors) {
    final key = known[error.field] ?? menuEditFormErrorKey;
    result.putIfAbsent(key, () => error.message);
  }
  return result;
}

/// همان نگاشت بدون یک کلید؛ اگر کلید نبود همان نگاشت اصلی برمی‌گردد.
Map<String, String> _errorsWithout(Map<String, String> errors, String key) {
  if (!errors.containsKey(key)) {
    return errors;
  }
  return <String, String>{
    for (final entry in errors.entries)
      if (entry.key != key) entry.key: entry.value,
  };
}
