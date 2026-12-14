import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:equatable/equatable.dart';

/// مدل‌های منو برای انتخابگر سفارش دستی (#225) — آینهٔ `MenuResponse` بک‌اند.
///
/// `GET /menu/:id` کل درخت را در یک پاسخ می‌دهد:
/// `{ id, name, slug, categories: [{ id, name, items: [{ id, name, price,
/// available, optionGroups: [{ name, required, options: [{ name, priceDelta }]
/// }] }] }] }`.
///
/// همهٔ `fromJson`ها خالص‌اند و فیلد گمشده را با پیش‌فرض امن می‌خوانند تا بدون
/// شبکه تست شوند. هیچ رشتهٔ فارسی نمایشی اینجا نیست.

/// یک گزینهٔ قابل انتخاب روی آیتم (`ItemOptionDto`).
class MenuOption extends Equatable {
  const MenuOption({required this.name, required this.priceDelta});

  factory MenuOption.fromJson(Map<String, dynamic> json) => MenuOption(
    name: json['name'] as String? ?? '',
    // پول در این پروژه عدد صحیح ریالی است؛ کسر (که DTO می‌پذیرد) بریده
    // می‌شود و جمع نهایی همیشه از سرور می‌آید.
    priceDelta: (json['priceDelta'] as num?)?.toInt() ?? 0,
  );

  final String name;

  /// ریال اضافه‌شده به قیمت پایه؛ سرور هنگام سفارش همین را از گروه ذخیره‌شده
  /// حساب می‌کند و کلاینت هرگز پول نمی‌فرستد.
  final int priceDelta;

  @override
  List<Object?> get props => <Object?>[name, priceDelta];
}

/// یک گروه تک‌انتخابی روی آیتم (`ItemOptionGroupDto`).
///
/// بک‌اند فعلاً فقط `required` را دارد (بدون min/max): گروه اجباری باید
/// **دقیقاً یک** انتخاب داشته باشد و هر گروه حداکثر یک.
class MenuOptionGroup extends Equatable {
  const MenuOptionGroup({
    required this.name,
    required this.required,
    required this.options,
  });

  factory MenuOptionGroup.fromJson(Map<String, dynamic> json) =>
      MenuOptionGroup(
        name: json['name'] as String? ?? '',
        required: json['required'] as bool? ?? false,
        options:
            (json['options'] as List?)
                ?.whereType<Map<String, dynamic>>()
                .map(MenuOption.fromJson)
                .toList(growable: false) ??
            const <MenuOption>[],
      );

  final String name;

  /// `true` = مشتری باید دقیقاً یکی از گزینه‌های این گروه را انتخاب کند.
  final bool required;

  final List<MenuOption> options;

  /// گزینهٔ با همان نام، یا `null` — مقایسه دقیق است، مثل سرور.
  MenuOption? optionNamed(String optionName) {
    for (final option in options) {
      if (option.name == optionName) {
        return option;
      }
    }
    return null;
  }

  @override
  List<Object?> get props => <Object?>[name, required, options];
}

/// یک آیتم منو با گروه‌های گزینه‌اش.
class MenuItem extends Equatable {
  const MenuItem({
    required this.id,
    required this.name,
    required this.price,
    required this.available,
    this.description = '',
    this.image = '',
    this.optionGroups = const <MenuOptionGroup>[],
  });

  factory MenuItem.fromJson(Map<String, dynamic> json) {
    // مثل MenuDetail: بدنهٔ خام یا پوشش {success, data} هر دو خوانده می‌شود
    // تا یک آیتم از هر لایه‌ای بدون دانستن شکل پوشش قابل parse باشد.
    final body = unwrapApiData(json);
    return MenuItem(
      // دادهٔ قدیمی `_id` داشت؛ هر دو یکی‌سان خوانده می‌شوند.
      id: (body['id'] ?? body['_id'])?.toString() ?? '',
      name: body['name'] as String? ?? '',
      description: body['description'] as String? ?? '',
      price: (body['price'] as num?)?.toInt() ?? 0,
      // پرچم غایب «ناموجود» خوانده می‌شود تا انتخابگر آیتمی را که سرور ممکن
      // است رد کند پیشنهاد ندهد.
      available: body['available'] as bool? ?? false,
      image: body['image'] as String? ?? '',
      optionGroups:
          (body['optionGroups'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(MenuOptionGroup.fromJson)
              .toList(growable: false) ??
          const <MenuOptionGroup>[],
    );
  }

  final String id;
  final String name;
  final String description;

  /// ریال، قیمت پایهٔ قبل از گزینه‌ها.
  final int price;
  final bool available;
  final String image;
  final List<MenuOptionGroup> optionGroups;

  @override
  List<Object?> get props => <Object?>[
    id,
    name,
    description,
    price,
    available,
    image,
    optionGroups,
  ];
}

/// یک دستهٔ منو با آیتم‌هایش.
class MenuCategory extends Equatable {
  const MenuCategory({
    required this.id,
    required this.name,
    required this.items,
  });

  factory MenuCategory.fromJson(Map<String, dynamic> json) {
    // مثل MenuDetail/MenuItem: بدنهٔ خام یا پوشش {success, data} هر دو
    // خوانده می‌شود (unwrap فقط وقتی success یک bool واقعی است).
    final body = unwrapApiData(json);
    return MenuCategory(
      id: (body['id'] ?? body['_id'])?.toString() ?? '',
      name: body['name'] as String? ?? '',
      items:
          (body['items'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(MenuItem.fromJson)
              .toList(growable: false) ??
          const <MenuItem>[],
    );
  }

  final String id;
  final String name;
  final List<MenuItem> items;

  @override
  List<Object?> get props => <Object?>[id, name, items];
}

/// یک ردیف فهرست منوها (`GET /menu`) — فقط چیزی که انتخابگر سفارش دستی
/// لازم دارد: شناسه برای گرفتن درخت کامل و نام برای نشان دادن.
class MenuSummary extends Equatable {
  const MenuSummary({
    required this.id,
    required this.name,
    this.slug = '',
    this.categoriesCount = 0,
    this.itemsCount = 0,
  });

  factory MenuSummary.fromJson(Map<String, dynamic> json) {
    // مثل MenuDetail/MenuItem: پوشش {success, data} هم پذیرفته می‌شود.
    final body = unwrapApiData(json);
    return MenuSummary(
      id: (body['id'] ?? body['_id'])?.toString() ?? '',
      name: body['name'] as String? ?? '',
      slug: body['slug'] as String? ?? '',
      categoriesCount: (body['categoriesCount'] as num?)?.toInt() ?? 0,
      itemsCount: (body['itemsCount'] as num?)?.toInt() ?? 0,
    );
  }

  final String id;
  final String name;
  final String slug;
  final int categoriesCount;
  final int itemsCount;

  @override
  List<Object?> get props => <Object?>[
    id,
    name,
    slug,
    categoriesCount,
    itemsCount,
  ];
}

/// یک منوی کامل (`GET /menu/:id`).
class MenuDetail extends Equatable {
  const MenuDetail({
    required this.id,
    required this.name,
    required this.slug,
    required this.categories,
  });

  /// پوشش `{success, data}` هم پذیرفته می‌شود (`unwrapApiData`).
  factory MenuDetail.fromJson(Map<String, dynamic> json) {
    final body = unwrapApiData(json);
    return MenuDetail(
      id: (body['id'] ?? body['_id'])?.toString() ?? '',
      name: body['name'] as String? ?? '',
      slug: body['slug'] as String? ?? '',
      categories:
          (body['categories'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(MenuCategory.fromJson)
              .toList(growable: false) ??
          const <MenuCategory>[],
    );
  }

  final String id;
  final String name;
  final String slug;
  final List<MenuCategory> categories;

  /// همهٔ آیتم‌های همهٔ دسته‌ها، به ترتیب منو.
  List<MenuItem> get items => <MenuItem>[
    for (final category in categories) ...category.items,
  ];

  /// آیتم با همین id، یا `null` اگر در این منو نباشد (بدون حدس).
  MenuItem? itemById(String id) {
    for (final item in items) {
      if (item.id == id) {
        return item;
      }
    }
    return null;
  }

  /// دسته‌ای که آیتم با همین id در آن است، یا `null` — برای نشان دادن
  /// «کجای منو» در جزئیات آیتم بدون درخواست دوم.
  MenuCategory? categoryOfItem(String id) {
    for (final category in categories) {
      for (final item in category.items) {
        if (item.id == id) {
          return category;
        }
      }
    }
    return null;
  }

  @override
  List<Object?> get props => <Object?>[id, name, slug, categories];
}
