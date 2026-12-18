import 'package:dio/dio.dart';

import 'package:avyd_mobile/core/network/api_response.dart';

/// دستهٔ خطا — برای تصمیم UI و برای انتخاب متن ترجمه‌شده.
///
/// عمداً **هیچ متن فارسی‌ای اینجا نیست**: پیام نمایشی از
/// `AppLocalizations` می‌آید (نگاشت در `lib/app/l10n_ext.dart`) و متن سرور در
/// `ApiFailure.serverMessage` می‌ماند. دلیل: رشتهٔ فارسی داخل `core/` یعنی متنِ
/// غیرقابل ترجمه، و پروژهٔ وب هم i18n دارد ولی UI‌اش hardcode است (issue #37) —
/// اپ نباید همان بدهی را به ارث ببرد.
enum FailureKind {
  /// قطع اینترنت، DNS، یا سرور در دسترس نیست.
  offline,

  /// تایم‌اوت اتصال یا پاسخ.
  timeout,

  /// ۴۰۱ — نشست تمام شده یا هرگز نبوده.
  unauthorized,

  /// ۴۲۹ — سقف نرخ. برای OTP و refresh حیاتی است.
  throttled,

  /// ۴xx دیگر: اعتبارسنجی، ۴۰۰، ۴۰۴.
  invalidRequest,

  /// ۵xx.
  server,

  /// درخواست لغو شد (صفحه ترک شد یا اپ رفت پس‌زمینه).
  cancelled,

  /// طبقه‌بندی‌نشده.
  unknown,
}

/// خطای نرمال‌شدهٔ اپ.
///
/// `ApiFailure` تنها چیزی است که لایهٔ feature باید catch کند — نه
/// `DioException`. یعنی تست‌ها و UI به شبکه وابسته نیستند.
class ApiFailure implements Exception {
  const ApiFailure({
    required this.kind,
    this.serverMessage,
    this.fieldErrors = const <ApiFieldError>[],
    this.statusCode,
  });

  factory ApiFailure.fromDioException(DioException error) =>
      ApiFailure.from(statusCode: error.response?.statusCode, body: error.response?.data, transport: error.type);

  /// سازندهٔ بدون وابستگی به Dio، تا تست‌های pure بتوانند خطا بسازند بدون اینکه
  /// `DioException` واقعی بسازند.
  factory ApiFailure.from({
    required int? statusCode,
    required Object? body,
    required DioExceptionType transport,
    FailureKind fallbackKind = FailureKind.unknown,
  }) {
    final envelope = body is Map ? asJsonMap(body) : null;
    final serverMessage = envelope?['message'] as String?;
    final rawErrors = envelope?['errors'];
    final fieldErrors = rawErrors is List
        ? rawErrors
              .whereType<Map<String, dynamic>>()
              .map(ApiFieldError.fromJson)
              .toList(growable: false)
        : const <ApiFieldError>[];

    return ApiFailure(
      kind: switch (statusCode ?? 0) {
        401 => FailureKind.unauthorized,
        429 => FailureKind.throttled,
        >= 400 && < 500 => FailureKind.invalidRequest,
        >= 500 => FailureKind.server,
        _ => switch (transport) {
          DioExceptionType.connectionTimeout ||
          DioExceptionType.sendTimeout ||
          DioExceptionType.receiveTimeout => FailureKind.timeout,
          DioExceptionType.connectionError ||
          DioExceptionType.badCertificate => FailureKind.offline,
          DioExceptionType.cancel => FailureKind.cancelled,
          DioExceptionType.badResponse || DioExceptionType.unknown => fallbackKind,
          DioExceptionType.transformTimeout => FailureKind.timeout,
        },
      },
      serverMessage: serverMessage,
      fieldErrors: fieldErrors,
      statusCode: statusCode,
    );
  }

  /// هر خطای غیرشبکه‌ایِ سطح پاسخ (بدنهٔ نامنتظر، decode شکست‌خورده،
  /// `requireData` خالی) را به ApiFailure قابل نمایش تبدیل می‌کند.
  ///
  /// اگر [error] خودش ApiFailure باشد دست‌نخورده برمی‌گردد تا ApiFailureای که
  /// decode انداخته دوباره بسته‌بندی نشود. [statusCode] کد HTTP واقعی است، وقتی
  /// پاسخی رسیده باشد.
  factory ApiFailure.fromUnexpected(Object error, {int? statusCode}) =>
      error is ApiFailure
      ? error
      : ApiFailure(kind: FailureKind.unknown, statusCode: statusCode);

  final FailureKind kind;

  /// پیام آماده از بک‌اند (i18n فارسی). اگر نبود، UI از روی [kind] ترجمه می‌کند.
  final String? serverMessage;

  /// خطاهای اعتبارسنجی per-field، برای نشاندن زیر inputها.
  final List<ApiFieldError> fieldErrors;

  /// کد HTTP واقعی — نه کد داخل پوشش (که همیشه 200 است).
  final int? statusCode;

  /// آیا یعنی «باید به صفحهٔ ورود برگردیم»؟
  bool get isUnauthorized => kind == FailureKind.unauthorized;

  /// اولین پیام مربوط به یک فیلد مشخص، برای متن زیر input.
  String? messageForField(String field) {
    for (final error in fieldErrors) {
      if (error.field == field) {
        return error.message;
      }
    }
    return null;
  }

  @override
  String toString() =>
      'ApiFailure($kind, status: $statusCode, serverMessage: $serverMessage)';
}
