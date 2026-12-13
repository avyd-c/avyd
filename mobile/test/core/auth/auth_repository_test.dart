import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:avyd_mobile/core/auth/auth_repository.dart';
import 'package:avyd_mobile/core/device/device_identity.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/memory_secure_store.dart';

class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      handler(options);

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(Object? body, int statusCode) => ResponseBody.fromString(
      jsonEncode(body),
      statusCode,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );

Map<String, dynamic> _envelope(Object? data) => <String, dynamic>{
      'success': true,
      'message': 'ok',
      'data': data,
    };

Map<String, dynamic> _loginEnvelope() => _envelope(<String, dynamic>{
      'user': <String, dynamic>{
        '_id': 'u1',
        'name': 'مالک',
        'phonenumber': '09120000000',
      },
    });

/// هویت دستگاه روی انبار حافظه‌ای — بدون پلاگین و بدون SharedPreferences.
DeviceIdentity _identity({String platformName = 'android'}) => DeviceIdentity(
      store: MemorySecureKeyValueStore(),
      platformName: platformName,
      random: Random(42),
    );

void main() {
  group('AuthRepository.logout', () {
    Future<({CookieJar jar, ApiClient client})> makeClient(
      Future<ResponseBody> Function(RequestOptions) handler,
    ) async {
      final jar = CookieJar();
      await jar.saveFromResponse(
        Uri.parse('http://test.local'),
        <Cookie>[Cookie('refreshToken', 'secret')],
      );
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter(handler);
      final client = ApiClient.forTest(dio, cookieJar: jar);
      return (jar: jar, client: client);
    }

    test('clears cookies on success', () async {
      final made = await makeClient(
        (options) async => _json(_envelope(null), 200),
      );
      final repo = AuthRepository(made.client, _identity());
      await repo.logout();
      final cookies =
          await made.jar.loadForRequest(Uri.parse('http://test.local'));
      expect(cookies, isEmpty);
    });

    test('clears cookies even when POST fails', () async {
      final made = await makeClient(
        (options) async => _json(<String, Object?>{'message': 'boom'}, 500),
      );
      final repo = AuthRepository(made.client, _identity());
      await expectLater(repo.logout(), throwsA(isA<ApiFailure>()));
      final cookies =
          await made.jar.loadForRequest(Uri.parse('http://test.local'));
      expect(cookies, isEmpty);
    });
  });

  group('AuthRepository login bodies', () {
    Future<Map<String, dynamic>> captureBody(
      Future<void> Function(AuthRepository repo) login,
    ) async {
      late Map<String, dynamic> body;
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter((options) async {
          final data = options.data;
          body = data is Map<String, dynamic>
              ? data
              : <String, dynamic>{};
          return _json(_loginEnvelope(), 200);
        });
      final client = ApiClient.forTest(dio);
      await login(AuthRepository(client, _identity()));
      return body;
    }

    test('رمز: اعتبارنامه + deviceId/deviceName', () async {
      final body = await captureBody(
        (repo) => repo.loginWithPassword('09120000000', 'secret'),
      );

      expect(body['phonenumber'], '09120000000');
      expect(body['password'], 'secret');
      expect(
        body['deviceId'],
        matches(DeviceIdentity.backendDeviceIdPattern),
      );
      expect(body['deviceName'], 'android');
    });

    test('OTP: کد + deviceId/deviceName', () async {
      final body = await captureBody(
        (repo) => repo.loginWithOtp('09120000000', '123456'),
      );

      expect(body['phonenumber'], '09120000000');
      expect(body['code'], '123456');
      expect(body['deviceId'], isA<String>());
      expect(body['deviceName'], 'android');
    });

    test('هیچ فیلد دیگری به بدنه اضافه نمی‌شود (forbidNonWhitelisted)', () async {
      final body = await captureBody(
        (repo) => repo.loginWithPassword('09120000000', 'secret'),
      );

      expect(
        body.keys.toSet(),
        <String>{'phonenumber', 'password', 'deviceId', 'deviceName'},
      );
    });
  });
}
