import 'dart:io';

import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/storage/cookie_migration.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/memory_secure_store.dart';

/// چیدمان واقعی ظرف قدیمی: `<root>/ie1_ps1/<key>` (FileStorage در cookie_jar).
/// تست با پوشهٔ موقت واقعی اجرا می‌شود؛ هیچ ویجت و هیچ شبکه‌ای در کار نیست.
void main() {
  late Directory root;

  setUp(() async {
    root = await Directory.systemTemp.createTemp('avyd_legacy_cookies_');
  });

  tearDown(() async {
    if (await root.exists()) {
      await root.delete(recursive: true);
    }
  });

  Directory cookiesDir() =>
      Directory('${root.path}${Platform.pathSeparator}ie1_ps1');

  Future<void> writeLegacy(Map<String, String> entries) async {
    final directory = cookiesDir();
    await directory.create(recursive: true);
    for (final entry in entries.entries) {
      await File(
        '${directory.path}${Platform.pathSeparator}${entry.key}',
      ).writeAsString(entry.value);
    }
  }

  test('بدون ظرف قدیمی، readAll خالی است و خطا نمی‌دهد', () async {
    final store = FileLegacyCookieStore(root);

    expect(await store.readAll(), isEmpty);
    // حذف هم روی ظرف ناموجود امن است.
    await store.deleteAll();
    expect(await root.exists(), isFalse);
  });

  test('readAll همان کلید/مقدار فایل‌های ie1_ps1 را برمی‌گرداند', () async {
    await writeLegacy(<String, String>{
      '.index': '["example.com"]',
      '.domains': '{"example.com":{"/":{"refreshToken":"d"}}}',
      'example.com': '{"refreshToken":"secret"}',
    });
    // موجودیت غیرفایل (پوشه) باید نادیده گرفته شود.
    await Directory(
      '${cookiesDir().path}${Platform.pathSeparator}nested',
    ).create();

    final entries = await FileLegacyCookieStore(root).readAll();

    expect(entries, <String, String>{
      '.index': '["example.com"]',
      '.domains': '{"example.com":{"/":{"refreshToken":"d"}}}',
      'example.com': '{"refreshToken":"secret"}',
    });
  });

  test('deleteAll کل درخت avyd_cookies را بازگشتی پاک می‌کند', () async {
    await writeLegacy(<String, String>{'.index': '[]'});
    final store = FileLegacyCookieStore(root);

    await store.deleteAll();

    expect(await root.exists(), isFalse);
    expect(await cookiesDir().exists(), isFalse);
  });

  test('مهاجرت با فایل واقعی: کوکی‌ها امن می‌شوند، متن ساده و شناسهٔ دستگاه می‌ماند', () async {
    await writeLegacy(<String, String>{
      '.index': '["example.com"]',
      'example.com': '{"refreshToken":"secret"}',
    });
    final secure = MemorySecureKeyValueStore(<String, String>{
      'avyd.device_id': 'a' * 32,
    });

    final outcome = await CookieStoreMigrator(
      secure: secure,
      legacy: FileLegacyCookieStore(root),
    ).run();

    expect(outcome, CookieMigrationOutcome.migrated);
    expect(secure.values['avyd.cookie.example.com'], '{"refreshToken":"secret"}');
    expect(secure.values['avyd.cookie..index'], '["example.com"]');
    // متن ساده رفته، ولی هویت دستگاه دست نخورده است.
    expect(await root.exists(), isFalse);
    expect(secure.values['avyd.device_id'], 'a' * 32);
  });
}
