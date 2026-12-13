import 'dart:math';

import 'package:avyd_mobile/core/storage/secure_store.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// در `main()` با انبار امن و نام پلتفرم override می‌شود.
final deviceIdentityProvider = Provider<DeviceIdentity>(
  (ref) => throw UnimplementedError(
    'deviceIdentityProvider must be overridden in main()',
  ),
);

/// هویت پایدار همین نصب دستگاه.
///
/// `deviceId` یک‌بار ساخته و در انبار امن می‌ماند؛ بک‌اند آن را اختیاری روی
/// بدنهٔ مسیرهای ورود می‌پذیرد (`DeviceInfoDto`، ۸ تا ۶۴ کاراکتر از
/// `[A-Za-z0-9._:-]`). اپ دو مسیر ورود مالک را دارد (رمز و OTP). این شناسه
/// فقط برچسب نشست است و برای مجوز استفاده نمی‌شود.
class DeviceIdentity {
  DeviceIdentity({
    required SecureKeyValueStore store,
    required String platformName,
    Random? random,
  }) : _store = store,
       _platformName = platformName,
       _random = random ?? Random.secure();

  /// کلید انبار امن. `shared_preferences` عمداً استفاده نمی‌شود؛ آنجا فقط تم است.
  static const String deviceIdKey = 'avyd.device_id';

  /// ۱۶ بایت تصادفی = ۳۲ کاراکتر هگز.
  static const int deviceIdBytes = 16;

  /// الگوی خودِ اپ: ۳۲ هگز کوچک. بک‌اند بازهٔ گسترده‌تری می‌پذیرد.
  static final RegExp _deviceIdPattern = RegExp(r'^[a-f0-9]{32}$');

  /// الگوی `DeviceInfoDto` بک‌اند، برای تست سازگاری.
  static final RegExp backendDeviceIdPattern = RegExp(
    r'^[A-Za-z0-9._:-]{8,64}$',
  );

  final SecureKeyValueStore _store;
  final String _platformName;
  final Random _random;
  String? _cached;

  /// برچسب انسانی دستگاه؛ در تست‌ها تزریق می‌شود، در تولید
  /// `Platform.operatingSystem` است.
  String get deviceName => _platformName;

  /// شناسهٔ پایدار دستگاه؛ اگر نبود یک‌بار ساخته و ذخیره می‌شود.
  Future<String> deviceId() async {
    final cached = _cached;
    if (cached != null) {
      return cached;
    }

    final stored = await _store.read(deviceIdKey);
    if (stored != null && isValidDeviceId(stored)) {
      _cached = stored;
      return stored;
    }

    final generated = generateDeviceId(_random);
    await _store.write(deviceIdKey, generated);
    _cached = generated;
    return generated;
  }

  /// فیلدهای اختیاری بدنهٔ ورود. نام خالی (مثلاً در تست) فرستاده نمی‌شود.
  Future<Map<String, String>> loginFields() async {
    final fields = <String, String>{'deviceId': await deviceId()};
    if (_platformName.isNotEmpty) {
      fields['deviceName'] = _platformName;
    }
    return fields;
  }

  static bool isValidDeviceId(String value) => _deviceIdPattern.hasMatch(value);

  /// ۱۶ بایت از [random] → ۳۲ کاراکتر هگز کوچک.
  static String generateDeviceId(Random random) {
    final buffer = StringBuffer();
    for (var i = 0; i < deviceIdBytes; i++) {
      buffer.write(random.nextInt(256).toRadixString(16).padLeft(2, '0'));
    }
    return buffer.toString();
  }
}
