import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/network/api_failure.dart';

void main() {
  group('طبقه‌بندی خطا بر اساس کد HTTP', () {
    test('۴۰۱ یعنی نشست تمام‌شده', () {
      final failure = ApiFailure.from(
        statusCode: 401,
        body: <String, dynamic>{'statusCode': 401, 'success': false, 'message': 'توکن نامعتبر است.', 'data': null},
        transport: DioExceptionType.badResponse,
      );
      expect(failure.kind, FailureKind.unauthorized);
      expect(failure.isUnauthorized, isTrue);
    });

    test('۴۲۹ یعنی سقف نرخ — برای OTP و refresh حیاتی است', () {
      final failure = ApiFailure.from(
        statusCode: 429,
        body: null,
        transport: DioExceptionType.badResponse,
      );
      expect(failure.kind, FailureKind.throttled);
    });

    test('۴۰۰ اعتبارسنجی با پیام per-field می‌آید', () {
      final failure = ApiFailure.from(
        statusCode: 400,
        body: <String, dynamic>{
          'statusCode': 400,
          'success': false,
          'message': 'ورودی نامعتبر',
          'data': null,
          'errors': <Object?>[
            <String, dynamic>{'field': 'phonenumber', 'code': 'invalid', 'message': 'شماره معتبر نیست'},
          ],
        },
        transport: DioExceptionType.badResponse,
      );
      expect(failure.kind, FailureKind.invalidRequest);
      expect(failure.messageForField('phonenumber'), 'شماره معتبر نیست');
      expect(failure.messageForField('other'), isNull);
    });

    test('۵۰۰ یعنی خطای سرور، نه خطای کاربر', () {
      final failure = ApiFailure.from(
        statusCode: 503,
        body: null,
        transport: DioExceptionType.badResponse,
      );
      expect(failure.kind, FailureKind.server);
    });
  });

  group('طبقه‌بندی خطا بدون پاسخ (لایهٔ شبکه)', () {
    test('تایم‌اوت', () {
      final failure = ApiFailure.from(
        statusCode: null,
        body: null,
        transport: DioExceptionType.receiveTimeout,
      );
      expect(failure.kind, FailureKind.timeout);
    });

    test('قطع اینترنت', () {
      final failure = ApiFailure.from(
        statusCode: null,
        body: null,
        transport: DioExceptionType.connectionError,
      );
      expect(failure.kind, FailureKind.offline);
    });

    test('لغو شدن، آفلاین نیست', () {
      final failure = ApiFailure.from(
        statusCode: null,
        body: null,
        transport: DioExceptionType.cancel,
      );
      expect(failure.kind, FailureKind.cancelled);
    });

    test('قطع اینترنت نباید کاربر را از حساب بیرون بیندازد', () {
      // این تفکیک دلیل وجود SessionStatus.unknown است: splash خطا نشان می‌دهد.
      final failure = ApiFailure.from(
        statusCode: null,
        body: null,
        transport: DioExceptionType.connectionError,
      );
      expect(failure.isUnauthorized, isFalse);
    });
  });

  test('پیام سرور حفظ می‌شود — UI اول آن را نشان می‌دهد', () {
    final failure = ApiFailure.from(
      statusCode: 404,
      body: <String, dynamic>{'statusCode': 404, 'success': false, 'message': 'منو یافت نشد.', 'data': null},
      transport: DioExceptionType.badResponse,
    );
    expect(failure.serverMessage, 'منو یافت نشد.');
    expect(failure.kind, FailureKind.invalidRequest);
  });
}
