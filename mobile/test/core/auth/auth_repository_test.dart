import 'dart:convert';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/auth/auth_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';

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
      final repo = AuthRepository(made.client);
      await repo.logout();
      final cookies =
          await made.jar.loadForRequest(Uri.parse('http://test.local'));
      expect(cookies, isEmpty);
    });

    test('clears cookies even when POST fails', () async {
      final made = await makeClient(
        (options) async => _json(<String, Object?>{'message': 'boom'}, 500),
      );
      final repo = AuthRepository(made.client);
      await expectLater(repo.logout(), throwsA(isA<ApiFailure>()));
      final cookies =
          await made.jar.loadForRequest(Uri.parse('http://test.local'));
      expect(cookies, isEmpty);
    });
  });
}
