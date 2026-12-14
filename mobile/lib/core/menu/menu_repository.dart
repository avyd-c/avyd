import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// دسترسی خواندنی منو برای انتخابگر سفارش دستی (#225).
///
/// تنها جایی که `/menu` صدا زده می‌شود؛ درخواست از همان `ApiClient` می‌رود
/// (قاعدهٔ `mobile/AGENTS.md` §۱) و خطا به `ApiFailure` نگاشت می‌شود.
final menuRepositoryProvider = Provider<MenuRepository>(
  (ref) => MenuRepository(ref.watch(apiClientProvider)),
);

class MenuRepository {
  const MenuRepository(this._client);

  final ApiClient _client;

  /// `GET /menu/:id` — کل درخت منو: دسته‌ها، آیتم‌ها و گروه‌های گزینه.
  Future<MenuDetail> detail(String id) async {
    final response = await _client.get<MenuDetail>(
      Endpoints.menuOf(id),
      decode: (raw) => MenuDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }
}
