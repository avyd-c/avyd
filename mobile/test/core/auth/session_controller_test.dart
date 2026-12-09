import 'dart:convert';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/auth/auth_repository.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/network/api_client.dart';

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
          authRepositoryProvider.overrideWithValue(AuthRepository(client)),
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
          authRepositoryProvider.overrideWithValue(AuthRepository(client)),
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
}
