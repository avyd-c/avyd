import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/config/app_config.dart';

void main() {
  group('joinApiUrl', () {
    test('base بدون پسوند اسلش را نگه می‌دارد', () {
      expect(joinApiUrl('http://10.0.2.2:5000', '/auth/me'), 'http://10.0.2.2:5000/auth/me');
    });

    test('اسلش انتهایی base را حذف می‌کند تا دو اسلش نسازد', () {
      expect(joinApiUrl('http://10.0.2.2:5000/', '/auth/me'), 'http://10.0.2.2:5000/auth/me');
    });

    test('پیشوند مسیر پشت Nginx (/api) را حفظ می‌کند', () {
      // بک‌اند پیشوند ندارد؛ Nginx می‌برد. اگر این خراب شود، مسیرها دوبل می‌شوند.
      expect(joinApiUrl('https://avyd.ir/api', '/orders/feed'), 'https://avyd.ir/api/orders/feed');
    });

    test('path بدون اسلش-leading را هم می‌پذیرد', () {
      expect(joinApiUrl('http://host:5000', 'auth/me'), 'http://host:5000/auth/me');
    });
  });

  group('AppConfig.resolve', () {
    const config = AppConfig(apiBaseUrl: 'http://host:5000', apiLanguage: 'fa');

    test('query را اضافه می‌کند', () {
      final uri = config.resolve('/orders/feed', query: <String, String>{'limit': '50'});
      expect(uri.toString(), 'http://host:5000/orders/feed?limit=50');
    });

    test('query خالی آدرس را بی‌سروصدا تغییر نمی‌دهد', () {
      expect(
        config.resolve('/auth/me', query: <String, String>{}).toString(),
        'http://host:5000/auth/me',
      );
    });

    test('مقادیر عددی همیشه رشته می‌روند', () {
      // سرور همهٔ query عددی را با @Type(() => Number) می‌خواند؛ رشته امن است.
      final uri = config.resolve('/inventory/expiring', query: <String, String>{'days': '30'});
      expect(uri.queryParameters['days'], '30');
    });
  });
}
