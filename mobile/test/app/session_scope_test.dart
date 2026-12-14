import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:avyd_mobile/app/session_scope.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/auth/user_profile.dart';
import 'package:avyd_mobile/core/debts/debt_models.dart';
import 'package:avyd_mobile/core/debts/debt_pagination.dart';
import 'package:avyd_mobile/core/debts/debts_repository.dart';
import 'package:avyd_mobile/core/device/device_identity.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:avyd_mobile/core/orders/order_models.dart';
import 'package:avyd_mobile/core/orders/orders_repository.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';
import 'package:avyd_mobile/features/assistant/assistant_controller.dart';
import 'package:avyd_mobile/features/debts/debts_controller.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:avyd_mobile/features/orders/orders_controller.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/memory_secure_store.dart';

/// آداپتر جعلی — هیچ شبکهٔ واقعی و هیچ `path_provider`ای در کار نیست.
class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) => handler(options);

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(Object? body) => ResponseBody.fromString(
  jsonEncode(body),
  200,
  headers: <String, List<String>>{
    Headers.contentTypeHeader: <String>[Headers.jsonContentType],
  },
);

Map<String, dynamic> _envelope(Object? data) => <String, dynamic>{
  'success': true,
  'message': 'ok',
  'data': data,
};

/// سرور جعلی: مالک فعلی را از مسیر ورود/خروج نگه می‌دارد تا پاسخ دستیار و
/// سفارش‌ها مثل سرور واقعی مالک‌محور باشد.
class _FakeBackend {
  String? signedInAs;

  Future<ResponseBody> handle(RequestOptions options) async {
    final path = options.path;
    if (path == Endpoints.loginWithPassword) {
      final body = options.data;
      final phone = body is Map<String, dynamic>
          ? body['phonenumber'] as String? ?? ''
          : '';
      signedInAs = phone;
      return _json(
        _envelope(<String, dynamic>{
          'user': <String, dynamic>{
            '_id': 'user-$phone',
            'name': phone,
            'phonenumber': phone,
          },
        }),
      );
    }
    if (path == Endpoints.logout) {
      signedInAs = null;
      return _json(_envelope(null));
    }
    if (path == Endpoints.assistantConversations) {
      final user = signedInAs;
      return _json(
        _envelope(
          user == null
              ? const <Object?>[]
              : <Object?>[
                  <String, dynamic>{
                    'id': 'conv-$user',
                    'title': 'گفتگوی $user',
                    'messageCount': 2,
                    'createdAt': '2026-01-01T00:00:00.000Z',
                    'updatedAt': '2026-01-01T00:00:00.000Z',
                  },
                ],
        ),
      );
    }
    final user = signedInAs;
    if (user != null && path == Endpoints.conversationOf('conv-$user')) {
      return _json(
        _envelope(<String, dynamic>{
          'id': 'conv-$user',
          'title': 'گفتگوی $user',
          'messageCount': 2,
          'createdAt': '2026-01-01T00:00:00.000Z',
          'updatedAt': '2026-01-01T00:00:00.000Z',
          'messages': <Object?>[
            <String, dynamic>{
              'role': 'user',
              'text': 'سؤال $user',
              'createdAt': '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      );
    }
    return _json(_envelope(null));
  }
}

class _FakeOrdersRepository extends OrdersRepository {
  _FakeOrdersRepository(this._backend, ApiClient client) : super(client);

  final _FakeBackend _backend;

  @override
  Future<({OrderFeedPage page, OrderSummary? summary})> feed({
    String? since,
    String? cursorUpdatedAt,
    String? cursorId,
    int limit = FeedDefaults.pageSize,
  }) async {
    final user = _backend.signedInAs;
    final rows = user == null
        ? const <OrderFeedItem>[]
        : <OrderFeedItem>[
            OrderFeedItem(
              id: '$user-order',
              orderNumber: '1',
              type: 'dine_in',
              customerName: 'مشتری',
              status: 'pending',
              total: 1000,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            ),
          ];
    return (
      page: OrderFeedPage(
        serverTime: user == null ? '' : '2026-01-01T00:00:00.${user}Z',
        hasChanges: rows.isNotEmpty,
        updated: rows,
        hasMore: false,
      ),
      summary: null,
    );
  }
}

/// دفتر بدهی هم مالک‌محور است: هر کاربر فقط ردیف خودش را می‌بیند.
class _FakeDebtsRepository extends DebtsRepository {
  _FakeDebtsRepository(this._backend, ApiClient client) : super(client);

  final _FakeBackend _backend;

  @override
  Future<DebtPage> list({
    String search = '',
    int page = 1,
    int limit = DebtPagination.pageSize,
  }) async {
    final user = _backend.signedInAs;
    return DebtPage(
      items: user == null
          ? const <DebtRow>[]
          : <DebtRow>[
              DebtRow.fromJson(<String, dynamic>{
                'orderId': '$user-debt',
                'customerPhone': '0912',
                'customerName': 'مشتری $user',
                'orderNumber': 'A-$user',
                'status': 'served',
                'total': 1000,
                'paid': 0,
                'balance': 1000,
              }),
            ],
      total: user == null ? 0 : 1,
      totals: DebtTotals.empty,
    );
  }
}

/// مرور منو هم مالک‌محور است: نام منوها و درخت آیتم‌ها از کاربر واردشده
/// می‌آید تا نشتی مالک قبلی در تست دیده شود.
class _FakeMenuRepository extends MenuRepository {
  _FakeMenuRepository(this._backend, ApiClient client) : super(client);

  final _FakeBackend _backend;

  @override
  Future<({List<MenuSummary> items, int total})> list({
    int page = 1,
    int limit = 20,
    String search = '',
  }) async {
    final user = _backend.signedInAs;
    final items = user == null
        ? const <MenuSummary>[]
        : <MenuSummary>[MenuSummary(id: '$user-menu', name: 'منوی $user')];
    return (items: items, total: items.length);
  }

  @override
  Future<MenuDetail> detail(String id) async {
    final user = _backend.signedInAs;
    return MenuDetail(
      id: id,
      name: 'منوی ${user ?? '?'}',
      slug: id,
      categories: const <MenuCategory>[],
    );
  }
}

void main() {
  const unknown = SessionState();
  const signedOut = SessionState(status: SessionStatus.signedOut);
  const userA = UserProfile(id: 'a', name: 'A', phonenumber: '1');
  const userB = UserProfile(id: 'b', name: 'B', phonenumber: '2');
  const signedInA = SessionState(status: SessionStatus.signedIn, user: userA);
  const signedInB = SessionState(status: SessionStatus.signedIn, user: userB);

  group('shouldResetSessionScope', () {
    test('خروج و انقضای نشست reset می‌خواهد', () {
      expect(shouldResetSessionScope(signedInA, signedOut), isTrue);
    });

    test('signedOut تکراری reset دوباره نمی‌زند', () {
      expect(shouldResetSessionScope(signedOut, signedOut), isFalse);
    });

    test('ورود کاربر تازه بعد از خروج reset می‌خواهد', () {
      expect(shouldResetSessionScope(signedOut, signedInA), isTrue);
    });

    test('تغییر کاربر در همان حالت reset می‌خواهد', () {
      expect(shouldResetSessionScope(signedInA, signedInB), isTrue);
      expect(shouldResetSessionScope(signedInA, signedInA), isFalse);
    });

    test('بررسی اولیهٔ نشست در شروع اپ reset نمی‌خواهد', () {
      expect(shouldResetSessionScope(null, signedInA), isFalse);
      expect(shouldResetSessionScope(unknown, signedInA), isFalse);
    });
  });

  test(
    'A → logout → B هیچ ردیف یا گفتگویی از مالک قبلی نشان نمی‌دهد',
    () async {
      final backend = _FakeBackend();
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter(backend.handle);
      final apiClient = ApiClient.forTest(dio);
      final container = ProviderContainer.test(
        overrides: [
          apiClientProvider.overrideWithValue(apiClient),
          deviceIdentityProvider.overrideWithValue(
            DeviceIdentity(
              store: MemorySecureKeyValueStore(),
              platformName: 'android',
              random: Random(42),
            ),
          ),
          ordersRepositoryProvider.overrideWithValue(
            _FakeOrdersRepository(backend, apiClient),
          ),
          debtsRepositoryProvider.overrideWithValue(
            _FakeDebtsRepository(backend, apiClient),
          ),
          menuRepositoryProvider.overrideWithValue(
            _FakeMenuRepository(backend, apiClient),
          ),
        ],
      );
      container.read(sessionScopeProvider);

      final session = container.read(sessionControllerProvider.notifier);
      expect(await session.loginWithPassword('A', 'x'), isTrue);

      final orders = container.read(ordersControllerProvider.notifier);
      await orders.start();
      await pumpEventQueue();

      var ordersState = container.read(ordersControllerProvider);
      expect(ordersState.orders.map((row) => row.id), <String>['A-order']);
      expect(ordersState.watermark, isNotNull);

      final assistantA = await container.read(
        assistantControllerProvider.future,
      );
      expect(assistantA.conversations.map((row) => row.id), <String>['conv-A']);
      expect(assistantA.messages.single.text, 'سؤال A');

      await container.read(debtsControllerProvider.notifier).loadInitial();
      expect(
        container.read(debtsControllerProvider).rows.map((row) => row.orderId),
        <String>['A-debt'],
      );

      final menu = container.read(menuBrowseControllerProvider.notifier);
      await menu.loadMenus();
      await menu.openMenu('A-menu');
      expect(
        container
            .read(menuBrowseControllerProvider)
            .menus
            .map((row) => row.name),
        <String>['منوی A'],
      );
      expect(container.read(menuBrowseControllerProvider).menu?.name, 'منوی A');

      await session.logout();
      ordersState = container.read(ordersControllerProvider);
      expect(ordersState.orders, isEmpty);
      expect(ordersState.watermark, isNull);

      // دفتر بدهی هم با invalidate از نو ساخته می‌شود؛ ردیف مالک قبلی نمی‌ماند.
      expect(container.read(debtsControllerProvider).rows, isEmpty);

      // مرور منو هم همین قرارداد را دارد: نام/درخت مالک قبلی نمی‌ماند.
      final menuAfterLogout = container.read(menuBrowseControllerProvider);
      expect(menuAfterLogout.menus, isEmpty);
      expect(menuAfterLogout.menu, isNull);
      expect(menuAfterLogout.menuId, '');

      final assistantAfterLogout = await container.read(
        assistantControllerProvider.future,
      );
      expect(assistantAfterLogout.conversations, isEmpty);
      expect(assistantAfterLogout.messages, isEmpty);

      expect(await session.loginWithPassword('B', 'x'), isTrue);
      await orders.start();
      await pumpEventQueue();

      ordersState = container.read(ordersControllerProvider);
      expect(ordersState.orders.map((row) => row.id), <String>['B-order']);
      expect(ordersState.watermark, isNotNull);

      final assistantB = await container.read(
        assistantControllerProvider.future,
      );
      expect(assistantB.conversations.map((row) => row.id), <String>['conv-B']);
      expect(assistantB.messages.single.text, 'سؤال B');

      await container.read(debtsControllerProvider.notifier).loadInitial();
      expect(
        container.read(debtsControllerProvider).rows.map((row) => row.orderId),
        <String>['B-debt'],
      );

      await container.read(menuBrowseControllerProvider.notifier).loadMenus();
      expect(
        container
            .read(menuBrowseControllerProvider)
            .menus
            .map((row) => row.name),
        <String>['منوی B'],
      );
    },
  );
}
