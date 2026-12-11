import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';

void main() {
  group('AuthInterceptor.isSessionExpiredStatus', () {
    test('فقط ۴۰۱ و ۴۰۳ انقضای واقعی‌اند', () {
      expect(AuthInterceptor.isSessionExpiredStatus(401), isTrue);
      expect(AuthInterceptor.isSessionExpiredStatus(403), isTrue);
    });

    test('۴۲۹ و ۵۰۰ و نبودِ کد وضعیت گذرا هستند', () {
      expect(AuthInterceptor.isSessionExpiredStatus(429), isFalse);
      expect(AuthInterceptor.isSessionExpiredStatus(500), isFalse);
      expect(AuthInterceptor.isSessionExpiredStatus(null), isFalse);
    });
  });

  group('AuthInterceptor.shouldRetryAfter401', () {
    test('بدون ۴۰۱ هرگز retry نمی‌کند', () {
      expect(
        AuthInterceptor.shouldRetryAfter401(
          statusCode: 200, path: '/orders', extra: const <String, dynamic>{},
        ),
        isFalse,
      );
      expect(
        AuthInterceptor.shouldRetryAfter401(
          statusCode: null, path: '/orders', extra: const <String, dynamic>{},
        ),
        isFalse,
      );
    });

    test('مسیر refresh خودش هرگز retry نمی‌شود', () {
      expect(
        AuthInterceptor.shouldRetryAfter401(
          statusCode: 401, path: '/auth/refresh', extra: const <String, dynamic>{},
        ),
        isFalse,
      );
    });

    // عمداً از Endpoints.authEndpoints نمی‌خوانیم: اگر عضوی از مجموعه حذف
    // شود، انتظار هم بی‌صدا کوچک می‌شد. هر مسیر صریح نام برده می‌شود.
    test('هر مسیر auth بدون refresh و retry رد می‌شود', () {
      for (final path in <String>[
        Endpoints.checkPhone,
        Endpoints.sendOtp,
        Endpoints.loginWithPassword,
        Endpoints.loginWithOtp,
        Endpoints.refresh,
      ]) {
        expect(
          AuthInterceptor.shouldRetryAfter401(
            statusCode: 401, path: path, extra: const <String, dynamic>{},
          ),
          isFalse,
          reason: path,
        );
      }
    });

    test('یک درخواست فقط یک تکرار می‌شود', () {
      expect(
        AuthInterceptor.shouldRetryAfter401(
          statusCode: 401, path: '/orders', extra: const <String, dynamic>{'avyd.retried': true},
        ),
        isFalse,
      );
      expect(
        AuthInterceptor.shouldRetryAfter401(
          statusCode: 401, path: '/orders', extra: const <String, dynamic>{'avyd.retried': false},
        ),
        isTrue,
      );
    });

    test('۴۰۱ واقعی ⇒ retry بله', () {
      expect(
        AuthInterceptor.shouldRetryAfter401(
          statusCode: 401, path: '/orders', extra: const <String, dynamic>{},
        ),
        isTrue,
      );
    });
  });
}
