import 'dart:async';

import 'package:avyd_mobile/core/menu/menu_edit_draft.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:avyd_mobile/features/menu/menu_edit_controller.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

const String _menuId = '22222222-2222-4222-8222-222222222222';
const String _itemId = '11111111-1111-4111-8111-111111111111';

MenuItem _item({
  int price = 50000,
  String description = 'چای تازه',
  bool available = true,
}) => MenuItem(
  id: _itemId,
  name: 'چای',
  price: price,
  available: available,
  description: description,
);

MenuDetail _menu({MenuItem? item}) => MenuDetail(
  id: _menuId,
  name: 'منوی آوید',
  slug: 'avyd',
  categories: <MenuCategory>[
    MenuCategory(
      id: 'cat-1',
      name: 'نوشیدنی',
      items: <MenuItem>[item ?? _item()],
    ),
  ],
);

ApiFailure _httpFailure(int statusCode, {List<Map<String, dynamic>>? errors}) =>
    ApiFailure.from(
      statusCode: statusCode,
      body: <String, dynamic>{
        'success': false,
        'statusCode': statusCode,
        'message': 'خطا',
        'errors': ?errors,
      },
      transport: DioExceptionType.badResponse,
    );

class _FakeMenuRepository extends MenuRepository {
  _FakeMenuRepository()
    : super(
        ApiClient.forTest(Dio(BaseOptions(baseUrl: 'http://test.local'))),
      );

  /// نسخه‌ای که خواندن‌ها (`detail`/`itemDetail`) برمی‌گردانند.
  MenuDetail menu = _menu();

  /// پاسخ نوشتن؛ `null` یعنی همان [menu].
  MenuDetail? updateResult;

  ApiFailure? detailFailure;
  ApiFailure? updateFailure;

  /// خطای غیر HTTP (مثل StateError/FormatException) برای مسیر finally.
  Object? updateError;

  /// اگر پر باشد، خواندن‌ها تا آزاد شدنش معلق می‌مانند.
  Completer<void>? detailGate;

  int detailCalls = 0;
  final List<UpdateItemBody> updateCalls = <UpdateItemBody>[];

  @override
  Future<MenuDetail> detail(String id) async {
    detailCalls += 1;
    final gate = detailGate;
    if (gate != null) {
      await gate.future;
    }
    final failure = detailFailure;
    if (failure != null) {
      throw failure;
    }
    return menu;
  }

  @override
  Future<MenuDetail> updateItem(UpdateItemBody body) async {
    updateCalls.add(body);
    final unexpected = updateError;
    if (unexpected != null) {
      throw unexpected;
    }
    final failure = updateFailure;
    if (failure != null) {
      throw failure;
    }
    return updateResult ?? menu;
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
  group('بارگذاری', () {
    test('آیتم خوانده می‌شود و پیش‌نویس تمیز می‌نشیند', () async {
      final container = _container(_FakeMenuRepository());
      final controller = container.read(menuEditControllerProvider.notifier);

      expect(await controller.open(_menuId, _itemId), isTrue);

      final state = container.read(menuEditControllerProvider);
      expect(state.menuId, _menuId);
      expect(state.itemId, _itemId);
      expect(state.item?.price, 50000);
      expect(state.draft?.price, 50000);
      expect(state.draft?.hasChanges, isFalse);
      expect(state.loading, isFalse);
      expect(state.loadFailure, isNull);
    });

    test('آیتم حذف‌شده: false بدون خطا و بدون پیش‌نویس', () async {
      final repository = _FakeMenuRepository()
        ..menu = MenuDetail(
          id: _menuId,
          name: 'منوی آوید',
          slug: 'avyd',
          categories: const <MenuCategory>[],
        );
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);

      expect(await controller.open(_menuId, _itemId), isFalse);

      final state = container.read(menuEditControllerProvider);
      expect(state.item, isNull);
      expect(state.draft, isNull);
      expect(state.loadFailure, isNull);
    });

    test('شکست خواندن در loadFailure می‌ماند', () async {
      final repository = _FakeMenuRepository()
        ..detailFailure = _httpFailure(500);
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);

      expect(await controller.open(_menuId, _itemId), isFalse);

      final state = container.read(menuEditControllerProvider);
      expect(state.loadFailure?.kind, FailureKind.server);
      expect(state.draft, isNull);
      expect(state.loading, isFalse);
    });

    test('پاسخ دیررس open قبلی کنار گذاشته می‌شود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..detailGate = gate;
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);

      final first = controller.open(_menuId, _itemId);
      await Future<void>.delayed(Duration.zero);
      repository
        ..detailGate = null
        ..menu = _menu(item: _item(price: 70000));
      final second = controller.open(_menuId, _itemId);

      gate.complete();
      expect(await first, isFalse);
      expect(await second, isTrue);
      expect(container.read(menuEditControllerProvider).draft?.price, 70000);
    });
  });

  group('ویرایش محلی', () {
    test('بدنه دقیقاً فیلدهای عوض‌شده را دارد', () async {
      final container = _container(_FakeMenuRepository());
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);

      controller.editPrice(65000);
      controller.editAvailable(false);

      final draft = container.read(menuEditControllerProvider).draft!;
      expect(draft.changedFields, <MenuEditField>[
        MenuEditField.price,
        MenuEditField.available,
      ]);
      expect(draft.buildUpdateItemBody()!.toJson(), <String, dynamic>{
        'itemId': _itemId,
        'price': 65000,
        'available': false,
      });
    });

    test('revert تغییرات را می‌ریزد', () async {
      final container = _container(_FakeMenuRepository());
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(65000);

      controller.revert();

      final draft = container.read(menuEditControllerProvider).draft!;
      expect(draft.price, 50000);
      expect(draft.hasChanges, isFalse);
    });

    test('وقتی انتشار در جریان است ویرایش نادیده گرفته می‌شود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);

      // انتشار در بررسی تعارض (خواندن) می‌ماند.
      repository.detailGate = gate;
      final publishing = controller.publish();
      await Future<void>.delayed(Duration.zero);
      controller.editPrice(70000);

      expect(container.read(menuEditControllerProvider).draft?.price, 60000);

      gate.complete();
      await publishing;
    });
  });

  group('انتشار', () {
    test('بدون تغییر هیچ درخواستی نمی‌رود', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);

      expect(
        await controller.publish(),
        MenuEditPublishOutcome.unchanged,
      );

      expect(repository.updateCalls, isEmpty);
      expect(repository.detailCalls, 1);
    });

    test('انتشار موفق بدنه را می‌فرستد و baseline را با پاسخ تازه می‌کند', () async {
      final repository = _FakeMenuRepository()
        ..updateResult = _menu(item: _item(price: 60000));
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);

      expect(await controller.publish(), MenuEditPublishOutcome.published);

      expect(repository.updateCalls.single.toJson(), <String, dynamic>{
        'itemId': _itemId,
        'price': 60000,
      });
      final state = container.read(menuEditControllerProvider);
      expect(state.item?.price, 60000);
      expect(state.draft?.baseline.price, 60000);
      expect(state.draft?.hasChanges, isFalse);
      expect(state.draft?.publishing, isFalse);
    });

    test('تعارض سرور: هیچ نوشتنی نمی‌رود و هشدار با فیلدها می‌آید', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(95000);

      // نسخهٔ سرور از وقتی باز کردیم عوض شده (ویرایش هم‌زمان وب):
      repository.menu = _menu(item: _item(price: 120000));

      expect(await controller.publish(), MenuEditPublishOutcome.conflict);

      expect(repository.updateCalls, isEmpty);
      final state = container.read(menuEditControllerProvider);
      expect(state.draft?.publishing, isFalse);
      expect(state.draft?.price, 95000);
      expect(state.draft?.conflict?.fields, <MenuEditField>[
        MenuEditField.price,
      ]);
      expect(state.draft?.conflict?.server.price, 120000);
      expect(state.item?.price, 120000);
    });

    test('بعد از تعارض: گرفتن نسخهٔ سرور پیش‌نویس را تمیز می‌کند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);
      repository.menu = _menu(item: _item(price: 90000));
      await controller.publish();

      controller.reloadFromServer();

      final draft = container.read(menuEditControllerProvider).draft!;
      expect(draft.price, 90000);
      expect(draft.baseline.price, 90000);
      expect(draft.hasChanges, isFalse);
      expect(draft.conflict, isNull);
    });

    test('بعد از تعارض: دور انداختن، ویرایش من را می‌ریزد و baseline قدیمی می‌ماند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);
      repository.menu = _menu(item: _item(price: 90000));
      await controller.publish();

      controller.revert();

      final draft = container.read(menuEditControllerProvider).draft!;
      expect(draft.price, 50000);
      expect(draft.baseline.price, 50000);
      expect(draft.hasChanges, isFalse);
      expect(draft.conflict, isNull);
    });

    test('۴۰۰ فیلدها را زیر همان فیلدها می‌نشاند و پیش‌نویس را نگه می‌دارد', () async {
      final repository = _FakeMenuRepository()
        ..updateFailure = _httpFailure(
          400,
          errors: <Map<String, dynamic>>[
            <String, dynamic>{
              'field': 'price',
              'code': 'min',
              'message': 'قیمت نمی‌تواند منفی باشد',
            },
          ],
        );
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);

      expect(await controller.publish(), MenuEditPublishOutcome.invalid);

      final state = container.read(menuEditControllerProvider);
      expect(state.draft?.price, 60000);
      expect(state.draft?.publishing, isFalse);
      expect(state.draft?.fieldErrors, <String, String>{
        'price': 'قیمت نمی‌تواند منفی باشد',
      });
      expect(state.publishFailure, isNull);
    });

    test('شکست شبکه پیش‌نویس را نگه می‌دارد و بنر خطا می‌دهد', () async {
      final repository = _FakeMenuRepository()
        ..updateFailure = _httpFailure(500);
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editDescription('ویرایش من');

      expect(await controller.publish(), MenuEditPublishOutcome.failed);

      final state = container.read(menuEditControllerProvider);
      expect(state.publishFailure?.kind, FailureKind.server);
      expect(state.draft?.description, 'ویرایش من');
      expect(state.draft?.publishing, isFalse);
    });

    test('انتشار دوم هم‌زمان busy می‌گیرد و فقط یک نوشتن می‌رود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);

      repository.detailGate = gate;
      final first = controller.publish();
      await Future<void>.delayed(Duration.zero);
      expect(await controller.publish(), MenuEditPublishOutcome.busy);

      gate.complete();
      expect(await first, MenuEditPublishOutcome.published);
      expect(repository.updateCalls, hasLength(1));
    });

    test('آیتم بین باز کردن و انتشار حذف شود: هیچ نوشتنی نمی‌رود', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);
      repository.menu = MenuDetail(
        id: _menuId,
        name: 'منوی آوید',
        slug: 'avyd',
        categories: const <MenuCategory>[],
      );

      expect(await controller.publish(), MenuEditPublishOutcome.failed);

      expect(repository.updateCalls, isEmpty);
      final state = container.read(menuEditControllerProvider);
      expect(state.publishFailure?.statusCode, 404);
      expect(state.draft?.publishing, isFalse);
      expect(state.draft?.price, 60000);
    });

    test('انتشار موفق درخت مرور منو را با adoptMenu تازه می‌کند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      await container
          .read(menuBrowseControllerProvider.notifier)
          .openMenu(_menuId);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);
      repository.updateResult = _menu(item: _item(price: 60000));

      expect(await controller.publish(), MenuEditPublishOutcome.published);

      final browsed = container.read(menuBrowseControllerProvider).menu;
      expect(browsed?.itemById(_itemId)?.price, 60000);
    });

    test('خطای غیر HTTP انتشار را در حالت pending رها نمی‌کند', () async {
      final repository = _FakeMenuRepository()
        ..updateError = StateError('bad envelope');
      final container = _container(repository);
      final controller = container.read(menuEditControllerProvider.notifier);
      await controller.open(_menuId, _itemId);
      controller.editPrice(60000);

      expect(await controller.publish(), MenuEditPublishOutcome.failed);

      final state = container.read(menuEditControllerProvider);
      expect(state.draft?.publishing, isFalse);
      expect(state.publishFailure?.kind, FailureKind.unknown);
      expect(state.draft?.price, 60000);
    });
  });
}
