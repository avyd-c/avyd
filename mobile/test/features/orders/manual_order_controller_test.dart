import 'dart:async';

import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:avyd_mobile/core/orders/orders_repository.dart';
import 'package:avyd_mobile/features/orders/manual_order_controller.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

const String _menuId = '22222222-2222-4222-8222-222222222222';
const String _otherMenuId = '33333333-3333-4333-8333-333333333333';
const String _itemId = '11111111-1111-4111-8111-111111111111';

MenuDetail _menu(String id, {List<MenuItem>? items}) => MenuDetail(
  id: id,
  name: 'منوی $id',
  slug: 'menu-$id',
  categories: <MenuCategory>[
    MenuCategory(
      id: 'cat-1',
      name: 'نوشیدنی',
      items:
          items ??
          <MenuItem>[
            const MenuItem(
              id: _itemId,
              name: 'چای',
              price: 50000,
              available: true,
            ),
          ],
    ),
  ],
);

MenuSummary _summary(String id) => MenuSummary(id: id, name: 'منوی $id');

ApiFailure _httpFailure(int statusCode, {String? message}) => ApiFailure.from(
  statusCode: statusCode,
  body: <String, dynamic>{
    'success': false,
    'statusCode': statusCode,
    'message': message ?? 'خطا',
  },
  transport: DioExceptionType.badResponse,
);

class _FakeMenuRepository extends MenuRepository {
  _FakeMenuRepository()
    : super(ApiClient.forTest(Dio(BaseOptions(baseUrl: 'http://test.local'))));

  List<MenuSummary> menus = <MenuSummary>[_summary(_menuId)];
  int total = 1;

  /// پاسخ صریح جزئیات؛ `null` یعنی همان id درخواستی با درخت پیش‌فرض.
  MenuDetail? menu;
  ApiFailure? listFailure;
  ApiFailure? detailFailure;

  /// اگر پر باشد، `detail` تا آزاد شدنش معلق می‌ماند.
  Completer<void>? detailGate;

  final List<({int page, int limit, String search})> listCalls =
      <({int page, int limit, String search})>[];
  final List<String> detailCalls = <String>[];

  @override
  Future<({List<MenuSummary> items, int total})> list({
    int page = 1,
    int limit = 20,
    String search = '',
  }) async {
    listCalls.add((page: page, limit: limit, search: search));
    final failure = listFailure;
    if (failure != null) {
      throw failure;
    }
    return (items: menus, total: total);
  }

  @override
  Future<MenuDetail> detail(String id) async {
    detailCalls.add(id);
    final gate = detailGate;
    if (gate != null) {
      await gate.future;
    }
    final failure = detailFailure;
    if (failure != null) {
      throw failure;
    }
    return menu ?? _menu(id);
  }
}

class _FakeOrdersRepository extends OrdersRepository {
  _FakeOrdersRepository()
    : super(ApiClient.forTest(Dio(BaseOptions(baseUrl: 'http://test.local'))));

  ApiFailure? createFailure;

  /// اگر پر باشد، `createManualOrder` تا آزاد شدنش معلق می‌ماند.
  Completer<void>? createGate;

  final List<ManualOrderBody> created = <ManualOrderBody>[];

  @override
  Future<OrderCreated> createManualOrder(ManualOrderBody body) async {
    created.add(body);
    final gate = createGate;
    if (gate != null) {
      await gate.future;
    }
    final failure = createFailure;
    if (failure != null) {
      throw failure;
    }
    return const OrderCreated(
      id: 'order-1',
      orderNumber: 'A-1',
      status: 'pending',
      total: 100000,
      createdAt: '2026-12-14T20:00:00.000Z',
    );
  }
}

ProviderContainer _container(
  _FakeMenuRepository menuRepository,
  _FakeOrdersRepository ordersRepository,
) {
  final container = ProviderContainer.test(
    overrides: [
      menuRepositoryProvider.overrideWithValue(menuRepository),
      ordersRepositoryProvider.overrideWithValue(ordersRepository),
    ],
  );
  addTearDown(container.dispose);
  return container;
}

ManualOrderInput _input({
  String customerName = 'علی',
  String type = 'takeaway',
  String table = '',
  String customerPhone = '',
  String paymentMethod = '',
  bool isEmployee = false,
}) => ManualOrderInput(
  items: const <ManualOrderLineInput>[
    ManualOrderLineInput(menuItemId: _itemId, qty: 1),
  ],
  type: type,
  customerName: customerName,
  table: table,
  customerPhone: customerPhone,
  paymentMethod: paymentMethod,
  isEmployee: isEmployee,
);

void main() {
  test('بارگذاری منوها اولین منو را انتخاب و درختش را می‌خواند', () async {
    final menuRepository = _FakeMenuRepository()
      ..menus = <MenuSummary>[_summary(_menuId), _summary(_otherMenuId)];
    final container = _container(menuRepository, _FakeOrdersRepository());
    final controller = container.read(manualOrderControllerProvider.notifier);

    final ok = await controller.loadMenus();

    expect(ok, isTrue);
    expect(menuRepository.listCalls.single.limit, 100);
    final state = container.read(manualOrderControllerProvider);
    expect(state.menus, hasLength(2));
    expect(state.menuId, _menuId);
    expect(state.menu?.id, _menuId);
    expect(state.menusLoading, isFalse);
    expect(state.menuLoading, isFalse);
  });

  test('منوی خالی: بدون انتخاب و بدون درخواست جزئیات', () async {
    final menuRepository = _FakeMenuRepository()
      ..menus = <MenuSummary>[]
      ..total = 0;
    final container = _container(menuRepository, _FakeOrdersRepository());
    final controller = container.read(manualOrderControllerProvider.notifier);

    await controller.loadMenus();

    final state = container.read(manualOrderControllerProvider);
    expect(state.menus, isEmpty);
    expect(state.menuId, '');
    expect(state.menu, isNull);
    expect(state.menusLoaded, isTrue);
    expect(menuRepository.detailCalls, isEmpty);
  });

  test('شکست فهرست در state می‌ماند و تلاش دوباره پاکش می‌کند', () async {
    final menuRepository = _FakeMenuRepository()
      ..listFailure = _httpFailure(500);
    final container = _container(menuRepository, _FakeOrdersRepository());
    final controller = container.read(manualOrderControllerProvider.notifier);

    expect(await controller.loadMenus(), isFalse);
    expect(
      container.read(manualOrderControllerProvider).menusFailure?.kind,
      FailureKind.server,
    );

    menuRepository.listFailure = null;
    expect(await controller.loadMenus(), isTrue);

    final state = container.read(manualOrderControllerProvider);
    expect(state.menusFailure, isNull);
    expect(state.menus, isNotEmpty);
  });

  test(
    'شکست جزئیات منو، منوی قبلی را نگه نمی‌دارد و قابل تلاش دوباره است',
    () async {
      final menuRepository = _FakeMenuRepository();
      final container = _container(menuRepository, _FakeOrdersRepository());
      final controller = container.read(manualOrderControllerProvider.notifier);
      await controller.loadMenus();

      menuRepository.detailFailure = _httpFailure(404);
      expect(await controller.selectMenu(_otherMenuId), isFalse);

      var state = container.read(manualOrderControllerProvider);
      expect(state.menuId, _otherMenuId);
      expect(state.menu, isNull);
      expect(state.menuFailure?.statusCode, 404);
      expect(state.menuLoading, isFalse);

      menuRepository
        ..detailFailure = null
        ..menu = _menu(_otherMenuId);
      expect(await controller.reloadMenu(), isTrue);

      state = container.read(manualOrderControllerProvider);
      expect(state.menu?.id, _otherMenuId);
      expect(state.menuFailure, isNull);
    },
  );

  test('پاسخ دیررس منوی قبلی روی انتخاب تازه نمی‌نشیند', () async {
    final gate = Completer<void>();
    final menuRepository = _FakeMenuRepository()..detailGate = gate;
    final container = _container(menuRepository, _FakeOrdersRepository());
    final controller = container.read(manualOrderControllerProvider.notifier);

    final first = controller.selectMenu(_menuId);
    await Future<void>.delayed(Duration.zero);
    menuRepository.detailGate = null;
    final second = controller.selectMenu(_otherMenuId);

    gate.complete();
    expect(await first, isFalse);
    expect(await second, isTrue);
    expect(
      container.read(manualOrderControllerProvider).menu?.id,
      _otherMenuId,
    );
  });

  test(
    'ورودی نامعتبر خطاهای فیلد را نشان می‌دهد و درخواستی نمی‌فرستد',
    () async {
      final ordersRepository = _FakeOrdersRepository();
      final container = _container(_FakeMenuRepository(), ordersRepository);
      final controller = container.read(manualOrderControllerProvider.notifier);

      final outcome = await controller.submit(
        _input(customerName: '', type: 'dine_in'),
      );

      expect(outcome, ManualOrderSubmitOutcome.invalid);
      final state = container.read(manualOrderControllerProvider);
      expect(
        state.validationErrors.map((error) => error.field),
        containsAll(<String>['customerName', 'table']),
      );
      expect(ordersRepository.created, isEmpty);
      expect(state.submitting, isFalse);
    },
  );

  test('ثبت موفق سفارش ساخته‌شده را نگه می‌دارد', () async {
    final ordersRepository = _FakeOrdersRepository();
    final container = _container(_FakeMenuRepository(), ordersRepository);
    final controller = container.read(manualOrderControllerProvider.notifier);

    final outcome = await controller.submit(_input());

    expect(outcome, ManualOrderSubmitOutcome.success);
    final state = container.read(manualOrderControllerProvider);
    expect(state.created?.id, 'order-1');
    expect(state.submitting, isFalse);
    expect(state.submitFailure, isNull);
    expect(ordersRepository.created.single.customerName, 'علی');
  });

  test(
    'شکست شبکه خط را نگه می‌دارد و تلاش دوباره همان بدنه را می‌فرستد',
    () async {
      final ordersRepository = _FakeOrdersRepository()
        ..createFailure = _httpFailure(500);
      final container = _container(_FakeMenuRepository(), ordersRepository);
      final controller = container.read(manualOrderControllerProvider.notifier);
      final input = _input(customerName: 'سارا', customerPhone: '09123456789');

      expect(await controller.submit(input), ManualOrderSubmitOutcome.failed);
      var state = container.read(manualOrderControllerProvider);
      expect(state.submitFailure?.kind, FailureKind.server);
      expect(state.created, isNull);
      expect(state.submitting, isFalse);

      ordersRepository.createFailure = null;
      expect(await controller.submit(input), ManualOrderSubmitOutcome.success);

      state = container.read(manualOrderControllerProvider);
      expect(state.submitFailure, isNull);
      expect(state.created?.id, 'order-1');
      expect(
        ordersRepository.created.map((body) => body.customerName),
        <String>['سارا', 'سارا'],
      );
      expect(
        ordersRepository.created.map((body) => body.customerPhone),
        <String>['09123456789', '09123456789'],
      );
    },
  );

  test('دوبار ارسال در حین درخواست، درخواست دوم نمی‌زند', () async {
    final gate = Completer<void>();
    final ordersRepository = _FakeOrdersRepository()..createGate = gate;
    final container = _container(_FakeMenuRepository(), ordersRepository);
    final controller = container.read(manualOrderControllerProvider.notifier);

    final first = controller.submit(_input());
    final second = await controller.submit(_input());

    expect(second, ManualOrderSubmitOutcome.busy);
    expect(ordersRepository.created, hasLength(1));
    expect(container.read(manualOrderControllerProvider).submitting, isTrue);

    gate.complete();
    expect(await first, ManualOrderSubmitOutcome.success);
    expect(ordersRepository.created, hasLength(1));
    expect(container.read(manualOrderControllerProvider).submitting, isFalse);
  });

  test('کارمند بدون روش پرداخت رد می‌شود؛ مالک بدون آن می‌فرستد', () async {
    final ordersRepository = _FakeOrdersRepository();
    final container = _container(_FakeMenuRepository(), ordersRepository);
    final controller = container.read(manualOrderControllerProvider.notifier);

    expect(
      await controller.submit(_input(isEmployee: true)),
      ManualOrderSubmitOutcome.invalid,
    );
    expect(ordersRepository.created, isEmpty);

    expect(await controller.submit(_input()), ManualOrderSubmitOutcome.success);
    expect(ordersRepository.created.single.paymentMethod, isNull);
    expect(ordersRepository.created.single.cashRegisterId, isNull);
  });

  test(
    'بارگذاری دوبارهٔ منوها انتخاب فعلی را نگه می‌دارد و جزئیات را دوباره نمی‌گیرد',
    () async {
      final menuRepository = _FakeMenuRepository()
        ..menus = <MenuSummary>[_summary(_menuId), _summary(_otherMenuId)];
      final container = _container(menuRepository, _FakeOrdersRepository());
      final controller = container.read(manualOrderControllerProvider.notifier);
      await controller.loadMenus();
      await controller.selectMenu(_otherMenuId);
      menuRepository.detailCalls.clear();

      await controller.loadMenus();

      final state = container.read(manualOrderControllerProvider);
      expect(state.menuId, _otherMenuId);
      expect(state.menu?.id, _otherMenuId);
      expect(menuRepository.detailCalls, isEmpty);
    },
  );

  test('clearSubmitFailure سفارش ساخته‌شده را نگه می‌دارد', () async {
    final container = _container(
      _FakeMenuRepository(),
      _FakeOrdersRepository(),
    );
    final controller = container.read(manualOrderControllerProvider.notifier);
    await controller.submit(_input());
    expect(container.read(manualOrderControllerProvider).created, isNotNull);

    controller.clearSubmitFailure();

    final state = container.read(manualOrderControllerProvider);
    expect(state.created?.id, 'order-1');
    expect(state.submitFailure, isNull);
  });

  test('پاسخ دیررس ثبت بعد از reset سفارش کهنه را نمی‌نشاند', () async {
    final gate = Completer<void>();
    final ordersRepository = _FakeOrdersRepository()..createGate = gate;
    final container = _container(_FakeMenuRepository(), ordersRepository);
    final controller = container.read(manualOrderControllerProvider.notifier);

    final pending = controller.submit(_input());
    await Future<void>.delayed(Duration.zero);
    expect(container.read(manualOrderControllerProvider).submitting, isTrue);

    controller.reset();
    gate.complete();

    expect(await pending, ManualOrderSubmitOutcome.failed);
    final state = container.read(manualOrderControllerProvider);
    expect(state.created, isNull);
    expect(state.submitting, isFalse);
  });

  test('ویرایش فرم خطاهای اعتبارسنجی قبلی را پاک می‌کند', () async {
    final container = _container(
      _FakeMenuRepository(),
      _FakeOrdersRepository(),
    );
    final controller = container.read(manualOrderControllerProvider.notifier);
    await controller.submit(_input(customerName: ''));
    expect(
      container.read(manualOrderControllerProvider).validationErrors,
      isNotEmpty,
    );

    controller.clearValidationErrors();

    expect(
      container.read(manualOrderControllerProvider).validationErrors,
      isEmpty,
    );
  });

  test('reset خطاها و سفارش ساخته‌شده را پاک می‌کند', () async {
    final container = _container(
      _FakeMenuRepository(),
      _FakeOrdersRepository(),
    );
    final controller = container.read(manualOrderControllerProvider.notifier);
    await controller.submit(_input());
    expect(container.read(manualOrderControllerProvider).created, isNotNull);

    controller.reset();

    final state = container.read(manualOrderControllerProvider);
    expect(state.created, isNull);
    expect(state.submitFailure, isNull);
    expect(state.validationErrors, isEmpty);
    expect(state.menus, isEmpty);
  });
}
