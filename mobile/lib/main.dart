import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/app/app.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/storage/local_store.dart';

/// نقطهٔ ورود.
///
/// ترتیب کارها اهمیت دارد:
/// 1. `WidgetsFlutterBinding.ensureInitialized()` — قبل از هر چیز که به
///    binding نیاز دارد.
/// 2. ساختن کلاینت HTTP و انبار محلی، چون هر دو **async** هستند (به مسیر
///    حافظهٔ دستگاه نیاز دارند) و در `main` قابل `await` کردن‌اند.
/// 3. `ProviderScope` با `overrideWithValue` — چون این دو قابل ساخت در
///    `build` یک provider نیستند.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final apiClient = await ApiClient.open();
  final localStore = await LocalStore.open();

  runApp(
    ProviderScope(
      overrides: [
        apiClientProvider.overrideWithValue(apiClient),
        localStoreProvider.overrideWithValue(localStore),
      ],
      child: const avydApp(),
    ),
  );
}
