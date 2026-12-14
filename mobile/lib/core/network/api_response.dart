// ─────────────────────────────────────────────────────────────────────────────
// پوشش سراسری پاسخ بک‌اند.
//
// همهٔ routeها از `ResponseInterceptor` رد می‌شوند و همیشه همین شکل را دارند
// (`backend/src/common/response/envelope.ts`):
//
//     { "statusCode": 200, "success": true, "message": "…", "data": { } }
//
// statusCode داخل پوشش با کد HTTP واقعی یکی است (برای POST پیش‌فرض 201).
//    برای تشخیص موفقیت/خطا به کد HTTP واقعی (یا success) تکیه کنید.
// ⚠️ data در خطا همیشه null است و در موفقیت هم می‌تواند null باشد (مثل
//    POST /auth/send-otp). پس data را «شاید» فرض کنید، نه «حتماً».
// ─────────────────────────────────────────────────────────────────────────────

/// خطای اعتبارسنجی per-field.
///
/// `field` مسیر نقطه‌دار از ریشهٔ DTO است: `"items.0.qty"` یا `"(body)"`.
/// همان چیزی که `ApiFieldError` در `frontend/src/types/api.ts` تولید می‌کند.
class ApiFieldError {
  const ApiFieldError({
    required this.field,
    required this.code,
    required this.message,
  });

  factory ApiFieldError.fromJson(Map<String, dynamic> json) => ApiFieldError(
    field: json['field'] as String? ?? '',
    code: json['code'] as String? ?? '',
    message: json['message'] as String? ?? '',
  );

  /// نام فیلد، برای نشاندن خطا زیر همان input.
  final String field;

  /// کد ماشین‌خوان. برای نمایش به کاربر **از `message` استفاده کنید** — خودش
  /// از i18n بک‌اند آمده و ترجمه شده است.
  final String code;

  /// متن آمادهٔ نمایش (فارسی، از `backend/src/i18n/fa`).
  final String message;
}

/// فرادادهٔ صفحه‌بندی، وقتی پاسخ `meta` دارد.
class PaginationMeta {
  const PaginationMeta({
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
  });

  factory PaginationMeta.fromJson(Map<String, dynamic> json) => PaginationMeta(
    page: (json['page'] as num?)?.toInt() ?? 0,
    limit: (json['limit'] as num?)?.toInt() ?? 0,
    total: (json['total'] as num?)?.toInt() ?? 0,
    totalPages: (json['totalPages'] as num?)?.toInt() ?? 0,
  );

  final int page;
  final int limit;
  final int total;
  final int totalPages;
}

/// پوشش بک‌اند، تا unmarshal در یک نقطه اتفاق بیفتد.
class ApiResponse<T> {
  const ApiResponse({
    required this.statusCode,
    required this.success,
    required this.message,
    this.data,
    this.meta,
    this.errors,
  });

  /// [decode] فقط وقتی صدا زده می‌شود که `data` غیر `null` باشد — پس در مدل‌ها
  /// `null` را لازم نیست هندل کنید.
  factory ApiResponse.fromJson(
    Map<String, dynamic> json,
    T Function(Object? raw) decode,
  ) {
    final rawData = json['data'];
    final rawMeta = json['meta'];
    final rawErrors = json['errors'];
    return ApiResponse<T>(
      statusCode: (json['statusCode'] as num?)?.toInt() ?? 0,
      success: json['success'] as bool? ?? false,
      message: json['message'] as String? ?? '',
      data: rawData == null ? null : decode(rawData),
      meta: rawMeta is Map<String, dynamic>
          ? PaginationMeta.fromJson(rawMeta)
          : null,
      errors: rawErrors is List
          ? rawErrors
                .whereType<Map<String, dynamic>>()
                .map(ApiFieldError.fromJson)
                .toList(growable: false)
          : null,
    );
  }

  /// کد داخل پوشش، برابر کد HTTP واقعی پاسخ.
  final int statusCode;

  final bool success;

  /// همیشه پر است؛ متن i18n آمادهٔ نمایش.
  final String message;

  /// payload؛ در خطا `null`.
  final T? data;

  final PaginationMeta? meta;

  /// فقط وقتی پر است که خطای اعتبارسنجی per-field داشته باشیم.
  final List<ApiFieldError>? errors;

  /// `data` یا خطای برنامه‌نویسی. برای endpointهایی که بدون `data` بی‌معنی‌اند
  /// (مثل ورود): آنجا `data` همیشه باید باشد.
  T requireData() {
    final value = data;
    if (value == null) {
      throw StateError('ApiResponse.data was null: $message');
    }
    return value;
  }
}

/// تبدیل امن `Object?` به map. `dio` بدنه را `dynamic` برمی‌گرداند و
/// `strict-casts` اجازه نمی‌دهد بی‌صدا از آن عبور کنیم.
Map<String, dynamic> asJsonMap(Object? raw) {
  if (raw is Map<String, dynamic>) {
    return raw;
  }
  if (raw is Map) {
    return raw.map((key, value) => MapEntry(key.toString(), value));
  }
  throw FormatException('expected a JSON object, got ${raw.runtimeType}');
}

/// دادهٔ درونی پوشش، یا همان map وقتی از قبل باز شده است.
///
/// `ApiResponse` معمولاً `{success, data, message}` را قبل از `decode` باز
/// می‌کند؛ مدل‌ها هم همین را می‌پذیرند تا یک بدنهٔ خام (کش‌شده یا مستقیم از
/// Dio) بدون دانستن لایهٔ فعلی قابل parse باشد. فقط وقتی `success` یک bool
/// واقعی است پوشش فرض می‌شود، تا یک payload عادی با کلید `data` اشتباه گرفته
/// نشود.
Map<String, dynamic> unwrapApiData(Map<String, dynamic> json) {
  if (json['success'] is bool) {
    final data = json['data'];
    if (data is Map) {
      return asJsonMap(data);
    }
  }
  return json;
}
