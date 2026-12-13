import 'package:avyd_mobile/core/storage/secure_cookie_storage.dart';
import 'package:avyd_mobile/core/storage/secure_store.dart';

/// دسترسی به ظرف کوکی قدیمی (پیاده‌سازی فایل در `api_client.dart` است، چون
/// تنها فایلی است که در `core/` اجازهٔ `dart:io` دارد).
abstract interface class LegacyCookieStore {
  /// همهٔ کلید/مقدارهای ظرف قدیمی؛ خالی یعنی ظرفی وجود ندارد.
  Future<Map<String, String>> readAll();

  /// حذف کامل ظرف متن‌ساده.
  Future<void> deleteAll();
}

/// نتیجهٔ تلاش یک‌بارهٔ مهاجرت.
enum CookieMigrationOutcome {
  /// ظرف متن‌ساده‌ای نبود.
  nothingToMigrate,

  /// همهٔ ورودی‌ها منتقل و ظرف قدیمی پاک شد.
  migrated,

  /// انبار امن از قبل کوکی داشت؛ فقط ظرف قدیمی پاک شد.
  alreadyMigrated,

  /// خواندن/نوشتن کامل نشد؛ ظرف قدیمی با این حال پاک شد.
  failed,
}

/// انتقال یک‌بارهٔ کوکی‌های متن‌ساده به انبار امن.
///
/// قاعده: بعد از مهاجرت هیچ توکنی در فایل متن‌ساده نمی‌ماند. اگر کپی شکست
/// بخورد هم ظرف قدیمی پاک می‌شود؛ از دست دادن نشست بهتر از ماندن refresh token
/// روی دیسک است. تصمیم‌ها خالص‌اند و در `test/core/storage/cookie_migration_test.dart`
/// با انبارهای جعلی تست می‌شوند.
class CookieStoreMigrator {
  const CookieStoreMigrator({
    required this.secure,
    required this.legacy,
    this.keyPrefix = cookieStorageKeyPrefix,
  });

  final SecureKeyValueStore secure;
  final LegacyCookieStore legacy;
  final String keyPrefix;

  Future<CookieMigrationOutcome> run() async {
    final Map<String, String> legacyEntries;
    try {
      legacyEntries = await legacy.readAll();
    } on Object {
      await _deleteLegacyQuietly();
      return CookieMigrationOutcome.failed;
    }

    if (legacyEntries.isEmpty) {
      // نه ظرفی هست و نه چیزی خوانده شد؛ اگر پوشهٔ خالی/خراب باقی مانده باشد
      // همین‌جا پاک می‌شود تا متن ساده‌ای روی دیسک نماند.
      await _deleteLegacyQuietly();
      return CookieMigrationOutcome.nothingToMigrate;
    }

    final Set<String> secureKeys;
    try {
      secureKeys = (await secure.readAll()).keys
          .where((key) => key.startsWith(keyPrefix))
          .toSet();
    } on Object {
      await _deleteLegacyQuietly();
      return CookieMigrationOutcome.failed;
    }

    // اجرای دوم (یا نصب مجدد روی انبار امنِ باقی‌مانده): دادهٔ امن را
    // بازنویسی نمی‌کنیم؛ فقط ظرف متن‌ساده را پاک می‌کنیم.
    if (secureKeys.isNotEmpty) {
      await _deleteLegacyQuietly();
      return CookieMigrationOutcome.alreadyMigrated;
    }

    var copied = 0;
    for (final entry in legacyEntries.entries) {
      try {
        await secure.write('$keyPrefix${entry.key}', entry.value);
        copied += 1;
      } on Object {
        // یک فایل خراب/نوشتن ناموفق نباید کل مهاجرت را متوقف کند.
      }
    }

    await _deleteLegacyQuietly();
    return copied == legacyEntries.length
        ? CookieMigrationOutcome.migrated
        : CookieMigrationOutcome.failed;
  }

  Future<void> _deleteLegacyQuietly() async {
    try {
      await legacy.deleteAll();
    } on Object {
      // شکست حذف نباید boot اپ را بشکند؛ در بدترین حالت فایل‌های قدیمی
      // می‌مانند، ولی نشست امن از دست نمی‌رود.
    }
  }
}
