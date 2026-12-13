import 'dart:io';

import 'package:avyd_mobile/app/app.dart';
import 'package:avyd_mobile/core/device/device_identity.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/storage/flutter_secure_store.dart';
import 'package:avyd_mobile/core/storage/local_store.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// نقطهٔ ورود.
///
/// ترتیب کارها اهمیت دارد:
/// 1. `WidgetsFlutterBinding.ensureInitialized()` — قبل از هر چیز که به
///    binding نیاز دارد.
/// 2. ساختن کلاینت HTTP، انبار محلی و هویت دستگاه، چون هر سه **async** هستند
///    (به حافظهٔ دستگاه نیاز دارند) و در `main` قابل `await` کردن‌اند.
/// 3. `ProviderScope` با `overrideWithValue`.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // یک انبار امن مشترک: کوکی‌های نشست و شناسهٔ دستگاه.
  const secureStore = FlutterSecureKeyValueStore(FlutterSecureStorage());

  final apiClient = await ApiClient.open(secureStore: secureStore);
  final localStore = await LocalStore.open();
  // `Platform` فقط همین‌جا (خارج از `core/`) خوانده می‌شود؛ تست‌ها نام
  // پلتفرم را تزریق می‌کنند و هرگز به `dart:io` نیاز ندارند.
  final deviceIdentity = DeviceIdentity(
    store: secureStore,
    platformName: Platform.operatingSystem,
  );

  runApp(
    ProviderScope(
      overrides: [
        apiClientProvider.overrideWithValue(apiClient),
        localStoreProvider.overrideWithValue(localStore),
        deviceIdentityProvider.overrideWithValue(deviceIdentity),
      ],
      child: const avydApp(),
    ),
  );
}
