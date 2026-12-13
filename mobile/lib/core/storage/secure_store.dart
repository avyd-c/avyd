/// کوچک‌ترین سطح کلید/مقدار امن که ظرف کوکی و شناسهٔ دستگاه لازم دارند.
///
/// اینترفیس است تا تست‌های pure بدون پلاگین واقعی (Keystore/Keychain) اجرا شوند؛
/// پیاده‌سازی تولید `FlutterSecureKeyValueStore` است.
abstract interface class SecureKeyValueStore {
  Future<String?> read(String key);

  Future<Map<String, String>> readAll();

  Future<void> write(String key, String value);

  Future<void> delete(String key);
}
