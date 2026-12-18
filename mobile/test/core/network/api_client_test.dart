import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/recording_adapter.dart';

ApiClient _client(RecordingAdapter adapter) => ApiClient.forTest(
  Dio(BaseOptions(baseUrl: 'http://test.local'))..httpClientAdapter = adapter,
);

/// ApiFailure با دستهٔ داده‌شده و (اختیاری) کد HTTP.
Matcher _failure(FailureKind kind, {int? statusCode}) {
  final matcher = isA<ApiFailure>().having(
    (failure) => failure.kind,
    'kind',
    kind,
  );
  return statusCode == null
      ? matcher
      : matcher.having(
          (failure) => failure.statusCode,
          'statusCode',
          statusCode,
        );
}

void main() {
  group('بدنهٔ نامنتظر به ApiFailure تبدیل می‌شود، نه FormatException خام', () {
    test('آرایه به‌جای شیء JSON', () async {
      final client = _client(
        RecordingAdapter((_) async => jsonResponse(<Object?>[1, 2])),
      );

      await expectLater(
        client.get<Object?>('/orders'),
        throwsA(_failure(FailureKind.unknown, statusCode: 200)),
      );
    });

    test('بدنهٔ null در پاسخ ۲xx', () async {
      final client = _client(RecordingAdapter((_) async => jsonResponse(null)));

      await expectLater(
        client.get<Object?>('/auth/send-otp'),
        throwsA(_failure(FailureKind.unknown, statusCode: 200)),
      );
    });

    test('پوشش با success غیر bool (TypeError)', () async {
      final client = _client(
        RecordingAdapter(
          (_) async => jsonResponse(<String, dynamic>{
            'success': 'yes',
            'statusCode': 200,
            'message': 'ok',
            'data': null,
          }),
        ),
      );

      await expectLater(
        client.get<Object?>('/orders'),
        throwsA(_failure(FailureKind.unknown, statusCode: 200)),
      );
    });

    test('پوشش با statusCode غیر عدد (TypeError)', () async {
      final client = _client(
        RecordingAdapter(
          (_) async => jsonResponse(<String, dynamic>{
            'success': true,
            'statusCode': '200',
            'message': 'ok',
            'data': null,
          }),
        ),
      );

      await expectLater(
        client.get<Object?>('/orders'),
        throwsA(_failure(FailureKind.unknown, statusCode: 200)),
      );
    });

    test('decode با FormatException', () async {
      final client = _client(
        RecordingAdapter(
          (_) async => jsonResponse(envelope(<String, dynamic>{'id': 1})),
        ),
      );

      await expectLater(
        client.get<Object?>(
          '/orders',
          decode: (raw) => throw const FormatException('model mismatch'),
        ),
        throwsA(_failure(FailureKind.unknown, statusCode: 200)),
      );
    });

    test('decode با StateError (مثل requireData)', () async {
      final client = _client(
        RecordingAdapter(
          (_) async => jsonResponse(envelope(<String, dynamic>{'id': 1})),
        ),
      );

      await expectLater(
        client.get<Object?>(
          '/orders',
          decode: (raw) => throw StateError('data was null'),
        ),
        throwsA(_failure(FailureKind.unknown, statusCode: 200)),
      );
    });

    test('ApiFailure خودِ decode دوباره بسته‌بندی نمی‌شود', () async {
      final client = _client(
        RecordingAdapter(
          (_) async => jsonResponse(envelope(<String, dynamic>{'id': 1})),
        ),
      );

      await expectLater(
        client.get<Object?>(
          '/orders',
          decode: (raw) => throw const ApiFailure(kind: FailureKind.throttled),
        ),
        throwsA(_failure(FailureKind.throttled)),
      );
    });

    test('JSON خراب در مسیر Dio همان ApiFailure می‌ماند', () async {
      final client = _client(
        RecordingAdapter(
          (_) async => ResponseBody.fromString(
            '{not json',
            200,
            headers: <String, List<String>>{
              Headers.contentTypeHeader: <String>[Headers.jsonContentType],
            },
          ),
        ),
      );

      await expectLater(
        client.get<Object?>('/orders'),
        throwsA(isA<ApiFailure>()),
      );
    });
  });

  group('نگاشت DioException دست‌نخورده می‌ماند', () {
    test('۴۰۴ با پیام سرور', () async {
      final client = _client(
        RecordingAdapter(
          (_) async => jsonResponse(<String, dynamic>{
            'success': false,
            'statusCode': 404,
            'message': 'سفارش پیدا نشد.',
            'data': null,
          }, statusCode: 404),
        ),
      );

      await expectLater(
        client.get<Object?>('/orders/1'),
        throwsA(
          isA<ApiFailure>()
              .having(
                (failure) => failure.kind,
                'kind',
                FailureKind.invalidRequest,
              )
              .having(
                (failure) => failure.serverMessage,
                'serverMessage',
                'سفارش پیدا نشد.',
              )
              .having((failure) => failure.statusCode, 'statusCode', 404),
        ),
      );
    });

    test('قطع اتصال یعنی offline', () async {
      final client = _client(
        RecordingAdapter(
          (options) async => throw DioException(
            requestOptions: options,
            type: DioExceptionType.connectionError,
          ),
        ),
      );

      await expectLater(
        client.get<Object?>('/orders'),
        throwsA(_failure(FailureKind.offline)),
      );
    });
  });

  test('پاسخ سالم مثل قبل decode می‌شود', () async {
    final client = _client(
      RecordingAdapter(
        (_) async => jsonResponse(envelope(<String, dynamic>{'id': 'o1'})),
      ),
    );

    final response = await client.get<String>(
      '/orders',
      decode: (raw) => asTestMap(raw)['id']! as String,
    );

    expect(response.success, isTrue);
    expect(response.data, 'o1');
  });
}

Map<String, dynamic> asTestMap(Object? raw) => raw as Map<String, dynamic>;
