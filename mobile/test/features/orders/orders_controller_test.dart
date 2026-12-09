import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/orders/order_models.dart';
import 'package:avyd_mobile/core/orders/orders_repository.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';
import 'package:avyd_mobile/features/orders/orders_controller.dart';

OrderFeedItem _row(String id, {String status = 'pending'}) =>
    OrderFeedItem.fromJson(<String, dynamic>{
      'id': id,
      'orderNumber': 'A-$id',
      'type': 'dine_in',
      'table': '3',
      'customerName': 'علی',
      'status': status,
      'total': 100000,
      'createdAt': '2026-10-26T08:00:00.000Z',
      'updatedAt': '2026-10-26T08:00:00.000Z',
    });

class _FakeOrdersRepository extends OrdersRepository {
  _FakeOrdersRepository(this.page)
      : super(
          ApiClient.forTest(
            Dio(BaseOptions(baseUrl: 'http://test.local')),
          ),
        );

  final OrderFeedPage page;

  @override
  Future<({List<OrderDetail> items, int total})> list({
    String status = '',
    String type = '',
    String search = '',
    int page = 1,
    int limit = 20,
  }) async =>
      (items: const <OrderDetail>[], total: 0);

  @override
  Future<OrderSummary> summary() async => OrderSummary.empty;

  @override
  Future<({OrderFeedPage page, OrderSummary? summary})> feed({
    String? since,
    int limit = FeedDefaults.pageSize,
  }) async =>
      (page: page, summary: null);
}

void main() {
  test('poll with active filter keeps only matching rows', () async {
    final page = OrderFeedPage(
      serverTime: 't1',
      hasChanges: true,
      updated: <OrderFeedItem>[
        _row('1', status: 'pending'),
        _row('2', status: 'ready'),
      ],
      hasMore: false,
    );
    final repo = _FakeOrdersRepository(page);
    final container = ProviderContainer.test(
      overrides: [ordersRepositoryProvider.overrideWithValue(repo)],
    );
    addTearDown(container.dispose);

    final controller = container.read(ordersControllerProvider.notifier);
    await controller.setFilters(status: 'pending');

    await controller.refresh();

    final orders = container.read(ordersControllerProvider).orders;
    expect(orders.map((item) => item.id), <String>['1']);
  });
}
