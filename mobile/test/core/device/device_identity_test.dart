import 'dart:math';

import 'package:avyd_mobile/core/device/device_identity.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/memory_secure_store.dart';

void main() {
  group('DeviceIdentity.generateDeviceId', () {
    test('۳۲ کاراکتر هگز کوچک است', () {
      final id = DeviceIdentity.generateDeviceId(Random(7));

      expect(id, matches(RegExp(r'^[a-f0-9]{32}$')));
      expect(id.length, 32);
    });

    test('با بک‌اند سازگار است (۸ تا ۶۴ کاراکتر از مجموعهٔ مجاز)', () {
      final id = DeviceIdentity.generateDeviceId(Random(1));

      expect(id, matches(DeviceIdentity.backendDeviceIdPattern));
      expect(DeviceIdentity.isValidDeviceId(id), isTrue);
    });

    test('با seed یکسان مقدار یکسان و با seed دیگر مقدار دیگر', () {
      expect(
        DeviceIdentity.generateDeviceId(Random(3)),
        DeviceIdentity.generateDeviceId(Random(3)),
      );
      expect(
        DeviceIdentity.generateDeviceId(Random(3)),
        isNot(DeviceIdentity.generateDeviceId(Random(4))),
      );
    });
  });

  group('DeviceIdentity.deviceId', () {
    test('نبودِ شناسه: یک‌بار ساخته و در کلید avyd.device_id ذخیره می‌شود', () async {
      final store = MemorySecureKeyValueStore();

      final id = await DeviceIdentity(
        store: store,
        platformName: 'android',
        random: Random(5),
      ).deviceId();

      expect(store.values[DeviceIdentity.deviceIdKey], id);
      expect(DeviceIdentity.isValidDeviceId(id), isTrue);
    });

    test('شناسهٔ معتبر قبلی دوباره ساخته نمی‌شود', () async {
      final existing = DeviceIdentity.generateDeviceId(Random(9));
      final store = MemorySecureKeyValueStore(<String, String>{
        DeviceIdentity.deviceIdKey: existing,
      });

      final id = await DeviceIdentity(
        store: store,
        platformName: 'android',
        random: Random(1),
      ).deviceId();

      expect(id, existing);
      expect(store.writes, 0);
    });

    test('شناسهٔ خراب/ناهمخوان بازسازی و بازنویسی می‌شود', () async {
      final store = MemorySecureKeyValueStore(<String, String>{
        DeviceIdentity.deviceIdKey: 'not-a-device-id',
      });

      final id = await DeviceIdentity(
        store: store,
        platformName: 'android',
        random: Random(2),
      ).deviceId();

      expect(DeviceIdentity.isValidDeviceId(id), isTrue);
      expect(store.values[DeviceIdentity.deviceIdKey], id);
    });

    test('دو بار صدا زدن فقط یک‌بار به انبار می‌خواند (کش در حافظه)', () async {
      final store = MemorySecureKeyValueStore();
      final identity = DeviceIdentity(
        store: store,
        platformName: 'android',
        random: Random(8),
      );

      final first = await identity.deviceId();
      final second = await identity.deviceId();

      expect(second, first);
      expect(store.reads, 1);
      expect(store.writes, 1);
    });
  });

  group('DeviceIdentity.loginFields', () {
    test('deviceId و deviceName را برمی‌گرداند', () async {
      final fields = await DeviceIdentity(
        store: MemorySecureKeyValueStore(),
        platformName: 'android',
        random: Random(6),
      ).loginFields();

      expect(fields['deviceId'], isNotNull);
      expect(fields['deviceName'], 'android');
    });

    test('نام پلتفرم خالی فرستاده نمی‌شود', () async {
      final fields = await DeviceIdentity(
        store: MemorySecureKeyValueStore(),
        platformName: '',
        random: Random(6),
      ).loginFields();

      expect(fields.containsKey('deviceName'), isFalse);
      expect(fields['deviceId'], isNotNull);
    });
  });
}
