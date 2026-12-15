import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_edit_draft.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// دسترسی خواندنی منو برای انتخابگر سفارش دستی و مرور، ویرایش یک آیتم (#304)
/// و ساخت آیتم/مدیریت دسته‌ها (#305).
///
/// تنها جایی که `/menu` صدا زده می‌شود؛ درخواست از همان `ApiClient` می‌رود
/// (قاعدهٔ `mobile/AGENTS.md` §۱) و خطا به `ApiFailure` نگاشت می‌شود.
final menuRepositoryProvider = Provider<MenuRepository>(
  (ref) => MenuRepository(ref.watch(apiClientProvider)),
);

class MenuRepository {
  const MenuRepository(this._client);

  final ApiClient _client;

  /// `GET /menu` — فهرست صفحه‌ای منوهای مالک (فقط خلاصه، نه درخت).
  Future<({List<MenuSummary> items, int total})> list({
    int page = 1,
    int limit = 20,
    String search = '',
  }) async {
    final trimmed = search.trim();
    final response = await _client.get<List<Object?>>(
      Endpoints.menus,
      query: <String, String>{
        'page': '$page',
        'limit': '$limit',
        if (trimmed.isNotEmpty) 'search': trimmed,
      },
      decode: (raw) => raw is List ? raw : const <Object?>[],
    );
    final rows = response.data ?? const <Object?>[];
    final items = rows
        .whereType<Map<String, dynamic>>()
        .map(MenuSummary.fromJson)
        .toList(growable: false);
    return (items: items, total: response.meta?.total ?? items.length);
  }

  /// `GET /menu/:id` — کل درخت منو: دسته‌ها، آیتم‌ها و گروه‌های گزینه.
  Future<MenuDetail> detail(String id) async {
    final response = await _client.get<MenuDetail>(
      Endpoints.menuOf(id),
      decode: (raw) => MenuDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// خواندن یک آیتم: همان `GET /menu/:id` و سپس انتخاب از درخت.
  ///
  /// بک‌اند مسیر جدا برای خواندن یک آیتم ندارد — `/item` فقط
  /// create/update/delete است ([docs/05-api/endpoints.md]) — پس جزئیات آیتم
  /// هم از درخت منو می‌آید. `item` وقتی `null` است که آن آیتم در منو نباشد
  /// (شاید حذف شده)؛ منو در هر حال برمی‌گردد تا صفحه بتواند پیام «پیدا نشد»
  /// را با زمینه نشان دهد.
  Future<({MenuDetail menu, MenuItem? item})> itemDetail(
    String menuId,
    String itemId,
  ) async {
    final menu = await detail(menuId);
    return (menu: menu, item: menu.itemById(itemId));
  }

  /// `POST /item/update` — انتشار پیش‌نویس یک آیتم (#304).
  ///
  /// بدنه فقط از [MenuEditDraft.buildUpdateItemBody] می‌آید تا دقیقاً همان
  /// فیلدهای مستند `UpdateItemDto` باشد. پاسخ کل درخت منوی تازه است
  /// (`MenuService.updateItem` همان `findMenuById` را برمی‌گرداند)، پس
  /// فراخوان هم می‌تواند آیتم به‌روزشده را از همان پاسخ بخواند و baseline را
  /// تازه کند. خطا مثل بقیهٔ متدها `ApiFailure` با `fieldErrors` است.
  Future<MenuDetail> updateItem(UpdateItemBody body) async {
    final response = await _client.post<MenuDetail>(
      Endpoints.updateMenuItem,
      body: body.toJson(),
      decode: (raw) => MenuDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `POST /item/create` — ساخت آیتم (#305).
  ///
  /// مسیر multipart است؛ بدنهٔ براکتی از [CreateItemBody.toMultipart] می‌آید
  /// و اینجا فقط به `FormData` تبدیل می‌شود. پاسخ کل درخت منوی تازه است.
  Future<MenuDetail> createItem(CreateItemBody body) async {
    final response = await _client.postMultipart<MenuDetail>(
      Endpoints.createMenuItem,
      fields: body.toMultipart(),
      decode: (raw) => MenuDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `POST /category/create` — ساخت دسته (#305)؛ پاسخ کل درخت منو.
  Future<MenuDetail> createCategory(CreateCategoryBody body) async {
    final response = await _client.postMultipart<MenuDetail>(
      Endpoints.createMenuCategory,
      fields: body.toMultipart(),
      decode: (raw) => MenuDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `POST /category/update` — تغییر نام دسته (#305)؛ پاسخ کل درخت منو.
  Future<MenuDetail> updateCategory(UpdateCategoryBody body) async {
    final response = await _client.postMultipart<MenuDetail>(
      Endpoints.updateMenuCategory,
      fields: body.toMultipart(),
      decode: (raw) => MenuDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `DELETE /category/:id` — حذف دسته (#305)؛ پاسخ کل درخت منو.
  Future<MenuDetail> deleteCategory(String categoryId) async {
    final response = await _client.delete<MenuDetail>(
      Endpoints.menuCategoryOf(categoryId),
      decode: (raw) => MenuDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }
}
