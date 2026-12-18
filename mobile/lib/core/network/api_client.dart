import 'dart:async';
import 'dart:io';

import 'package:avyd_mobile/core/config/app_config.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:avyd_mobile/core/network/single_flight.dart';
import 'package:avyd_mobile/core/storage/cookie_migration.dart';
import 'package:avyd_mobile/core/storage/flutter_secure_store.dart';
import 'package:avyd_mobile/core/storage/secure_cookie_storage.dart';
import 'package:avyd_mobile/core/storage/secure_store.dart';
import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:dio_cookie_manager/dio_cookie_manager.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

/// تنها کلاینت HTTP اپ — هم‌نقش `frontend/src/libs/axios.ts`.
///
/// در `main()` با `overrideWithValue` مقدار می‌گیرد، چون ساختنش async است
/// (به مسیر ذخیره‌سازی نیاز دارد).
final apiClientProvider = Provider<ApiClient>(
  (ref) => throw UnimplementedError('apiClientProvider must be overridden in main()'),
);

/// کلاینت HTTP مبتنی بر dio + ظرف کوکی.
///
/// چرا کوکی و نه Bearer: بک‌اند توکن‌ها را **فقط** در کوکی `httpOnly`
/// می‌فرستد (`backend/src/auth/auth.controller.ts`) و `POST /auth/refresh`
/// اصلاً توکن را از بدنه یا هدر نمی‌خواند — فقط از کوکی
/// (`auth.controller.ts:89-94`). پس کلاینت بومی بدون ظرف کوکی نمی‌تواند
/// نشست را تمدید کند. طرح جایگزین (تغییر بک‌اند) در
/// [`docs/09-mobile/auth-and-api.md`](../../../docs/09-mobile/auth-and-api.md).
class ApiClient {
  ApiClient._(this._dio, this._cookieJar, this._config);

  /// فقط برای تست: کلاینت روی `Dio` تزریق‌شده و ظرف کوکی در حافظه.
  ///
  /// `open()` به `path_provider` نیاز دارد و در `flutter test` قابل اجرا نیست؛
  /// تست‌ها آداپتر جعلی Dio می‌دهند و اینجا هیچ اینترسپتوری ساخته نمی‌شود.
  factory ApiClient.forTest(Dio dio, {CookieJar? cookieJar}) =>
      ApiClient._(dio, cookieJar ?? CookieJar(), AppConfig.fromEnvironment());

  /// راه‌اندازی: ظرف کوکی امن + دو اینترسپتور.
  ///
  /// [secureStore] در `main()` با شناسهٔ دستگاه شریک است؛ اگر داده نشود یک
  /// انبار امن تازه ساخته می‌شود.
  static Future<ApiClient> open({
    AppConfig? config,
    SecureKeyValueStore? secureStore,
  }) async {
    final effective = config ?? AppConfig.fromEnvironment();
    final store =
        secureStore ?? const FlutterSecureKeyValueStore(FlutterSecureStorage());
    final supportDir = await getApplicationSupportDirectory();

    // issue #224: کوکی‌های نشست (توکن httpOnly) در انبار امن دستگاه می‌مانند،
    // نه فایل متن‌ساده. نسخهٔ قدیمی کوکی‌ها را در `avyd_cookies` (FileStorage)
    // می‌نوشت؛ یک‌بار منتقل و پاک می‌شود تا کاربر بعد از آپدیت بیرون نیفتد.
    await CookieStoreMigrator(
      secure: store,
      legacy: FileLegacyCookieStore(
        Directory('${supportDir.path}${Platform.pathSeparator}avyd_cookies'),
      ),
    ).run();

    // `ignoreExpires: true` عمداً همان قبلی است: عمر کوکی را سرور تعیین
    // می‌کند و ۴۰۱/refresh مسیر واقعی تمدید است.
    final cookieJar = PersistCookieJar(
      ignoreExpires: true,
      storage: SecureCookieStorage(store),
    );

    final dio = Dio(
      BaseOptions(
        baseUrl: effective.apiBaseUrl,
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 30),
        sendTimeout: const Duration(seconds: 30),
        responseType: ResponseType.json,
        headers: <String, dynamic>{
          'Accept': 'application/json',
          // بک‌اند با این هدر زبان پاسخ را انتخاب می‌کند؛ وب همیشه `fa`
          // می‌فرستد (`frontend/src/libs/api-language.ts`) و اپ هم همان کار.
          'Accept-Language': effective.apiLanguage,
        },
      ),
    );

    final client = ApiClient._(dio, cookieJar, effective);

    // ترتیب مهم است: CookieManager باید **قبل** از AuthInterceptor باشد تا
    // درخواست refresh هم کوکی `refreshToken` را همراه داشته باشد.
    dio.interceptors.add(CookieManager(cookieJar));
    dio.interceptors.add(
      AuthInterceptor(
        dio,
        clearCookies: client.clearCookies,
        onSessionExpired: () => client.onSessionExpired?.call(),
      ),
    );

    return client;
  }

  final Dio _dio;
  final CookieJar _cookieJar;
  final AppConfig _config;

  /// توسط `SessionController` پر می‌شود. صدا زدنش یعنی نشست برای همیشه تمام
  /// شده و UI باید به صفحهٔ ورود برود.
  void Function()? onSessionExpired;

  AppConfig get config => _config;

  Future<ApiResponse<T>> get<T>(
    String path, {
    T Function(Object? raw)? decode,
    Map<String, String>? query,
  }) => _send<T>(() => _dio.get<Object?>(path, queryParameters: query), decode);

  Future<ApiResponse<T>> post<T>(
    String path, {
    Object? body,
    T Function(Object? raw)? decode,
    Duration? receiveTimeout,
  }) => _send<T>(
    () => _dio.post<Object?>(
      path,
      data: body,
      options: receiveTimeout == null
          ? null
          : Options(receiveTimeout: receiveTimeout),
    ),
    decode,
  );

  /// کلید `Options.extra` برای فیلدهای بدنهٔ multipart.
  ///
  /// `FormData` یک‌بارمصرف است: `finalize` فقط یک‌بار جواب می‌دهد. وقتی
  /// [AuthInterceptor] درخواست را بعد از refresh دوباره می‌فرستد، بدنه باید از
  /// روی همین نگاشت دوباره ساخته شود، وگرنه اولین نوشتن بعد از انقضای توکن
  /// با اینکه refresh موفق شده بود شکست می‌خورد.
  static const String multipartFieldsKey = 'avyd.multipartFields';

  /// POST با بدنهٔ `multipart/form-data` از یک نگاشت فیلد تخت.
  ///
  /// کلیدها مسیر براکتی‌اند (`optionGroups[0].name`) و از
  /// `flattenMultipart` می‌آیند؛ اینجا فقط تبدیل به `FormData` است تا
  /// repositoryها به Dio وابسته نشوند و `api_client.dart` تنها جای ساخت
  /// اشیای Dio بماند (`mobile/AGENTS.md` §۱).
  ///
  /// [fields] در `Options.extra` هم می‌رود تا تکرار بعد از ۴۰۱ بدنهٔ تازه
  /// بسازد ([multipartFieldsKey]).
  Future<ApiResponse<T>> postMultipart<T>(
    String path, {
    required Map<String, String> fields,
    T Function(Object? raw)? decode,
  }) => _send<T>(
    () => _dio.post<Object?>(
      path,
      data: FormData.fromMap(fields),
      options: Options(
        extra: <String, dynamic>{multipartFieldsKey: fields},
      ),
    ),
    decode,
  );

  /// تنها متد حذف اپ. مثل `post` هیچ بدنه‌ای ندارد؛ قرارداد مسیر بک‌اند هم
  /// `DELETE /:id` است و نه `PUT`/`PATCH` (`docs/05-api/endpoints.md`).
  Future<ApiResponse<T>> delete<T>(
    String path, {
    T Function(Object? raw)? decode,
  }) => _send<T>(() => _dio.delete<Object?>(path), decode);

  /// پاک کردن کوکی‌ها — بعد از logout یا ۴۰۱.
  Future<void> clearCookies() => _cookieJar.deleteAll();

  Future<ApiResponse<T>> _send<T>(
    Future<Response<Object?>> Function() call,
    T Function(Object? raw)? decode,
  ) async {
    final Response<Object?> response;
    try {
      response = await call();
    } on DioException catch (error) {
      throw ApiFailure.fromDioException(error);
    }
    // فقط سطح تجزیهٔ پاسخ اینجا مهار می‌شود: بدنهٔ نامنتظر یا decode شکست‌خورده
    // باید ApiFailure بدهد، نه FormatException/TypeError خامی که کنترلرها را
    // از catch رد کند و پرچم busy/loading را برای همیشه روشن بگذارد.
    try {
      final body = response.data;
      if (body is! Map) {
        throw FormatException('expected a JSON object, got ${body.runtimeType}');
      }
      return ApiResponse<T>.fromJson(
        asJsonMap(body),
        decode ?? _passthrough<T>,
      );
    } on ApiFailure {
      rethrow;
    } on Object catch (error) {
      throw ApiFailure.fromUnexpected(error, statusCode: response.statusCode);
    }
  }

  static T _passthrough<T>(Object? raw) => raw as T;
}

/// تمدید نشست با یک درخواست، بعد از اولین ۴۰۱.
///
/// قواعدی که از رفتار واقعی بک‌اند می‌آیند، نه از سلیقه:
///
/// 1. **سقف `POST /auth/refresh` یک درخواست در دقیقه است.** اگر ده درخواست هم‌زمان
///    ۴۰۱ بگیرند، ده refresh می‌زود و هشت تایش ۴۲۹ می‌خورند و کاربر را می‌بینند.
///    پس همهٔ آن‌ها **یک** refresh مشترک (`_refreshing`) را await می‌کنند و بعد
///    درخواست خودشان را یک‌بار تکرار می‌کنند.
/// 2. **فقط یک تکرار.** `retried` روی `RequestOptions.extra` علامت می‌زند؛
///    اگر درخواست تکراری هم ۴۰۱ گرفت، زنجیره متوقف می‌شود و **نشست بسته
///    می‌شود** (issue #387) — توکن تازه هم پذیرفته نشد، پس تمدید بی‌فایده است.
/// 3. **مسیرهای auth (و خود refresh) هرگز retry نمی‌شوند** — ۴۰۱ آن‌ها پاسخ
///    است، نه نشست کهنه (`Endpoints.authEndpoints`).
/// 4. **این الگو کپیِ عیناً `libs/axios.ts` است** (`refreshPromise` + `_retry`).
class AuthInterceptor extends InterceptorsWrapper {
  AuthInterceptor(
    this._dio, {
    required this.clearCookies,
    required this.onSessionExpired,
  });

  final Dio _dio;

  /// پاک کردن کوکی‌ها هنگام انقضای واقعی نشست. اگر شکست بخورد نادیده گرفته
  /// می‌شود تا تکمیل‌شدن handler قربانی خطای I/O نشود.
  final Future<void> Function() clearCookies;

  final void Function() onSessionExpired;

  /// کلید علامت تکرار روی درخواست. با یک نام‌گذاری مشخص تا با کلیدهای دیگر
  /// قاطی نشود.
  static const String retriedKey = 'avyd.retried';

  final _refreshing = SingleFlight<void>();

  /// شمارهٔ موج refresh.
  ///
  /// همهٔ ۴۰۱های هم‌زمان به **یک** refresh مشترک می‌پیوندند، پس یک موج مشترک
  /// دارند؛ اعلام انقضای نشست هم حداکثر یک‌بار در هر موج انجام می‌شود. موج بعدی
  /// (نشست تازه یا ۴۰۱ دیرتر) شمارهٔ تازه می‌گیرد و می‌تواند دوباره اعلام کند.
  int _refreshWave = 0;

  /// آخرین موجی که انقضای نشست برایش اعلام شده است.
  int _expiredWave = 0;

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) {
    final request = err.requestOptions;

    // تصمیم خالص — قابل تست بدون Dio. جزئیات در shouldRetryAfter401.
    if (!shouldRetryAfter401(
      statusCode: err.response?.statusCode,
      path: request.path,
      extra: request.extra,
    )) {
      handler.next(err);
      return;
    }

    request.extra[retriedKey] = true;
    unawaited(_recoverAfterRefresh(request, err, handler));
  }

  /// پس از ۴۰۱: یک refresh مشترک، بعد یک‌بار تکرار — و در **هر** حالت
  /// `handler` تکمیل می‌شود؛ درخواست اصلی هرگز معلق نمی‌ماند.
  Future<void> _recoverAfterRefresh(
    RequestOptions request,
    DioException original,
    ErrorInterceptorHandler handler,
  ) async {
    final wave = _joinRefreshWave();
    try {
      await _refreshing.run(_refresh);
    } on DioException catch (error) {
      final expired = isSessionExpiredStatus(error.response?.statusCode);
      if (expired) {
        await _endSessionOnce(wave);
      }
      // انقضای واقعی ⇒ خطای اصلی؛ خطای گذرا (۴۲۹/تایم‌اوت/۵xx) ⇒ همان خطای
      // refresh، تا UI «کمی بعد تلاش کن» نشان دهد و کاربر بیرون نیفتد.
      handler.next(expired ? original : error);
      return;
    } on Object {
      handler.next(original);
      return;
    }

    try {
      _rebuildMultipartBody(request);
      handler.resolve(await _dio.fetch<Object?>(request));
    } on DioException catch (error) {
      // refresh موفق بود ولی تکرار هم ۴۰۱ گرفت: توکن تازه هم پذیرفته نشد، پس
      // نشست واقعاً مرده است (issue #387). فقط ۴۰۱ این معنا را دارد؛ ۴۰۳ یعنی
      // «دسترسی ندارد»، نه «وارد نیست».
      if (error.response?.statusCode == 401) {
        await _endSessionOnce(wave);
      }
      handler.next(error);
    } on Object {
      handler.next(original);
    }
  }

  /// شمارهٔ موج refresh فعلی؛ اگر پروازی در جریان نباشد، موج تازه‌ای می‌شمارد.
  ///
  /// بین این بررسی و `run` در [_recoverAfterRefresh] هیچ `await` نیست، پس دو
  /// ۴۰۱ هم‌زمان نمی‌توانند دو موج بسازند.
  int _joinRefreshWave() {
    if (!_refreshing.isRunning) {
      _refreshWave += 1;
    }
    return _refreshWave;
  }

  /// بستن نشست، حداکثر یک‌بار در هر موج refresh.
  ///
  /// ۴۰۱های هم‌زمان (چه refresh شکست خورده باشد چه تکرارِ بعد از refresh موفق
  /// هم ۴۰۱ بگیرد) همگی یک موج‌اند و فقط اولی کوکی‌ها را پاک می‌کند و
  /// `onSessionExpired` را صدا می‌زند؛ `SessionController` هم همین را انتظار دارد.
  Future<void> _endSessionOnce(int wave) async {
    if (_expiredWave == wave) {
      return;
    }
    _expiredWave = wave;
    try {
      await clearCookies();
    } on Object {
      // پاک‌شدن کوکی شکست خورد؛ نشست با این حال منقضی اعلام می‌شود.
    }
    onSessionExpired();
  }

  /// `POST /auth/refresh` خالی.
  ///
  /// مسیر refresh یکی از [Endpoints.authEndpoints] است، پس خودش هرگز
  /// refresh/تکرار نمی‌شود؛ خطایش در [_recoverAfterRefresh] تصمیم‌گیری می‌شود.
  Future<void> _refresh() => _dio.post<Object?>(Endpoints.refresh);

  /// بدنهٔ multipart را قبل از تکرار دوباره می‌سازد.
  ///
  /// `FormData` یک‌بارمصرف است و اولین دیسپچ آن را finalize می‌کند؛ تکرار با
  /// همان نمونه در `fetch` خطای «already finalized» می‌دهد. فیلدهای اصلی در
  /// `Options.extra` ([ApiClient.multipartFieldsKey]) آمده‌اند، پس بدنهٔ تازه
  /// دقیقاً همان چیزی است که اول فرستادیم.
  static void _rebuildMultipartBody(RequestOptions request) {
    if (request.data is! FormData) {
      return;
    }
    final fields = request.extra[ApiClient.multipartFieldsKey];
    if (fields is! Map<String, String>) {
      return;
    }
    request.data = FormData.fromMap(fields);
  }

  /// آیا این کد وضعیت یعنی **انقضای واقعی نشست**؟
  ///
  /// فقط ۴۰۱ و ۴۰۳. ۴۲۹/تایم‌اوت/۵xx/شبکه گذرا هستند و نباید logout کنند.
  static bool isSessionExpiredStatus(int? statusCode) =>
      statusCode == 401 || statusCode == 403;

  /// آیا این پاسخ ۴۰۱ باید منجر به **یک** refresh و **یک** تکرار شود؟
  ///
  /// **تابع خالص** — قواعد الگوی وب (`libs/axios.ts`، `shouldAttemptRefresh`):
  ///
  /// 1. فقط خطأ ۴۰۱.
  /// 2. مسیرهای auth ([Endpoints.authEndpoints]: ورود، OTP، check-phone و خود
  ///    refresh) هرگز retry نمی‌شوند؛ ۴۰۱ آن‌ها همان پاسخ است (رمز/کد اشتباه)
  ///    و refresh فقط سهمیه می‌سوزاند یا نشست را بیهوده می‌بندد.
  /// 3. هر درخواست فقط یک تکرار.
  /// 4. کلید `retriedKey` از آرگومان `extra` خوانده می‌شود.
  /// 5. در غیر این صورت refresh و یک تکرار مجاز است.
  ///
  /// تست: `test/core/network/auth_interceptor_policy_test.dart` تصمیم را
  /// جدا از Dio می‌سنجد و `auth_interceptor_refresh_test.dart` رفتار کامل
  /// اینترسپتور را با آداپتر جعلی.
  static bool shouldRetryAfter401({
    required int? statusCode,
    required String path,
    required Map<String, dynamic> extra,
  }) {
    if (statusCode != 401) {
      return false;
    }
    if (Endpoints.authEndpoints.contains(path)) {
      return false;
    }
    if (extra[retriedKey] == true) {
      return false;
    }
    return true;
  }
}

/// ظرف کوکی قدیمی روی فایل متن‌ساده.
///
/// چیدمان از خود `cookie_jar` می‌آید، نه از حدس: `FileStorage.init` مسیر را
/// `<dir>/ie<ignoreExpires?1:0>_ps<persistSession?1:0>/` می‌سازد
/// (`cookie_jar-4.0.9/lib/src/file_storage.dart`) و کلید هر ورودی دقیقاً نام
/// فایل است. ظرف قبلی اپ `PersistCookieJar(ignoreExpires: true)` با
/// `persistSession` پیش‌فرض (`true`) بود، پس `ie1_ps1`.
///
/// این کلاس فقط خواندن/حذف می‌کند؛ تصمیم مهاجرت در
/// `core/storage/cookie_migration.dart` خالص و تست‌شده است. `dart:io` فقط در
/// همین فایل از `core/` مجاز است (mobile/AGENTS.md §۱).
class FileLegacyCookieStore implements LegacyCookieStore {
  FileLegacyCookieStore(this._root);

  /// پوشهٔ `avyd_cookies`؛ نه خودِ زیرپوشهٔ `ie1_ps1`.
  final Directory _root;

  Directory get _cookiesDir =>
      Directory('${_root.path}${Platform.pathSeparator}ie1_ps1');

  @override
  Future<Map<String, String>> readAll() async {
    if (!await _cookiesDir.exists()) {
      return const <String, String>{};
    }
    final entries = <String, String>{};
    await for (final entity in _cookiesDir.list(followLinks: false)) {
      if (entity is! File) {
        continue;
      }
      final name = entity.uri.pathSegments.last;
      try {
        entries[name] = await entity.readAsString();
      } on Object {
        // فایل خراب/غیرقابل‌خواندن: نادیده گرفته می‌شود و در پایان با کل پوشه
        // پاک می‌شود؛ ماندن توکن در متن ساده بدتر از از دست رفتن نشست است.
      }
    }
    return entries;
  }

  @override
  Future<void> deleteAll() async {
    if (await _root.exists()) {
      await _root.delete(recursive: true);
    }
  }
}
