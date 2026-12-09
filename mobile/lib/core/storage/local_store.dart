import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// تنها چیزی که persist می‌شود.
///
/// قاعدهٔ پروژه: **state سرور در حافظه است، نه روی دیسک.** توکن‌ها هم در
/// حافظهٔ خصوصی اپ (ظرف کوکی) می‌مانند، نه در `shared_preferences`. آنچه
/// اینجا ذخیره می‌شود فقط انتخاب‌های کاربر است که از بستن اپ باید زنده بمانند.
final localStoreProvider = Provider<LocalStore>(
  (ref) => throw UnimplementedError('localStoreProvider must be overridden in main()'),
);

/// پوشش نازک روی `shared_preferences`.
///
/// عمداً API عمومی کوچکی دارد (`readString`/`writeString`/`remove`) تا بقیهٔ
/// اپ مستقیم به `SharedPreferences` وابسته نشود — همان کاری که در فرانت‌اند
/// با `libs/*` انجام می‌شود.
class LocalStore {
  const LocalStore._(this._prefs);

  /// تنها کلیدی که امروز نوشته می‌شود: حالت تم.
  static const String themeModeKey = 'settings.theme_mode';

  static Future<LocalStore> open() async => LocalStore._(SharedPreferencesAsync());

  final SharedPreferencesAsync _prefs;

  Future<String?> readString(String key) => _prefs.getString(key);

  Future<void> writeString(String key, String value) => _prefs.setString(key, value);

  Future<void> remove(String key) => _prefs.remove(key);
}
