import 'dart:async';
import 'dart:typed_data';

import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

/// آداپتر جعلی — هیچ شبکهٔ واقعی و هیچ `path_provider`ای در کار نیست.
class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) => handler(options);

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(String body, int statusCode) => ResponseBody.fromString(
  body,
  statusCode,
  headers: <String, List<String>>{
    Headers.contentTypeHeader: <String>[Headers.jsonContentType],
  },
);

class _Harness {
  _Harness(this.adapter) {
    dio = Dio(BaseOptions(baseUrl: 'http://test.local'));
    dio.httpClientAdapter = adapter;
    dio.interceptors.add(
      AuthInterceptor(
        dio,
        clearCookies: () async => clears += 1,
        onSessionExpired: () => expiries += 1,
      ),
    );
  }

  final _FakeAdapter adapter;
  late final Dio dio;
  int clears = 0;
  int expiries = 0;

  Future<Response<Object?>> get(String path) =>
      dio.get<Object?>(path).timeout(const Duration(seconds: 2));

  Future<Response<Object?>> post(String path) =>
      dio.post<Object?>(path).timeout(const Duration(seconds: 2));
}

/// درخواست اصلی ۴۰۱ است؛ refresh با [refreshStatus] پاسخ می‌دهد.
Future<ResponseBody> _failRefresh(
  RequestOptions options,
  int refreshStatus,
) async {
  if (options.path == Endpoints.refresh) {
    return _json('{"message":"refresh failed"}', refreshStatus);
  }
  return _json('{"message":"expired"}', 401);
}

void main() {
  group('AuthInterceptor — شکست refresh درخواست اصلی را معلق نمی‌گذارد', () {
    test('refresh ۴۰۱ ⇒ reject + یک‌بار پاک‌کردن کوکی و بستن نشست', () async {
      final harness = _Harness(
        _FakeAdapter(
          (options) async => _json('{"message":"expired"}', 401),
        ),
      );

      await expectLater(
        harness.get('/orders'),
        throwsA(
          isA<DioException>().having(
            (error) => error.response?.statusCode,
            'statusCode',
            401,
          ),
        ),
      );

      expect(harness.clears, 1);
      expect(harness.expiries, 1);
    });

    test('refresh ۴۰۳ هم انقضای واقعی است', () async {
      final harness = _Harness(
        _FakeAdapter((options) => _failRefresh(options, 403)),
      );

      await expectLater(harness.get('/orders'), throwsA(isA<DioException>()));

      expect(harness.clears, 1);
      expect(harness.expiries, 1);
    });

    test('refresh ۴۲۹ ⇒ reject با همان ۴۲۹ و بدون logout', () async {
      final harness = _Harness(
        _FakeAdapter((options) => _failRefresh(options, 429)),
      );

      await expectLater(
        harness.get('/orders'),
        throwsA(
          isA<DioException>().having(
            (error) => error.response?.statusCode,
            'statusCode',
            429,
          ),
        ),
      );

      expect(harness.clears, 0);
      expect(harness.expiries, 0);
    });

    test('تایم‌اوت refresh ⇒ reject و بدون logout', () async {
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            throw DioException(
              requestOptions: options,
              type: DioExceptionType.receiveTimeout,
            );
          }
          return _json('{"message":"expired"}', 401);
        }),
      );

      await expectLater(
        harness.get('/orders'),
        throwsA(
          isA<DioException>().having(
            (error) => error.type,
            'type',
            DioExceptionType.receiveTimeout,
          ),
        ),
      );

      expect(harness.clears, 0);
      expect(harness.expiries, 0);
    });

    test('refresh ۵۰۰ ⇒ reject و بدون logout', () async {
      final harness = _Harness(
        _FakeAdapter((options) => _failRefresh(options, 500)),
      );

      await expectLater(
        harness.get('/orders'),
        throwsA(
          isA<DioException>().having(
            (error) => error.response?.statusCode,
            'statusCode',
            500,
          ),
        ),
      );

      expect(harness.clears, 0);
      expect(harness.expiries, 0);
    });

    test('refresh ۲۰۰ + تکرار ۲۰۰ ⇒ resolve با دادهٔ اصلی', () async {
      var ordersCalls = 0;
      var refreshCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            refreshCalls += 1;
            return _json('{"ok":true}', 200);
          }
          ordersCalls += 1;
          if (ordersCalls == 1) {
            return _json('{"message":"expired"}', 401);
          }
          return _json('{"ok":true}', 200);
        }),
      );

      final response = await harness.get('/orders');

      expect(response.data, <String, Object?>{'ok': true});
      expect(ordersCalls, 2);
      expect(refreshCalls, 1, reason: 'فقط یک refresh برای یک ۴۰۱');
      expect(harness.clears, 0);
      expect(harness.expiries, 0);
    });

    test('بدنهٔ multipart بعد از ۴۰۱ → refresh → تکرار دوباره ساخته می‌شود', () async {
      // FormData یک‌بارمصرف است؛ بدون بازسازی، دیسپچ دوم در fetch
      // «already finalized» می‌شکند حتی اگر refresh موفق شده باشد.
      const fields = <String, String>{
        'categoryId': 'cat-1',
        'name': 'چای',
        'price': '50000',
        'available': 'true',
      };
      var itemCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            return _json('{"ok":true}', 200);
          }
          itemCalls += 1;
          if (itemCalls == 1) {
            return _json('{"message":"expired"}', 401);
          }
          final data = options.data;
          expect(data, isA<FormData>());
          expect(<String, String>{
            for (final field in (data as FormData).fields)
              field.key: field.value,
          }, fields);
          return _json(
            '{"success":true,"message":"ok","statusCode":200,'
            '"data":{"id":"menu-1"}}',
            200,
          );
        }),
      );
      final client = ApiClient.forTest(harness.dio);

      final response = await client
          .postMultipart<Map<String, dynamic>>(
            '/item/create',
            fields: fields,
            decode: (raw) => raw as Map<String, dynamic>,
          )
          .timeout(const Duration(seconds: 2));

      expect(response.success, isTrue);
      expect(itemCalls, 2, reason: 'یک نوشتن، یک تکرار بعد از refresh');
    });
  });

  group('AuthInterceptor — ۴۰۱ بعد از refresh موفق (issue #387)', () {
    test('تکرار هم ۴۰۱ ⇒ یک‌بار پاک‌کردن کوکی و بستن نشست', () async {
      var refreshCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            refreshCalls += 1;
            return _json('{"ok":true}', 200);
          }
          return _json('{"message":"expired"}', 401);
        }),
      );

      await expectLater(
        harness.get('/orders'),
        throwsA(
          isA<DioException>().having(
            (error) => error.response?.statusCode,
            'statusCode',
            401,
          ),
        ),
      );

      expect(refreshCalls, 1, reason: 'تکرار ۴۰۱ نباید refresh دوم بزند');
      expect(harness.clears, 1);
      expect(harness.expiries, 1);
    });

    test('دو ۴۰۱ هم‌زمان که تکرارشان هم ۴۰۱ است ⇒ یک‌بار', () async {
      // دروازهٔ refresh تضمین می‌کند هر دو درخواست قبل از پاسخ refresh به ۴۰۱
      // برسند و واقعاً یک refresh مشترک داشته باشند.
      final refreshGate = Completer<void>();
      var ordersCalls = 0;
      var refreshCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            refreshCalls += 1;
            await refreshGate.future;
            return _json('{"ok":true}', 200);
          }
          ordersCalls += 1;
          if (ordersCalls == 2 && !refreshGate.isCompleted) {
            refreshGate.complete();
          }
          return _json('{"message":"expired"}', 401);
        }),
      );

      final first = expectLater(
        harness.get('/orders'),
        throwsA(isA<DioException>()),
      );
      final second = expectLater(
        harness.get('/orders'),
        throwsA(isA<DioException>()),
      );
      await Future.wait(<Future<void>>[first, second]);

      expect(refreshCalls, 1, reason: 'همهٔ ۴۰۱ها یک refresh مشترک دارند');
      expect(harness.clears, 1);
      expect(harness.expiries, 1, reason: 'یک موج = یک اعلام انقضا');
    });

    test('دو ۴۰۱ هم‌زمان و refresh هم ۴۰۱ ⇒ یک‌بار', () async {
      final refreshGate = Completer<void>();
      var ordersCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            await refreshGate.future;
            return _json('{"message":"expired"}', 401);
          }
          ordersCalls += 1;
          if (ordersCalls == 2 && !refreshGate.isCompleted) {
            refreshGate.complete();
          }
          return _json('{"message":"expired"}', 401);
        }),
      );

      final first = expectLater(
        harness.get('/orders'),
        throwsA(isA<DioException>()),
      );
      final second = expectLater(
        harness.get('/orders'),
        throwsA(isA<DioException>()),
      );
      await Future.wait(<Future<void>>[first, second]);

      expect(harness.clears, 1);
      expect(harness.expiries, 1);
    });

    test('دو ۴۰۱ هم‌زمان + refresh موفق ⇒ یک refresh و هر دو با دادهٔ تازه resolve می‌شوند', () async {
      // دروازه تضمین می‌کند هر دو درخواست قبل از پاسخ refresh به ۴۰۱ برسند.
      final refreshGate = Completer<void>();
      var ordersCalls = 0;
      var refreshCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            refreshCalls += 1;
            await refreshGate.future;
            return _json('{"ok":true}', 200);
          }
          ordersCalls += 1;
          if (ordersCalls <= 2) {
            if (ordersCalls == 2 && !refreshGate.isCompleted) {
              refreshGate.complete();
            }
            return _json('{"message":"expired"}', 401);
          }
          return _json('{"ok":true,"attempt":$ordersCalls}', 200);
        }),
      );

      final responses = await Future.wait(<Future<Response<Object?>>>[
        harness.get('/orders'),
        harness.get('/orders'),
      ]);

      expect(refreshCalls, 1, reason: 'همهٔ ۴۰۱ها یک refresh مشترک دارند');
      expect(ordersCalls, 4, reason: 'دو درخواست اصلی + دو تکرار');
      expect(
        responses.map((response) => response.statusCode),
        <int>[200, 200],
        reason: 'تکرار هر دو درخواست بعد از refresh موفق باید resolve شود',
      );
      expect(harness.clears, 0);
      expect(harness.expiries, 0);
    });

    test('دو ۴۰۱ هم‌زمان: تکرار یکی ۴۰۱ و دیگری ۲۰۰ ⇒ یک refresh، یک پایان نشست، بدون معلق ماندن', () async {
      // تکرارِ ۴۰۱ نباید refresh دوم بزند، و موفقیت هم‌موجش نباید بلوکه شود.
      final refreshGate = Completer<void>();
      var ordersCalls = 0;
      var refreshCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            refreshCalls += 1;
            await refreshGate.future;
            return _json('{"ok":true}', 200);
          }
          ordersCalls += 1;
          if (ordersCalls <= 2) {
            if (ordersCalls == 2 && !refreshGate.isCompleted) {
              refreshGate.complete();
            }
            return _json('{"message":"expired"}', 401);
          }
          // تکرارها: اولی موفق، دومی هم ۴۰۱.
          return ordersCalls == 3
              ? _json('{"ok":true}', 200)
              : _json('{"message":"expired"}', 401);
        }),
      );

      Future<Object?> settle(Future<Response<Object?>> future) => future
          .then<Object?>((response) => response)
          .catchError((Object error) => error);

      final results = await Future.wait(<Future<Object?>>[
        settle(harness.get('/orders')),
        settle(harness.get('/orders')),
      ]);

      expect(refreshCalls, 1, reason: 'تکرارِ ۴۰۱ نباید refresh دوم بزند');
      expect(
        results.whereType<Response<Object?>>(),
        hasLength(1),
        reason: 'درخواست موفق هم‌موج نباید معلق بماند',
      );
      expect(
        results.whereType<DioException>().single.response?.statusCode,
        401,
      );
      expect(harness.clears, 1);
      expect(harness.expiries, 1);
    });
  });

  group('AuthInterceptor — ۴۰۱ مسیرهای auth همان پاسخ است', () {
    test('رمز اشتباه ⇒ بدون refresh، بدون تکرار، ۴۰۱ اصلی به UI', () async {
      var loginCalls = 0;
      var refreshCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          if (options.path == Endpoints.refresh) {
            refreshCalls += 1;
            return _json('{"ok":true}', 200);
          }
          loginCalls += 1;
          return _json('{"message":"wrong password"}', 401);
        }),
      );

      await expectLater(
        harness.post(Endpoints.loginWithPassword),
        throwsA(
          isA<DioException>().having(
            (error) => error.response?.statusCode,
            'statusCode',
            401,
          ),
        ),
      );

      expect(loginCalls, 1, reason: 'درخواست اصلی نباید تکرار شود');
      expect(refreshCalls, 0, reason: '۴۰۱ اعتبارنامه نباید refresh بزند');
      expect(harness.clears, 0);
      expect(harness.expiries, 0);
    });

    test('۴۰۱ خود refresh ⇒ refresh دوم و تکرار ندارد', () async {
      var refreshCalls = 0;
      final harness = _Harness(
        _FakeAdapter((options) async {
          refreshCalls += 1;
          return _json('{"message":"expired"}', 401);
        }),
      );

      await expectLater(
        harness.post(Endpoints.refresh),
        throwsA(
          isA<DioException>().having(
            (error) => error.response?.statusCode,
            'statusCode',
            401,
          ),
        ),
      );

      expect(refreshCalls, 1);
      expect(harness.clears, 0);
      expect(harness.expiries, 0);
    });
  });
}
