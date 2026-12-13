import 'package:avyd_mobile/core/storage/secure_store.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// [SecureKeyValueStore] روی حافظهٔ امن دستگاه (Keystore در اندروید،
/// Keychain در iOS).
///
/// تنها جایی که به پلاگین `flutter_secure_storage` وابسته است؛ بقیهٔ اپ فقط
/// اینترفیس [SecureKeyValueStore] را می‌بیند.
class FlutterSecureKeyValueStore implements SecureKeyValueStore {
  const FlutterSecureKeyValueStore(this._storage);

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<Map<String, String>> readAll() => _storage.readAll();

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}
