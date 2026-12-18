import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:avyd_mobile/core/auth/auth_repository.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/auth/user_profile.dart';
import 'package:avyd_mobile/core/device/device_identity.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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

DeviceIdentity _identity() => DeviceIdentity(
      store: MemorySecureKeyValueStore(),
      platformName: 'android',
      random: Random(42),
    );

/// مخزن جعلی که به‌جای خطای HTTP، یک خطای دلخواه (مثل StateError از
/// requireData) می‌اندازد.
class _ThrowingAuthRepository extends AuthRepository {
  _ThrowingAuthRepository(ApiClient client) : super(client, _identity());

  Object? error;

  @override
  Future<UserProfile> loginWithPassword(
    String phonenumber,
    String password,
  ) async {
    final thrown = error;
    if (thrown != null) {
      throw thrown;
    }
    return super.loginWithPassword(phonenumber, password);
  }

  @override
  Future<UserProfile> me() async {
    final thrown = error;
    if (thrown != null) {
      throw thrown;
    }
    return super.me();
  }
}

void main() {
  group('SessionController.logout', () {
    test('ends in signedOut and clears cookies when POST fails', () async {
      final jar = CookieJar();
      await jar.saveFromResponse(
        Uri.parse('http://test.local'),
        <Cookie>[Cookie('refreshToken', 'secret')],
      );
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter(
          (options) async => _json(<String, Object?>{'message': 'boom'}, 500),
        );
      final client = ApiClient.forTest(dio, cookieJar: jar);
      final container = ProviderContainer.test(
        overrides: [
          apiClientProvider.overrideWithValue(client),
          authRepositoryProvider.overrideWithValue(
            AuthRepository(client, _identity()),
          ),
        ],
      );
      addTearDown(container.dispose);

      final controller = container.read(sessionControllerProvider.notifier);
      await controller.logout();

      expect(
        container.read(sessionControllerProvider).status,
        SessionStatus.signedOut,
      );
      final cookies =
          await jar.loadForRequest(Uri.parse('http://test.local'));
      expect(cookies, isEmpty);
    });

    test('ends in signedOut on success', () async {
      final jar = CookieJar();
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter(
          (options) async => _json(_envelope(null), 200),
        );
      final client = ApiClient.forTest(dio, cookieJar: jar);
      final container = ProviderContainer.test(
        overrides: [
          apiClientProvider.overrideWithValue(client),
          authRepositoryProvider.overrideWithValue(
            AuthRepository(client, _identity()),
          ),
        ],
      );
      addTearDown(container.dispose);

      final controller = container.read(sessionControllerProvider.notifier);
      await controller.logout();

      expect(
        container.read(sessionControllerProvider).status,
        SessionStatus.signedOut,
      );
    });
  });

  group('SessionController.onSessionExpired', () {
    Future<({ProviderContainer container, ApiClient client, CookieJar jar})>
        start() async {
      final jar = CookieJar();
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter((options) async {
          if (options.path == Endpoints.loginWithPassword) {
            return _json(
              _envelope(<String, dynamic>{
                'user': <String, dynamic>{
                  '_id': 'u1',
                  'name': 'مالک',
                  'phonenumber': '09120000000',
                },
              }),
              200,
            );
          }
          return _json(_envelope(null), 200);
        });
      final client = ApiClient.forTest(dio, cookieJar: jar);
      final container = ProviderContainer.test(
        overrides: [
          apiClientProvider.overrideWithValue(client),
          authRepositoryProvider.overrideWithValue(
            AuthRepository(client, _identity()),
          ),
        ],
      );
      addTearDown(container.dispose);
      return (container: container, client: client, jar: jar);
    }

    test('فقط نشست برقرار انقضا را اعلام می‌کند', () {
      expect(shouldAnnounceSessionExpiry(SessionStatus.signedIn), isTrue);
      expect(shouldAnnounceSessionExpiry(SessionStatus.unknown), isFalse);
      expect(shouldAnnounceSessionExpiry(SessionStatus.signedOut), isFalse);
    });

    test('انقضای نشست وسط کار: پیام unauthorized و پاک‌شدن کوکی‌ها', () async {
      final h = await start();
      await h.jar.saveFromResponse(
        Uri.parse('http://test.local'),
        <Cookie>[Cookie('refreshToken', 'secret')],
      );
      final controller = h.container.read(
        sessionControllerProvider.notifier,
      );
      expect(
        await controller.loginWithPassword('09120000000', 'secret'),
        isTrue,
      );

      h.client.onSessionExpired!.call();
      await pumpEventQueue();

      final state = h.container.read(sessionControllerProvider);
      expect(state.status, SessionStatus.signedOut);
      expect(state.failure?.kind, FailureKind.unauthorized);
      expect(
        await h.jar.loadForRequest(Uri.parse('http://test.local')),
        isEmpty,
      );
    });

    test('انقضای تکراری پیام اول را پاک نمی‌کند', () async {
      final h = await start();
      final controller = h.container.read(
        sessionControllerProvider.notifier,
      );
      await controller.loginWithPassword('09120000000', 'secret');

      h.client.onSessionExpired!.call();
      await pumpEventQueue();
      final first = h.container.read(sessionControllerProvider).failure;
      expect(first, isNotNull);

      h.client.onSessionExpired!.call();
      await pumpEventQueue();

      expect(h.container.read(sessionControllerProvider).failure, first);
    });

    test('بوت اولیه (unknown) بی‌صدا به ورود می‌رود، بدون پیام', () async {
      final h = await start();
      expect(
        h.container.read(sessionControllerProvider).status,
        SessionStatus.unknown,
      );

      h.client.onSessionExpired!.call();
      await pumpEventQueue();

      final state = h.container.read(sessionControllerProvider);
      expect(state.status, SessionStatus.signedOut);
      expect(state.failure, isNull);
    });
  });

  group('خطای غیر ApiFailure پرچم busy را رها می‌کند (#386)', () {
    Future<({ProviderContainer container, _ThrowingAuthRepository repository})>
    start() async {
      final client = ApiClient.forTest(
        Dio(BaseOptions(baseUrl: 'http://test.local')),
      );
      final repository = _ThrowingAuthRepository(client);
      final container = ProviderContainer.test(
        overrides: [
          apiClientProvider.overrideWithValue(client),
          authRepositoryProvider.overrideWithValue(repository),
        ],
      );
      addTearDown(container.dispose);
      return (container: container, repository: repository);
    }

    test('ورود با رمز: busy خاموش و خطا می‌نشیند', () async {
      final h = await start();
      h.repository.error = StateError('ApiResponse.data was null');

      final ok = await h.container
          .read(sessionControllerProvider.notifier)
          .loginWithPassword('09120000000', 'secret');

      expect(ok, isFalse);
      final state = h.container.read(sessionControllerProvider);
      expect(state.busy, isFalse);
      expect(state.failure?.kind, FailureKind.unknown);
    });

    test('bootstrap: وضعیت نامعلوم می‌ماند ولی busy گیر نمی‌کند', () async {
      final h = await start();
      h.repository.error = const FormatException('bad body');

      await h.container.read(sessionControllerProvider.notifier).bootstrap();

      final state = h.container.read(sessionControllerProvider);
      expect(state.status, SessionStatus.unknown);
      expect(state.busy, isFalse);
      expect(state.failure?.kind, FailureKind.unknown);
    });
  });
}
