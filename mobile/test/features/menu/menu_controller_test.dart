import 'dart:async';

import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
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

  /// اگر پر باشد، `list` با پاسخِ همان لحظه تا آزاد شدنش معلق می‌ماند.
  Completer<void>? listGate;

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
    // پاسخ همان لحظهٔ درخواست ثبت می‌شود تا پاسخ دیررس واقعاً «کهنه» باشد.
    final result = (items: menus, total: total);
    final failure = listFailure;
    final gate = listGate;
    if (gate != null) {
      await gate.future;
    }
    if (failure != null) {
      throw failure;
    }
    return result;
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

ProviderContainer _container(_FakeMenuRepository repository) {
  final container = ProviderContainer.test(
    overrides: [menuRepositoryProvider.overrideWithValue(repository)],
  );
  addTearDown(container.dispose);
  return container;
}

void main() {
  group('فهرست منوها', () {
    test('خلاصهٔ منوها با سقف یک صفحه خوانده می‌شود', () async {
      final repository = _FakeMenuRepository()
        ..menus = <MenuSummary>[_summary(_menuId), _summary(_otherMenuId)]
        ..total = 2;
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      expect(await controller.loadMenus(), isTrue);

      expect(
        repository.listCalls.single.limit,
        MenuBrowseController.menusLimit,
      );
      final state = container.read(menuBrowseControllerProvider);
      expect(state.menus, hasLength(2));
      expect(state.menusLoading, isFalse);
      expect(state.menusLoaded, isTrue);
      expect(state.menusFailure, isNull);
    });

    test('فهرست خالی «بارگذاری شد» است، نه خطا', () async {
      final repository = _FakeMenuRepository()
        ..menus = <MenuSummary>[]
        ..total = 0;
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      expect(await controller.loadMenus(), isTrue);

      final state = container.read(menuBrowseControllerProvider);
      expect(state.menus, isEmpty);
      expect(state.menusLoaded, isTrue);
      expect(state.menusFailure, isNull);
    });

    test('شکست فهرست در state می‌ماند و تلاش دوباره پاکش می‌کند', () async {
      final repository = _FakeMenuRepository()..listFailure = _httpFailure(500);
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      expect(await controller.loadMenus(), isFalse);
      expect(
        container.read(menuBrowseControllerProvider).menusFailure?.kind,
        FailureKind.server,
      );

      repository.listFailure = null;
      expect(await controller.loadMenus(), isTrue);

      final state = container.read(menuBrowseControllerProvider);
      expect(state.menusFailure, isNull);
      expect(state.menus, isNotEmpty);
    });

    test('پاسخ دیررس فهرست روی درخواست تازه نمی‌نشیند', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..listGate = gate;
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      final first = controller.loadMenus();
      await Future<void>.delayed(Duration.zero);
      repository
        ..listGate = null
        ..menus = <MenuSummary>[_summary(_otherMenuId)];
      final second = controller.loadMenus();

      gate.complete();
      expect(await first, isFalse);
      expect(await second, isTrue);
      expect(
        container.read(menuBrowseControllerProvider).menus.single.id,
        _otherMenuId,
      );
    });
  });

  group('یک منو', () {
    test('منو باز می‌شود و درختش در state می‌نشیند', () async {
      final container = _container(_FakeMenuRepository());
      final controller = container.read(menuBrowseControllerProvider.notifier);

      expect(await controller.openMenu(_menuId), isTrue);

      final state = container.read(menuBrowseControllerProvider);
      expect(state.menuId, _menuId);
      expect(state.menu?.id, _menuId);
      expect(state.menuLoading, isFalse);
      expect(state.menuFailure, isNull);
      expect(state.item, isNull);
    });

    test(
      'شکست منو، منوی قبلی را نگه نمی‌دارد و قابل تلاش دوباره است',
      () async {
        final repository = _FakeMenuRepository();
        final container = _container(repository);
        final controller = container.read(
          menuBrowseControllerProvider.notifier,
        );
        await controller.openMenu(_menuId);

        repository.detailFailure = _httpFailure(404);
        expect(await controller.openMenu(_otherMenuId), isFalse);

        var state = container.read(menuBrowseControllerProvider);
        expect(state.menuId, _otherMenuId);
        expect(state.menu, isNull);
        expect(state.menuFailure?.statusCode, 404);
        expect(state.menuLoading, isFalse);

        repository
          ..detailFailure = null
          ..menu = _menu(_otherMenuId);
        expect(await controller.reload(), isTrue);

        state = container.read(menuBrowseControllerProvider);
        expect(state.menu?.id, _otherMenuId);
        expect(state.menuFailure, isNull);
      },
    );

    test('باز کردن دوبارهٔ همان منو درخواست دوم نمی‌زند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      expect(await controller.openMenu(_menuId), isTrue);
      expect(await controller.openMenu(_menuId), isTrue);

      expect(repository.detailCalls, <String>[_menuId]);
    });

    test('تازه‌سازی اجباری همان منو دوباره می‌خواند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      await controller.openMenu(_menuId);
      await controller.openMenu(_menuId, force: true);

      expect(repository.detailCalls, <String>[_menuId, _menuId]);
    });

    test('شکست تازه‌سازی همان منو درخت قبلی را نگه می‌دارد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);
      await controller.openMenu(_menuId);

      repository.detailFailure = _httpFailure(500);
      expect(await controller.openMenu(_menuId, force: true), isFalse);

      var state = container.read(menuBrowseControllerProvider);
      expect(state.menu?.id, _menuId);
      expect(state.menuFailure?.kind, FailureKind.server);

      controller.clearMenuFailure();

      state = container.read(menuBrowseControllerProvider);
      expect(state.menuFailure, isNull);
      expect(state.menu?.id, _menuId);
    });

    test('reload بدون منوی باز false است و درخواستی نمی‌فرستد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      expect(await controller.reload(), isFalse);
      expect(repository.detailCalls, isEmpty);
    });

    test('پاسخ دیررس منوی قبلی روی انتخاب تازه نمی‌نشیند', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..detailGate = gate;
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      final first = controller.openMenu(_menuId);
      await Future<void>.delayed(Duration.zero);
      repository.detailGate = null;
      final second = controller.openMenu(_otherMenuId);

      gate.complete();
      expect(await first, isFalse);
      expect(await second, isTrue);
      expect(
        container.read(menuBrowseControllerProvider).menu?.id,
        _otherMenuId,
      );
    });

    test('adoptMenu درخت را بدون درخواست جایگزین می‌کند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);
      await controller.openMenu(_menuId);
      await controller.openItem(_menuId, _itemId);

      controller.adoptMenu(
        _menu(
          _menuId,
          items: <MenuItem>[
            const MenuItem(
              id: _itemId,
              name: 'چای',
              price: 90000,
              available: false,
            ),
          ],
        ),
      );

      final state = container.read(menuBrowseControllerProvider);
      expect(state.item?.price, 90000);
      expect(state.item?.available, isFalse);
      expect(repository.detailCalls, hasLength(1));
    });

    test('پاسخ دیررس بعد از adoptMenu روی درخت تازه نمی‌نشیند', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..detailGate = gate;
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      final pending = controller.openMenu(_menuId);
      await Future<void>.delayed(Duration.zero);
      controller.adoptMenu(_menu(_otherMenuId));

      gate.complete();
      expect(await pending, isFalse);
      expect(
        container.read(menuBrowseControllerProvider).menu?.id,
        _otherMenuId,
      );
    });
  });

  group('یک آیتم', () {
    test('آیتم از منوی بارگذاری‌شده انتخاب می‌شود، بدون درخواست دوم', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);
      await controller.openMenu(_menuId);

      expect(await controller.openItem(_menuId, _itemId), isTrue);

      expect(repository.detailCalls, hasLength(1));
      final state = container.read(menuBrowseControllerProvider);
      expect(state.itemId, _itemId);
      expect(state.item?.name, 'چای');
      expect(state.itemCategory?.name, 'نوشیدنی');
    });

    test('دیپ‌لینک بدون منوی قبلی، درخت را می‌خواند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);

      expect(await controller.openItem(_menuId, _itemId), isTrue);

      expect(repository.detailCalls, <String>[_menuId]);
      final state = container.read(menuBrowseControllerProvider);
      expect(state.menu?.id, _menuId);
      expect(state.item?.id, _itemId);
    });

    test(
      'آیتم حذف‌شده: منو می‌ماند، آیتم null است و reload دوباره می‌خواند',
      () async {
        final repository = _FakeMenuRepository()
          ..menu = _menu(_menuId, items: const <MenuItem>[]);
        final container = _container(repository);
        final controller = container.read(
          menuBrowseControllerProvider.notifier,
        );

        expect(await controller.openItem(_menuId, _itemId), isFalse);

        var state = container.read(menuBrowseControllerProvider);
        expect(state.menu?.id, _menuId);
        expect(state.item, isNull);
        expect(state.menuFailure, isNull);

        repository.menu = _menu(_menuId);
        expect(await controller.reload(), isTrue);

        state = container.read(menuBrowseControllerProvider);
        expect(state.item?.id, _itemId);
        expect(repository.detailCalls, hasLength(2));
      },
    );

    test(
      'شکست خواندن آیتم در menuFailure می‌ماند و reload تکرارش می‌کند',
      () async {
        final repository = _FakeMenuRepository()
          ..detailFailure = _httpFailure(500);
        final container = _container(repository);
        final controller = container.read(
          menuBrowseControllerProvider.notifier,
        );

        expect(await controller.openItem(_menuId, _itemId), isFalse);

        var state = container.read(menuBrowseControllerProvider);
        expect(state.menu, isNull);
        expect(state.menuFailure?.kind, FailureKind.server);
        expect(state.itemId, _itemId);

        repository.detailFailure = null;
        expect(await controller.reload(), isTrue);

        state = container.read(menuBrowseControllerProvider);
        expect(state.menuFailure, isNull);
        expect(state.item?.id, _itemId);
      },
    );

    test('بستن بنر خطا آیتم انتخاب‌شده را از دست نمی‌دهد', () async {
      final repository = _FakeMenuRepository()
        ..detailFailure = _httpFailure(500);
      final container = _container(repository);
      final controller = container.read(menuBrowseControllerProvider.notifier);
      await controller.openItem(_menuId, _itemId);

      controller.clearMenuFailure();

      final state = container.read(menuBrowseControllerProvider);
      expect(state.menuFailure, isNull);
      expect(state.itemId, _itemId);
    });
  });
}
