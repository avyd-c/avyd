import 'dart:async';

import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/orders/order_board.dart';
import 'package:avyd_mobile/core/orders/order_models.dart';
import 'package:avyd_mobile/core/orders/orders_repository.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';
import 'package:avyd_mobile/features/orders/orders_controller.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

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

OrderFeedPage _page(
  String serverTime, {
  bool hasMore = false,
  String? nextCursorUpdatedAt,
  String? nextCursorId,
  List<OrderFeedItem> updated = const <OrderFeedItem>[],
}) => OrderFeedPage(
  serverTime: serverTime,
  hasChanges: updated.isNotEmpty,
  updated: updated,
  hasMore: hasMore,
  nextCursorUpdatedAt: nextCursorUpdatedAt,
  nextCursorId: nextCursorId,
);

typedef _FeedCall = ({
  String? since,
  String? cursorUpdatedAt,
  String? cursorId,
});

typedef _ListCall = ({
  String status,
  String type,
  String search,
  int page,
  int limit,
});

OrderDetail _detail(
  String id, {
  String status = 'pending',
  String? customerPhone,
}) => OrderDetail.fromJson(<String, dynamic>{
  'id': id,
  'orderNumber': 'A-$id',
  'type': 'dine_in',
  'table': '3',
  'customerName': 'علی',
  'customerPhone': customerPhone,
  'status': status,
  'total': 100000,
  'createdAt': '2026-10-26T08:00:00.000Z',
  'updatedAt': '2026-10-26T08:00:00.000Z',
});

List<OrderDetail> _details(Iterable<String> ids) => <OrderDetail>[
  for (final id in ids) _detail(id),
];

/// خطای HTTP واقعی — همان مسیر `ApiFailure.from` که کلاینت می‌سازد.
ApiFailure _httpFailure(int statusCode, {String? message}) => ApiFailure.from(
  statusCode: statusCode,
  body: <String, dynamic>{
    'success': false,
    'statusCode': statusCode,
    'message': message ?? 'خطا',
  },
  transport: DioExceptionType.badResponse,
);

/// قطع اینترنت هم از همان مسیر: بدون پاسخ، خطای اتصال.
ApiFailure _offlineFailure() => ApiFailure.from(
  statusCode: null,
  body: null,
  transport: DioExceptionType.connectionError,
);

class _FakeOrdersRepository extends OrdersRepository {
  _FakeOrdersRepository(
    this.pages, {
    this.failure,
    this.listPages = const <int, ({List<OrderDetail> items, int total})>{},
  }) : super(
         ApiClient.forTest(Dio(BaseOptions(baseUrl: 'http://test.local'))),
       );

  /// پاسخ‌های پشت‌سرهم؛ بعد از آخرین پاسخ، همان پاسخ آخر تکرار می‌شود.
  final List<OrderFeedPage> pages;
  final List<_FeedCall> calls = <_FeedCall>[];

  /// پاسخ فهرست به‌ازای شمارهٔ صفحه؛ صفحهٔ بی‌پاسخ خالی و `total: 0` است.
  final Map<int, ({List<OrderDetail> items, int total})> listPages;
  final List<_ListCall> listCalls = <_ListCall>[];

  /// اگر مقدار داشته باشد، `feed` به‌جای صفحه همین خطا را می‌اندازد.
  ApiFailure? failure;

  /// اگر مقدار داشته باشد، `list` همان خطا را می‌اندازد.
  ApiFailure? listFailure;

  /// خطای غیر ApiFailure (مثل StateError از requireData) برای هر مسیر.
  Object? listError;
  Object? feedError;
  Object? detailError;
  Object? statusError;

  /// اگر مقدار داشته باشد، `feed` تا آزاد شدنش معلق می‌ماند — برای تست
  /// هم‌زمانی.
  Completer<void>? gate;

  /// همان دروازه برای `list` تا پاسخ دیررس بعد از تغییر فیلتر تست شود.
  Completer<void>? listGate;

  int _index = 0;

  @override
  Future<({List<OrderDetail> items, int total})> list({
    String status = '',
    String type = '',
    String search = '',
    int page = 1,
    int limit = 20,
  }) async {
    listCalls.add(
      (status: status, type: type, search: search, page: page, limit: limit),
    );
    final gate = listGate;
    if (gate != null) {
      await gate.future;
    }
    final failure = listFailure;
    if (failure != null) {
      throw failure;
    }
    final unexpected = listError;
    if (unexpected != null) {
      throw unexpected;
    }
    return listPages[page] ?? (items: const <OrderDetail>[], total: 0);
  }

  @override
  Future<OrderDetail> detail(String id) async {
    final unexpected = detailError;
    if (unexpected != null) {
      throw unexpected;
    }
    return _detail(id);
  }

  @override
  Future<OrderDetail> changeStatus({
    required String orderId,
    required String to,
    String? note,
  }) async {
    final unexpected = statusError;
    if (unexpected != null) {
      throw unexpected;
    }
    return _detail(orderId, status: to);
  }

  @override
  Future<OrderSummary> summary() async => OrderSummary.empty;

  @override
  Future<({OrderFeedPage page, OrderSummary? summary})> feed({
    String? since,
    String? cursorUpdatedAt,
    String? cursorId,
    int limit = FeedDefaults.pageSize,
  }) async {
    calls.add(
      (since: since, cursorUpdatedAt: cursorUpdatedAt, cursorId: cursorId),
    );
    final gate = this.gate;
    if (gate != null) {
      await gate.future;
    }
    final failure = this.failure;
    if (failure != null) {
      throw failure;
    }
    final unexpected = feedError;
    if (unexpected != null) {
      throw unexpected;
    }
    final page = pages[_index < pages.length ? _index : pages.length - 1];
    _index += 1;
    return (page: page, summary: null);
  }
}

ProviderContainer _container(_FakeOrdersRepository repository) {
  final container = ProviderContainer.test(
    overrides: [ordersRepositoryProvider.overrideWithValue(repository)],
  );
  addTearDown(container.dispose);
  return container;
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
    final repo = _FakeOrdersRepository(<OrderFeedPage>[page]);
    final container = _container(repo);

    final controller = container.read(ordersControllerProvider.notifier);
    await controller.setFilters(status: 'pending');

    await controller.refresh();

    final orders = container.read(ordersControllerProvider).orders;
    expect(orders.map((item) => item.id), <String>['1']);
  });

  test('جستجوی تلفن، پول بعدی را هم رد می‌کند', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[
        // فید مثل قرارداد واقعی تلفن را نمی‌فرستد؛ همان سفارش با وضعیت تازه.
        _page('t1', updated: <OrderFeedItem>[_row('1', status: 'ready')]),
      ],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (
          items: <OrderDetail>[_detail('1', customerPhone: '09123456789')],
          total: 1,
        ),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    await controller.setFilters(search: '09123456789');
    expect(container.read(ordersControllerProvider).orders, hasLength(1));

    await controller.refresh();

    final state = container.read(ordersControllerProvider);
    expect(state.orders.map((row) => row.id), <String>['1']);
    expect(state.orders.single.customerPhone, '09123456789');
    expect(state.orders.single.status, 'ready');
  });

  test('جستجوی بلندتر از سقف با ۸۰ کاراکتر به repository می‌رسد (#507)', () async {
    final repo = _FakeOrdersRepository(<OrderFeedPage>[_page('t1')]);
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    expect(await controller.setFilters(search: 'x' * 100), isTrue);

    // سقف ListOrdersDto: طولانی‌تر از ۸۰ کاراکتر به سرور نمی‌رود.
    expect(repo.listCalls.single.search, hasLength(80));
    expect(container.read(ordersControllerProvider).search, hasLength(80));
  });

  test('چندصفحه‌ای: همان since و کِرسر صفحهٔ قبل، نه درخواست تکراری', () async {
    final repo = _FakeOrdersRepository(<OrderFeedPage>[
      _page('t0'), // یک دور کامل: since = t0
      _page(
        't1',
        hasMore: true,
        nextCursorUpdatedAt: 'u1',
        nextCursorId: 'c1',
        updated: <OrderFeedItem>[_row('1')],
      ),
      _page(
        't2',
        hasMore: true,
        nextCursorUpdatedAt: 'u2',
        nextCursorId: 'c2',
        updated: <OrderFeedItem>[_row('2')],
      ),
      _page('t3', updated: <OrderFeedItem>[_row('3')]),
    ]);
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.refresh();
    repo.calls.clear();

    await controller.refresh();

    expect(repo.calls.map((call) => call.since), <String?>['t0', 't0', 't0']);
    expect(repo.calls.map((call) => call.cursorUpdatedAt), <String?>[
      null,
      'u1',
      'u2',
    ]);
    expect(repo.calls.map((call) => call.cursorId), <String?>[
      null,
      'c1',
      'c2',
    ]);
    final state = container.read(ordersControllerProvider);
    // نشانه به serverTimeِ اولین صفحهٔ قدم می‌رسد، نه آخرین.
    expect(state.watermark, 't1');
    expect(state.hasMore, isFalse);
    expect(state.orders.map((row) => row.id), containsAll(<String>['1', '2', '3']));
  });

  test('سرور قدیمی: hasMore بدون کِرسر حلقه را قطع می‌کند و since می‌ماند', () async {
    final repo = _FakeOrdersRepository(<OrderFeedPage>[
      _page('t0'),
      _page('t1', hasMore: true), // پاسخ قدیمی: بدون nextCursor*
      _page('t2'),
    ]);
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.refresh();
    repo.calls.clear();

    await controller.refresh();

    expect(repo.calls, hasLength(1));
    expect(repo.calls.single.since, 't0');
    expect(repo.calls.single.cursorUpdatedAt, isNull);
    expect(container.read(ordersControllerProvider).watermark, 't0');

    repo.calls.clear();
    await controller.refresh();
    expect(repo.calls.single.since, 't0');
    expect(repo.calls.single.cursorId, isNull);
  });

  test('سقف ۱۰ صفحه: دور بعد از کِرسر صفحهٔ دهم ادامه می‌دهد', () async {
    final pages = <OrderFeedPage>[
      for (var i = 1; i <= 12; i++)
        _page(
          't$i',
          hasMore: true,
          nextCursorUpdatedAt: 'u$i',
          nextCursorId: 'c$i',
        ),
      _page('t13'),
    ];
    final repo = _FakeOrdersRepository(pages);
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    await controller.refresh(); // سقف: ۱۰ درخواست

    expect(repo.calls, hasLength(10));
    expect(repo.calls.map((call) => call.cursorId), <String?>[
      null,
      'c1',
      'c2',
      'c3',
      'c4',
      'c5',
      'c6',
      'c7',
      'c8',
      'c9',
    ]);
    // هیچ دو درخواستی یکسان نیستند.
    for (var i = 1; i < repo.calls.length; i++) {
      expect(repo.calls[i], isNot(repo.calls[i - 1]));
    }

    repo.calls.clear();
    await controller.refresh();

    // از کِرسر صفحهٔ دهم ادامه می‌دهد، نه از صفحهٔ اول.
    expect(repo.calls.first.cursorId, 'c10');
    expect(repo.calls.first.cursorUpdatedAt, 'u10');
    expect(repo.calls.first.since, isNull);
  });

  test('تعویض نشست، قدم را پاک می‌کند', () async {
    final repo = _FakeOrdersRepository(<OrderFeedPage>[
      _page('t0'),
      _page('t1', hasMore: true, nextCursorUpdatedAt: 'u1', nextCursorId: 'c1'),
      _page('t2'),
    ]);
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.refresh();
    await controller.refresh(); // قدم باز است: since=t0 و کِرسر u1/c1

    controller.resetForSession();
    repo.calls.clear();
    await controller.refresh();

    expect(repo.calls.single.since, isNull);
    expect(repo.calls.single.cursorUpdatedAt, isNull);
    expect(repo.calls.single.cursorId, isNull);
    expect(container.read(ordersControllerProvider).watermark, 't2');
  });

  test('ردیف مرزی تکراری، دو سطر نمی‌سازد و آخرین وضعیت می‌ماند', () async {
    final repo = _FakeOrdersRepository(<OrderFeedPage>[
      _page(
        't1',
        hasMore: true,
        nextCursorUpdatedAt: 'u1',
        nextCursorId: 'c1',
        updated: <OrderFeedItem>[_row('1'), _row('2')],
      ),
      _page(
        't2',
        updated: <OrderFeedItem>[_row('2', status: 'ready'), _row('3')],
      ),
    ]);
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    await controller.refresh();

    final orders = container.read(ordersControllerProvider).orders;
    expect(orders.map((row) => row.id), <String>['1', '2', '3']);
    expect(orders.firstWhere((row) => row.id == '2').status, 'ready');
  });

  test('۴۰۳ پلن‌گیت در state می‌ماند و راهنمای ارتقا می‌خواهد', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      failure: _httpFailure(
        403,
        message: 'پلن فعلی شما امکان این عملیات را نمی‌دهد.',
      ),
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    final ok = await controller.refresh();

    expect(ok, isFalse);
    final state = container.read(ordersControllerProvider);
    expect(state.failure?.statusCode, 403);
    expect(state.planLimited, isTrue);
    expect(state.orders, isEmpty);
    expect(state.online, isTrue);
    expect(state.loading, isFalse);
    expect(state.refreshing, isFalse);
  });

  test('۵۰۰ سرور در state می‌ماند ولی راهنمای ارتقا ندارد', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      failure: _httpFailure(500),
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    final ok = await controller.refresh();

    expect(ok, isFalse);
    final state = container.read(ordersControllerProvider);
    expect(state.failure?.kind, FailureKind.server);
    expect(state.planLimited, isFalse);
    expect(state.online, isTrue);
  });

  test('آفلاین مثل قبل فقط online را می‌بندد، نه بنر خطا', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      failure: _offlineFailure(),
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    final ok = await controller.refresh();

    expect(ok, isFalse);
    final state = container.read(ordersControllerProvider);
    expect(state.online, isFalse);
    expect(state.failure, isNull);
  });

  test('۴۲۹ مثل قبل throttled است و failure نمی‌سازد', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      failure: _httpFailure(429),
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    final ok = await controller.refresh();

    expect(ok, isFalse);
    final state = container.read(ordersControllerProvider);
    expect(state.failure, isNull);
    expect(state.online, isTrue);
  });

  test('دور موفق بعدی، failure را پاک می‌کند', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[_page('t1', updated: <OrderFeedItem>[_row('1')])],
      failure: _httpFailure(500),
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.refresh();
    expect(container.read(ordersControllerProvider).failure, isNotNull);

    repo.failure = null;
    final ok = await controller.refresh();

    expect(ok, isTrue);
    final state = container.read(ordersControllerProvider);
    expect(state.failure, isNull);
    expect(state.orders.map((row) => row.id), <String>['1']);
  });

  test('کشیدن دوباره در حین تازه‌سازی، درخواست دوم نمی‌زند و refreshing را زود خاموش نمی‌کند', () async {
    final gate = Completer<void>();
    final repo = _FakeOrdersRepository(<OrderFeedPage>[_page('t1')]);
    repo.gate = gate;
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    final first = controller.refresh();
    final second = controller.refresh();
    // یک چرخهٔ رویداد تا دور دوم (اگر جدا اجرا می‌شد) بنشیند.
    await Future<void>.delayed(Duration.zero);

    expect(repo.calls, hasLength(1));
    expect(container.read(ordersControllerProvider).refreshing, isTrue);

    gate.complete();
    expect(await first, isTrue);
    expect(await second, isTrue);

    expect(repo.calls, hasLength(1));
    expect(container.read(ordersControllerProvider).refreshing, isFalse);
  });

  test('loadMore صفحهٔ بعد را با page/limit می‌خواهد و روی total می‌ایستد', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (
          items: _details(<String>[for (var i = 1; i <= 20; i++) '$i']),
          total: 25,
        ),
        // مرز صفحه‌ها سفارش ۲۰ را دوباره می‌آورد؛ نباید دو سطر شود.
        2: (items: _details(<String>['20', '21', '22', '23', '24', '25']), total: 25),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    expect(await controller.loadInitial(includeSummary: false), isTrue);
    var state = container.read(ordersControllerProvider);
    expect(state.orders, hasLength(20));
    expect(state.page, 1);
    expect(state.hasMore, isTrue);

    expect(await controller.loadMore(), isTrue);
    state = container.read(ordersControllerProvider);
    expect(repo.listCalls.map((call) => call.page), <int>[1, 2]);
    expect(repo.listCalls.last.limit, OrderBoard.listPageSize);
    expect(state.orders, hasLength(25));
    expect(state.page, 2);
    expect(state.hasMore, isFalse);

    // total پوشش داده شده است؛ درخواست سوم نمی‌رود.
    expect(await controller.loadMore(), isFalse);
    expect(repo.listCalls, hasLength(2));
  });

  test('صفحهٔ ناموفق ردیف‌ها را نگه می‌دارد و با تلاش دوباره ادامه می‌دهد', () async {
    final firstPage = <String>[for (var i = 1; i <= 20; i++) '$i'];
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (items: _details(firstPage), total: 21),
        2: (items: _details(<String>['21']), total: 21),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.loadInitial(includeSummary: false);

    repo.listFailure = _httpFailure(500);
    expect(await controller.loadMore(), isFalse);
    var state = container.read(ordersControllerProvider);
    expect(state.orders, hasLength(20));
    expect(state.loadMoreFailure?.kind, FailureKind.server);
    expect(state.loadingMore, isFalse);

    repo.listFailure = null;
    expect(await controller.loadMore(), isTrue);
    state = container.read(ordersControllerProvider);
    expect(state.loadMoreFailure, isNull);
    expect(state.orders, hasLength(21));
    expect(state.orders.last.id, '21');
    expect(state.hasMore, isFalse);
  });

  test('تغییر فیلتر صفحه را به ۱ برمی‌گرداند و ردیف‌های کهنه را پاک می‌کند', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (
          items: _details(<String>[for (var i = 1; i <= 20; i++) '$i']),
          total: 25,
        ),
        2: (items: _details(<String>['21', '22', '23', '24', '25']), total: 25),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.loadInitial(includeSummary: false);
    await controller.loadMore();
    expect(container.read(ordersControllerProvider).orders, hasLength(25));

    repo.listPages[1] = (items: _details(<String>['1', '2']), total: 25);
    await controller.setFilters(status: 'ready');

    final state = container.read(ordersControllerProvider);
    expect(repo.listCalls.last.page, 1);
    expect(repo.listCalls.last.status, 'ready');
    expect(state.page, 1);
    expect(state.orders.map((row) => row.id), <String>['1', '2']);
    expect(state.hasMore, isTrue);
  });

  test('۴۵ ردیف با limit ۲۰: سه درخواست و توقف قبل از صفحهٔ ۴', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (
          items: _details(<String>[for (var i = 1; i <= 20; i++) '$i']),
          total: 45,
        ),
        2: (
          items: _details(<String>[for (var i = 21; i <= 40; i++) '$i']),
          total: 45,
        ),
        3: (items: _details(<String>['41', '42', '43', '44', '45']), total: 45),
        4: (items: _details(<String>['46']), total: 45),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);

    expect(await controller.loadInitial(includeSummary: false), isTrue);
    expect(await controller.loadMore(), isTrue);
    expect(await controller.loadMore(), isTrue);
    // صفحهٔ ۳ آخرین ردیف‌ها را داد؛ صفحهٔ ۴ نباید خوانده شود.
    expect(await controller.loadMore(), isFalse);

    expect(repo.listCalls.map((call) => call.page), <int>[1, 2, 3]);
    final state = container.read(ordersControllerProvider);
    expect(state.orders, hasLength(45));
    expect(state.page, 3);
    expect(state.hasMore, isFalse);
  });

  test('خروج ردیف از فیلتر، صفحه‌بندی را از سر می‌خواند', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[
        _page('t1'),
        _page('t2', updated: <OrderFeedItem>[_row('1', status: 'ready')]),
      ],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (
          items: _details(<String>[for (var i = 1; i <= 20; i++) '$i']),
          total: 25,
        ),
        2: (items: _details(<String>['21', '22', '23', '24', '25']), total: 25),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.refresh();
    await controller.setFilters(status: 'pending');
    await controller.loadMore();
    expect(container.read(ordersControllerProvider).page, 2);

    // فید وضعیت سفارش ۱ را عوض می‌کند و از فیلتر pending بیرون می‌رود.
    await controller.refresh();

    final state = container.read(ordersControllerProvider);
    expect(state.page, 0);
    expect(state.hasMore, isFalse);
    expect(state.orders.map((row) => row.id), isNot(contains('1')));
  });

  test('loadMore بدون فهرست اولیه، صفحهٔ ۱ را می‌آورد و با ردیف‌های فید ادغام می‌کند', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[
        _page('t1', updated: <OrderFeedItem>[_row('1')]),
      ],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (items: _details(<String>['1', '2']), total: 2),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.refresh();

    expect(await controller.loadMore(), isTrue);

    final state = container.read(ordersControllerProvider);
    expect(repo.listCalls.single.page, 1);
    expect(state.page, 1);
    expect(state.orders.map((row) => row.id), <String>['1', '2']);
    expect(state.hasMore, isFalse);
  });

  test('پول فید، ادامهٔ فهرست را پاک نمی‌کند', () async {
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[_page('t1')],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (
          items: _details(<String>[for (var i = 1; i <= 20; i++) '$i']),
          total: 21,
        ),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.loadInitial(includeSummary: false);
    expect(container.read(ordersControllerProvider).hasMore, isTrue);

    await controller.refresh();

    final state = container.read(ordersControllerProvider);
    expect(state.page, 1);
    expect(state.hasMore, isTrue);
  });

  test('پاسخ دیررس صفحهٔ قبل بعد از تغییر فیلتر اعمال نمی‌شود', () async {
    final gate = Completer<void>();
    final repo = _FakeOrdersRepository(
      <OrderFeedPage>[],
      listPages: <int, ({List<OrderDetail> items, int total})>{
        1: (
          items: _details(<String>[for (var i = 1; i <= 20; i++) '$i']),
          total: 21,
        ),
        2: (items: _details(<String>['21']), total: 21),
      },
    );
    final container = _container(repo);
    final controller = container.read(ordersControllerProvider.notifier);
    await controller.loadInitial(includeSummary: false);

    repo.listGate = gate;
    final pending = controller.loadMore();
    await Future<void>.delayed(Duration.zero);
    repo.listGate = null;

    await controller.setFilters(status: 'ready');

    gate.complete();
    expect(await pending, isFalse);
    final state = container.read(ordersControllerProvider);
    // صفحهٔ ۲ ('21') بعد از فیلتر تازه اعمال نمی‌شود.
    expect(state.orders, hasLength(20));
    expect(state.orders.map((row) => row.id), isNot(contains('21')));
    expect(state.page, 1);
  });

  group('خطای غیر ApiFailure پرچم‌ها را رها می‌کند (#386)', () {
    test('فهرست: loading خاموش و failure می‌نشیند', () async {
      final repo = _FakeOrdersRepository(<OrderFeedPage>[])
        ..listError = StateError('ApiResponse.data was null');
      final container = _container(repo);
      final controller = container.read(ordersControllerProvider.notifier);

      expect(await controller.loadInitial(includeSummary: false), isFalse);

      final state = container.read(ordersControllerProvider);
      expect(state.loading, isFalse);
      expect(state.refreshing, isFalse);
      expect(state.failure?.kind, FailureKind.unknown);
    });

    test('جزئیات: detailLoading خاموش و detailFailure می‌نشیند', () async {
      final repo = _FakeOrdersRepository(<OrderFeedPage>[])
        ..detailError = const FormatException('bad body');
      final container = _container(repo);
      final controller = container.read(ordersControllerProvider.notifier);

      expect(await controller.selectOrder('1'), isFalse);

      final state = container.read(ordersControllerProvider);
      expect(state.detailLoading, isFalse);
      expect(state.detailFailure?.kind, FailureKind.unknown);
    });

    test('تغییر وضعیت: statusChanging پاک و statusFailure می‌نشیند', () async {
      final repo = _FakeOrdersRepository(<OrderFeedPage>[])
        ..statusError = StateError('ApiResponse.data was null');
      final container = _container(repo);
      final controller = container.read(ordersControllerProvider.notifier);

      expect(await controller.changeStatus(orderId: '1', to: 'ready'), isFalse);

      final state = container.read(ordersControllerProvider);
      expect(state.statusChanging, '');
      expect(state.statusFailure?.kind, FailureKind.unknown);
    });

    test('فید: refreshing و loading خاموش می‌شوند', () async {
      final repo = _FakeOrdersRepository(<OrderFeedPage>[])
        ..feedError = StateError('ApiResponse.data was null');
      final container = _container(repo);
      final controller = container.read(ordersControllerProvider.notifier);

      expect(await controller.refresh(), isFalse);

      final state = container.read(ordersControllerProvider);
      expect(state.refreshing, isFalse);
      expect(state.loading, isFalse);
      expect(state.failure?.kind, FailureKind.unknown);
    });
  });
}
