import 'package:avyd_mobile/core/storage/secure_store.dart';

/// انبار امن در حافظه برای تست‌های pure.
///
/// هیچ پلاگین، SharedPreferences یا Keystore لازم نیست؛ فقط همان اینترفیسی
/// که تولید با `FlutterSecureKeyValueStore` پیاده می‌کند.
class MemorySecureKeyValueStore implements SecureKeyValueStore {
  MemorySecureKeyValueStore([Map<String, String>? initial])
    : values = <String, String>{...?initial};

  final Map<String, String> values;

  /// کلیدهایی که نوشتن رویشان عمداً شکست می‌خورد (تست مسیر خطا).
  final Set<String> failingWrites = <String>{};

  int reads = 0;
  int writes = 0;
  int deletes = 0;

  @override
  Future<String?> read(String key) async {
    reads += 1;
    return values[key];
  }

  @override
  Future<Map<String, String>> readAll() async =>
      Map<String, String>.of(values);

  @override
  Future<void> write(String key, String value) async {
    if (failingWrites.contains(key)) {
      throw StateError('write failed: $key');
    }
    writes += 1;
    values[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    deletes += 1;
    values.remove(key);
  }
}
