import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:avyd_mobile/core/orders/order_models.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';

/// دسترسی به سفارش‌های مالک — تنها جایی که endpointهای `order`/`orders` صدا
/// زده می‌شوند.
///
/// بدنه‌ها دقیقاً همان DTO بک‌اند‌اند (`forbidNonWhitelisted` هر فیلد اضافه را
/// ۴۰۰ می‌کند): فهرست فقط `page/limit/status/type/search`، تغییر وضعیت فقط
/// `orderId/to/note?`.
final ordersRepositoryProvider = Provider<OrdersRepository>(
  (ref) => OrdersRepository(ref.watch(apiClientProvider)),
);

class OrdersRepository {
  const OrdersRepository(this._client);

  final ApiClient _client;

  /// `GET /orders` — فهرست صفحه‌ای. فیلترهای خالی فرستاده نمی‌شوند.
  Future<({List<OrderDetail> items, int total})> list({
    String status = '',
    String type = '',
    String search = '',
    int page = 1,
    int limit = 20,
  }) async {
    final query = <String, String>{
      'page': '$page',
      'limit': '$limit',
      if (status.isNotEmpty) 'status': status,
      if (type.isNotEmpty) 'type': type,
      if (search.trim().isNotEmpty) 'search': search.trim(),
    };
    final response = await _client.get<List<Object?>>(
      Endpoints.orders,
      query: query,
      decode: (raw) => raw is List ? raw : const <Object?>[],
    );
    final rows = response.data ?? const <Object?>[];
    final items = rows
        .whereType<Map<String, dynamic>>()
        .map(OrderDetail.fromJson)
        .toList(growable: false);
    return (items: items, total: response.meta?.total ?? items.length);
  }

  /// `GET /orders/summary` — شمارش امروز/فعال/درآمد.
  Future<OrderSummary> summary() async {
    final response = await _client.get<OrderSummary>(
      Endpoints.ordersSummary,
      decode: (raw) => OrderSummary.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `GET /orders/feed` — دلتای زنده + خلاصهٔ سوارشده.
  ///
  /// `OrderFeedPage` عمداً `summary` را نمی‌خواند (تست فید سبک می‌ماند)؛ اینجا
  /// همان map را دوباره برای خلاصه می‌خوانیم.
  Future<({OrderFeedPage page, OrderSummary? summary})> feed({
    String? since,
    String? cursorUpdatedAt,
    String? cursorId,
    int limit = FeedDefaults.pageSize,
  }) async {
    final response = await _client.get<Map<String, dynamic>>(
      Endpoints.ordersFeed,
      query: <String, String>{
        'limit': '$limit',
        if (since != null && since.isNotEmpty) 'since': since,
        // جفت یا هیچ‌کدام؛ نیمهٔ جفت را سرور با ۴۰۰ رد می‌کند.
        if (cursorUpdatedAt != null &&
            cursorUpdatedAt.isNotEmpty &&
            cursorId != null &&
            cursorId.isNotEmpty) ...<String, String>{
          'cursorUpdatedAt': cursorUpdatedAt,
          'cursorId': cursorId,
        },
      },
      decode: asJsonMap,
    );
    final map = response.data ?? const <String, dynamic>{};
    final page = OrderFeedPage.fromJson(map);
    final rawSummary = map['summary'];
    final summary = rawSummary is Map<String, dynamic>
        ? OrderSummary.fromJson(rawSummary)
        : rawSummary is Map
            ? OrderSummary.fromJson(
                rawSummary.map(
                  (key, value) => MapEntry(key.toString(), value),
                ),
              )
            : null;
    return (page: page, summary: summary);
  }

  /// `GET /order/:id` — جزئیات کامل یک سفارش.
  Future<OrderDetail> detail(String id) async {
    final response = await _client.get<OrderDetail>(
      Endpoints.orderOf(id),
      decode: (raw) => OrderDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `POST /order/create` — ساخت سفارش دستی (#225).
  ///
  /// بدنه فقط از `buildManualOrderBody` بیاید: همان کلیدهای مستند
  /// `CreateManualOrderDto` را دارد و هر کلید اضافه ۴۰۰ می‌شود. خطای سرور
  /// مثل بقیهٔ متدها `ApiFailure` است (پیام و `fieldErrors` ترجمه‌شده).
  Future<OrderCreated> createManualOrder(ManualOrderBody body) async {
    final response = await _client.post<OrderCreated>(
      Endpoints.createOrder,
      body: body.toJson(),
      decode: (raw) => OrderCreated.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `POST /order/status` — فقط `{ orderId, to, note? }`.
  ///
  /// `note` خالی فرستاده نمی‌شود تا `MaxLength(500)` روی رشتهٔ خالی هم اعمال
  /// نشود و بدنه دقیقاً همان DTO بماند.
  Future<OrderDetail> changeStatus({
    required String orderId,
    required String to,
    String? note,
  }) async {
    final trimmed = (note ?? '').trim();
    final response = await _client.post<OrderDetail>(
      Endpoints.orderStatus,
      body: <String, dynamic>{
        'orderId': orderId,
        'to': to,
        if (trimmed.isNotEmpty) 'note': trimmed,
      },
      decode: (raw) => OrderDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }
}
