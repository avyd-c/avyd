import 'package:avyd_mobile/core/storage/secure_store.dart';
import 'package:cookie_jar/cookie_jar.dart';

/// پیشوند کلیدهای کوکی در انبار امن.
///
/// بدون پیشوند، `PersistCookieJar.deleteAll()` (که موقع خروج صدا زده می‌شود)
/// می‌توانست شناسهٔ دستگاه را هم پاک کند. با پیشوند، هر دو در یک انبار امن
/// زندگی می‌کنند ولی دامنهٔ حذفشان جدا است.
const String cookieStorageKeyPrefix = 'avyd.cookie.';

/// [Storage] کوکی روی انبار امن، به‌جای `FileStorage` متن‌ساده.
///
/// `PersistCookieJar(ignoreExpires: true)` بدون تغییر می‌ماند؛ فقط لایهٔ
/// ذخیره‌سازی عوض شده است.
class SecureCookieStorage implements Storage {
  const SecureCookieStorage(this._store);

  final SecureKeyValueStore _store;

  String _key(String key) => '$cookieStorageKeyPrefix$key';

  @override
  Future<void> init(bool persistSession, bool ignoreExpires) async {
    // انبار امن نه پوشه می‌سازد نه پارامتر init دارد؛ عمداً no-op.
  }

  @override
  Future<String?> read(String key) => _store.read(_key(key));

  @override
  Future<void> write(String key, String value) =>
      _store.write(_key(key), value);

  @override
  Future<void> delete(String key) => _store.delete(_key(key));

  @override
  Future<void> deleteAll(List<String> keys) async {
    // عمداً فهرست `keys` را مبنا نمی‌گیریم: `PersistCookieJar` آن را از
    // `.index` می‌سازد و اگر `.index` خراب شده باشد، فایل‌های میزبان (با توکن
    // refresh) جا می‌مانند. مثل `FileStorage` که کل پوشه را پاک می‌کرد، هر
    // کلید با پیشوند کوکی حذف می‌شود و شناسهٔ دستگاه دست نمی‌خورد.
    final all = await _store.readAll();
    for (final key in all.keys.where(
      (key) => key.startsWith(cookieStorageKeyPrefix),
    )) {
      await _store.delete(key);
    }
  }
}
