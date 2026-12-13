import 'package:avyd_mobile/core/storage/cookie_migration.dart';
import 'package:avyd_mobile/core/storage/secure_cookie_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/memory_secure_store.dart';

/// ظرف قدیمی جعلی: همان قرارداد فایل متن‌ساده، بدون I/O واقعی.
class _FakeLegacyCookieStore implements LegacyCookieStore {
  _FakeLegacyCookieStore(this.entries);

  Map<String, String> entries;
  bool deleted = false;

  /// اگر مقدار داشته باشد، خواندن با خطا شکست می‌خورد (ظرف خراب).
  Object? readError;

  @override
  Future<Map<String, String>> readAll() async {
    final error = readError;
    if (error != null) {
      throw error;
    }
    return Map<String, String>.of(entries);
  }

  @override
  Future<void> deleteAll() async {
    deleted = true;
    entries = <String, String>{};
  }
}

void main() {
  group('CookieStoreMigrator', () {
    test('بدون ورودی چیزی منتقل نمی‌شود و باقی‌ماندهٔ قدیمی پاک می‌شود', () async {
      final secure = MemorySecureKeyValueStore();
      final legacy = _FakeLegacyCookieStore(<String, String>{});

      final outcome = await CookieStoreMigrator(
        secure: secure,
        legacy: legacy,
      ).run();

      expect(outcome, CookieMigrationOutcome.nothingToMigrate);
      expect(secure.values, isEmpty);
      expect(legacy.deleted, isTrue);
    });

    test('کوکی‌های متن‌ساده با پیشوند منتقل و ظرف قدیمی پاک می‌شوند', () async {
      final secure = MemorySecureKeyValueStore();
      final legacy = _FakeLegacyCookieStore(<String, String>{
        '.index': '["example.com"]',
        'example.com': '{"refreshToken":"secret"}',
      });

      final outcome = await CookieStoreMigrator(
        secure: secure,
        legacy: legacy,
      ).run();

      expect(outcome, CookieMigrationOutcome.migrated);
      expect(secure.values, <String, String>{
        '$cookieStorageKeyPrefix.index': '["example.com"]',
        '${cookieStorageKeyPrefix}example.com': '{"refreshToken":"secret"}',
      });
      expect(legacy.deleted, isTrue);
    });

    test('اگر انبار امن از قبل کوکی دارد، فقط ظرف قدیمی پاک می‌شود', () async {
      final secure = MemorySecureKeyValueStore(<String, String>{
        '$cookieStorageKeyPrefix.index': '["secure.example"]',
        'avyd.device_id': 'a' * 32,
      });
      final legacy = _FakeLegacyCookieStore(<String, String>{
        '.index': '["plain.example"]',
      });

      final outcome = await CookieStoreMigrator(
        secure: secure,
        legacy: legacy,
      ).run();

      expect(outcome, CookieMigrationOutcome.alreadyMigrated);
      expect(
        secure.values['$cookieStorageKeyPrefix.index'],
        '["secure.example"]',
      );
      expect(legacy.deleted, isTrue);
    });

    test('شکست نوشتن: نتیجه failed و متن ساده با این حال پاک می‌شود', () async {
      final secure = MemorySecureKeyValueStore();
      secure.failingWrites.add('${cookieStorageKeyPrefix}example.com');
      final legacy = _FakeLegacyCookieStore(<String, String>{
        '.index': '["example.com"]',
        'example.com': '{"refreshToken":"secret"}',
      });

      final outcome = await CookieStoreMigrator(
        secure: secure,
        legacy: legacy,
      ).run();

      expect(outcome, CookieMigrationOutcome.failed);
      expect(secure.values.keys, <String>['$cookieStorageKeyPrefix.index']);
      expect(legacy.deleted, isTrue);
    });

    test('ظرف خراب: failed و حذف ظرف قدیمی باز هم تلاش می‌شود', () async {
      final secure = MemorySecureKeyValueStore();
      final legacy = _FakeLegacyCookieStore(<String, String>{})
        ..readError = const FormatException('corrupt');

      final outcome = await CookieStoreMigrator(
        secure: secure,
        legacy: legacy,
      ).run();

      expect(outcome, CookieMigrationOutcome.failed);
      expect(secure.values, isEmpty);
      expect(legacy.deleted, isTrue);
    });

    test('کلیدهای غیرکوکی انبار امن مانع مهاجرت نمی‌شوند', () async {
      final secure = MemorySecureKeyValueStore(<String, String>{
        'avyd.device_id': 'a' * 32,
      });
      final legacy = _FakeLegacyCookieStore(<String, String>{
        '.index': '[]',
      });

      final outcome = await CookieStoreMigrator(
        secure: secure,
        legacy: legacy,
      ).run();

      expect(outcome, CookieMigrationOutcome.migrated);
      expect(secure.values['avyd.device_id'], 'a' * 32);
    });
  });
}
