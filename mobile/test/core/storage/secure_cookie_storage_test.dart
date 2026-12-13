import 'package:avyd_mobile/core/storage/secure_cookie_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/memory_secure_store.dart';

void main() {
  group('SecureCookieStorage', () {
    test('کلید کوکی با پیشوند در انبار امن نوشته و خوانده می‌شود', () async {
      final store = MemorySecureKeyValueStore();
      final storage = SecureCookieStorage(store);

      await storage.write('.index', '["example.com"]');

      expect(store.values.keys.single, '$cookieStorageKeyPrefix.index');
      expect(await storage.read('.index'), '["example.com"]');
    });

    test('حذف یک کلید فقط همان کلید کوکی را پاک می‌کند', () async {
      final store = MemorySecureKeyValueStore();
      final storage = SecureCookieStorage(store);
      await storage.write('example.com', 'cookie');
      await storage.write('.index', '["example.com"]');

      await storage.delete('example.com');

      expect(await storage.read('example.com'), isNull);
      expect(await storage.read('.index'), isNotNull);
    });

    test('deleteAll هرگز شناسهٔ دستگاه را پاک نمی‌کند', () async {
      final store = MemorySecureKeyValueStore(<String, String>{
        'avyd.device_id': 'a' * 32,
      });
      final storage = SecureCookieStorage(store);
      await storage.write('example.com', 'cookie');
      await storage.write('.index', '["example.com"]');

      await storage.deleteAll(<String>['example.com', '.index', '.domains']);

      expect(store.values.keys, <String>['avyd.device_id']);
    });

    test('deleteAll کلید کوکی جاافتاده را هم پاک می‌کند (ایندکس خراب)', () async {
      final store = MemorySecureKeyValueStore();
      final storage = SecureCookieStorage(store);
      await storage.write('orphan.example', '{"refreshToken":"secret"}');

      // فهرست خالی، مثل وقتی `.index` از دست رفته است.
      await storage.deleteAll(<String>[]);

      expect(store.values, isEmpty);
    });

    test('init انبار امن را تغییر نمی‌دهد', () async {
      final store = MemorySecureKeyValueStore();
      final storage = SecureCookieStorage(store);

      await storage.init(true, true);

      expect(store.values, isEmpty);
    });
  });
}
