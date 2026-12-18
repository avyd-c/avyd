import 'dart:async';

import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/features/menu/menu_category_controller.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

const String _menuId = '22222222-2222-4222-8222-222222222222';

MenuDetail _menu({List<MenuCategory>? categories}) => MenuDetail(
  id: _menuId,
  name: 'منوی آوید',
  slug: 'avyd',
  categories:
      categories ??
      <MenuCategory>[
        const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
        const MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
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
    : super(ApiClient.forTest(Dio(BaseOptions(baseUrl: 'http://test.local'))));

  MenuDetail menu = _menu();

  MenuDetail? createResult;
  MenuDetail? updateResult;
  MenuDetail? deleteResult;

  ApiFailure? detailFailure;
  ApiFailure? createFailure;
  ApiFailure? updateFailure;
  ApiFailure? deleteFailure;
  Object? deleteError;

  Completer<void>? writeGate;

  int detailCalls = 0;

  final List<CreateCategoryBody> createCalls = <CreateCategoryBody>[];
  final List<UpdateCategoryBody> updateCalls = <UpdateCategoryBody>[];
  final List<String> deleteCalls = <String>[];

  @override
  Future<MenuDetail> detail(String id) async {
    detailCalls += 1;
    final failure = detailFailure;
    if (failure != null) {
      throw failure;
    }
    return menu;
  }

  Future<void> _wait() async {
    final gate = writeGate;
    if (gate != null) {
      await gate.future;
    }
  }

  @override
  Future<MenuDetail> createCategory(CreateCategoryBody body) async {
    createCalls.add(body);
    await _wait();
    final failure = createFailure;
    if (failure != null) {
      throw failure;
    }
    return createResult ?? menu;
  }

  @override
  Future<MenuDetail> updateCategory(UpdateCategoryBody body) async {
    updateCalls.add(body);
    await _wait();
    final failure = updateFailure;
    if (failure != null) {
      throw failure;
    }
    return updateResult ?? menu;
  }

  @override
  Future<MenuDetail> deleteCategory(String categoryId) async {
    deleteCalls.add(categoryId);
    await _wait();
    final unexpected = deleteError;
    if (unexpected != null) {
      throw unexpected;
    }
    final failure = deleteFailure;
    if (failure != null) {
      throw failure;
    }
    return deleteResult ?? menu;
  }
}

ProviderContainer _container(_FakeMenuRepository repository) {
  final container = ProviderContainer.test(
    overrides: [menuRepositoryProvider.overrideWithValue(repository)],
  );
  addTearDown(container.dispose);
  return container;
}

Future<MenuCategoriesController> _opened(ProviderContainer container) async {
  final controller = container.read(menuCategoriesControllerProvider.notifier);
  await controller.open(_menuId);
  return controller;
}

void main() {
  group('بارگذاری', () {
    test('منو خوانده می‌شود و پیش‌نویس حالت ساخت است', () async {
      final container = _container(_FakeMenuRepository());

      final controller = await _opened(container);

      final state = container.read(menuCategoriesControllerProvider);
      expect(state.menuId, _menuId);
      expect(state.menu?.categories, hasLength(2));
      expect(state.draft?.isRename, isFalse);
      expect(state.draft?.hasChanges, isFalse);
      expect(controller, isNotNull);
    });

    test('شکست خواندن در loadFailure می‌ماند', () async {
      final repository = _FakeMenuRepository()
        ..detailFailure = _httpFailure(500);
      final container = _container(repository);

      final opened = await container
          .read(menuCategoriesControllerProvider.notifier)
          .open(_menuId);

      expect(opened, isFalse);
      expect(
        container.read(menuCategoriesControllerProvider).loadFailure?.kind,
        FailureKind.server,
      );
    });

    test('تازه‌سازی همان منو پیش‌نویس نیمه‌کاره را نمی‌ریزد', () async {
      final container = _container(_FakeMenuRepository());
      final controller = await _opened(container);
      controller.editName('دسر');

      await controller.open(_menuId, force: true);

      expect(
        container.read(menuCategoriesControllerProvider).draft?.name,
        'دسر',
      );
    });

    test('بعد از تغییر درخت مرور، ورود دوباره از سرور می‌خواند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = await _opened(container);
      expect(repository.detailCalls, 1);

      // نوشتن در جای دیگر (مثل حذف دسته) درخت مرور را تازه می‌کند.
      container
          .read(menuBrowseControllerProvider.notifier)
          .adoptMenu(
            _menu(
              categories: const <MenuCategory>[
                MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
              ],
            ),
          );

      await controller.open(_menuId);

      expect(repository.detailCalls, 2);
    });

    test(
      'پیش‌نویس تمیز تغییر نام دستهٔ حذف‌شده با درخت تازه بسته می‌شود',
      () async {
        final repository = _FakeMenuRepository();
        final container = _container(repository);
        final controller = await _opened(container);
        controller.startRename(
          const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
        );

        final fresh = _menu(
          categories: const <MenuCategory>[
            MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
          ],
        );
        repository.menu = fresh;
        container.read(menuBrowseControllerProvider.notifier).adoptMenu(fresh);

        await controller.open(_menuId);

        final state = container.read(menuCategoriesControllerProvider);
        expect(state.menu, fresh);
        expect(state.draft?.isRename, isFalse);
        expect(state.draft?.hasChanges, isFalse);
      },
    );

    test('پیش‌نویس دارای تغییر با تازه‌سازی درخت نمی‌رود', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = await _opened(container);
      controller.editName('دسر');

      final fresh = _menu(
        categories: const <MenuCategory>[
          MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
        ],
      );
      repository.menu = fresh;
      container.read(menuBrowseControllerProvider.notifier).adoptMenu(fresh);

      await controller.open(_menuId);

      final state = container.read(menuCategoriesControllerProvider);
      expect(state.menu, fresh);
      expect(state.draft?.name, 'دسر');
    });

    test('درخت مرورِ هم‌محتوا کش را کهنه نمی‌کند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = await _opened(container);

      container
          .read(menuBrowseControllerProvider.notifier)
          .adoptMenu(repository.menu);
      await controller.open(_menuId);

      expect(repository.detailCalls, 1);
    });

    test('تازه‌سازی ناموفق هم پیش‌نویس و محتوای قبلی را نگه می‌دارد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = await _opened(container);
      controller.editName('دسر');
      repository.detailFailure = _httpFailure(500);

      expect(await controller.open(_menuId, force: true), isFalse);

      final state = container.read(menuCategoriesControllerProvider);
      expect(state.draft?.name, 'دسر');
      expect(state.menu?.categories, hasLength(2));
      expect(state.loadFailure?.kind, FailureKind.server);
    });
  });

  group('ساخت', () {
    test('ساخت موفق بدنه را می‌فرستد و فرم را پاک می‌کند', () async {
      final created = _menu(
        categories: <MenuCategory>[
          const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
          const MenuCategory(id: 'cat-3', name: 'دسر', items: <MenuItem>[]),
        ],
      );
      final repository = _FakeMenuRepository()..createResult = created;
      final container = _container(repository);
      final controller = await _opened(container);
      controller.editName('  دسر  ');

      expect(await controller.publish(), MenuCategoryOutcome.published);

      expect(repository.createCalls.single.toMultipart(), <String, String>{
        'menuId': _menuId,
        'name': 'دسر',
      });
      final state = container.read(menuCategoriesControllerProvider);
      expect(state.menu, created);
      expect(state.draft?.name, isEmpty);
      expect(state.draft?.isRename, isFalse);
    });

    test('نام خالی هیچ درخواستی نمی‌فرستد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = await _opened(container);

      expect(await controller.publish(), MenuCategoryOutcome.unchanged);
      expect(repository.createCalls, isEmpty);
    });

    test('نام فقط فاصله invalid است', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = await _opened(container);
      controller.editName('   ');

      expect(await controller.publish(), MenuCategoryOutcome.invalid);
      expect(repository.createCalls, isEmpty);
    });

    test('وسط انتشار open رد می‌شود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..writeGate = gate;
      final container = _container(repository);
      final controller = await _opened(container);
      controller.editName('دسر');

      final publishing = controller.publish();
      await Future<void>.delayed(Duration.zero);
      expect(await controller.open(_menuId, force: true), isFalse);

      gate.complete();
      await publishing;
    });
  });

  group('تغییر نام', () {
    test('شروع تغییر نام نام فعلی را baseline می‌کند', () async {
      final container = _container(_FakeMenuRepository());
      final controller = await _opened(container);

      controller.startRename(
        const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
      );

      final draft = container.read(menuCategoriesControllerProvider).draft!;
      expect(draft.isRename, isTrue);
      expect(draft.categoryId, 'cat-1');
      expect(draft.name, 'نوشیدنی');
      expect(draft.hasChanges, isFalse);
    });

    test('تغییر نام واقعی بدنهٔ update را می‌فرستد', () async {
      final repository = _FakeMenuRepository()
        ..updateResult = _menu(
          categories: <MenuCategory>[
            const MenuCategory(id: 'cat-1', name: 'گرم', items: <MenuItem>[]),
          ],
        );
      final container = _container(repository);
      final controller = await _opened(container);
      controller.startRename(
        const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
      );
      controller.editName('گرم');

      expect(await controller.publish(), MenuCategoryOutcome.published);

      expect(repository.updateCalls.single.toMultipart(), <String, String>{
        'categoryId': 'cat-1',
        'name': 'گرم',
      });
      expect(
        container.read(menuCategoriesControllerProvider).draft?.isRename,
        isFalse,
      );
    });

    test('نام بدون تفاوت هیچ درخواستی نمی‌فرستد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = await _opened(container);
      controller.startRename(
        const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
      );

      expect(await controller.publish(), MenuCategoryOutcome.unchanged);
      expect(repository.updateCalls, isEmpty);
    });

    test('revert نام را به نسخهٔ سرور برمی‌گرداند', () async {
      final container = _container(_FakeMenuRepository());
      final controller = await _opened(container);
      controller.startRename(
        const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
      );
      controller.editName('گرم');

      controller.revert();

      expect(
        container.read(menuCategoriesControllerProvider).draft?.name,
        'نوشیدنی',
      );
    });

    test('startCreate تغییر نام را لغو می‌کند', () async {
      final container = _container(_FakeMenuRepository());
      final controller = await _opened(container);
      controller.startRename(
        const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
      );
      controller.editName('گرم');

      controller.startCreate();

      final draft = container.read(menuCategoriesControllerProvider).draft!;
      expect(draft.isRename, isFalse);
      expect(draft.name, isEmpty);
    });

    test(
      'discardDraft پیش‌نویس را پاک می‌کند و ورود بعدی early-return است',
      () async {
        final repository = _FakeMenuRepository();
        final container = _container(repository);
        final controller = await _opened(container);
        controller.startRename(
          const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
        );
        controller.editName('گرم');

        controller.discardDraft();

        final draft = container.read(menuCategoriesControllerProvider).draft!;
        expect(draft.isRename, isFalse);
        expect(draft.name, isEmpty);

        await controller.open(_menuId);
        expect(repository.detailCalls, 1);
      },
    );
  });

  group('حذف', () {
    test(
      'حذف موفق درخت را تازه می‌کند و پیش‌نویس همان دسته را می‌بندد',
      () async {
        final afterDelete = _menu(
          categories: <MenuCategory>[
            const MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
          ],
        );
        final repository = _FakeMenuRepository()..deleteResult = afterDelete;
        final container = _container(repository);
        final controller = await _opened(container);
        controller.startRename(
          const MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: <MenuItem>[]),
        );

        expect(await controller.delete('cat-1'), isTrue);

        expect(repository.deleteCalls.single, 'cat-1');
        final state = container.read(menuCategoriesControllerProvider);
        expect(state.menu, afterDelete);
        expect(state.deletingId, isNull);
        expect(state.draft?.isRename, isFalse);
      },
    );

    test('حذف ناموفق خطا را نشان می‌دهد و ردیف را آزاد می‌کند', () async {
      final repository = _FakeMenuRepository()
        ..deleteFailure = _httpFailure(404);
      final container = _container(repository);
      final controller = await _opened(container);

      expect(await controller.delete('cat-1'), isFalse);

      final state = container.read(menuCategoriesControllerProvider);
      expect(state.deletingId, isNull);
      expect(state.publishFailure?.statusCode, 404);
      expect(state.menu?.categories, hasLength(2));
    });

    test('خطای غیر HTTP حذف ردیف را آزاد می‌کند', () async {
      final repository = _FakeMenuRepository()
        ..deleteError = StateError('bad envelope');
      final container = _container(repository);
      final controller = await _opened(container);

      expect(await controller.delete('cat-1'), isFalse);

      final state = container.read(menuCategoriesControllerProvider);
      expect(state.deletingId, isNull);
      expect(state.publishFailure?.kind, FailureKind.unknown);
    });

    test('حذف دوم هم‌زمان رد می‌شود و فقط یک درخواست می‌رود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..writeGate = gate;
      final container = _container(repository);
      final controller = await _opened(container);

      final first = controller.delete('cat-1');
      await Future<void>.delayed(Duration.zero);
      expect(await controller.delete('cat-2'), isFalse);

      gate.complete();
      expect(await first, isTrue);
      expect(repository.deleteCalls, <String>['cat-1']);
    });

    test('حذف وسط انتشار پیش‌نویس رد می‌شود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..writeGate = gate;
      final container = _container(repository);
      final controller = await _opened(container);
      controller.editName('دسر');

      final publishing = controller.publish();
      await Future<void>.delayed(Duration.zero);
      expect(await controller.delete('cat-1'), isFalse);

      gate.complete();
      await publishing;
      expect(repository.deleteCalls, isEmpty);
      expect(
        container.read(menuCategoriesControllerProvider).draft?.publishing,
        isFalse,
      );
    });

    test('وسط حذف open رد می‌شود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..writeGate = gate;
      final container = _container(repository);
      final controller = await _opened(container);

      final deleting = controller.delete('cat-1');
      await Future<void>.delayed(Duration.zero);
      expect(await controller.open(_menuId, force: true), isFalse);

      gate.complete();
      expect(await deleting, isTrue);
    });
  });

  group('خطاهای انتشار', () {
    test('۴۰۰ فیلد name را زیر همان فیلد می‌نشاند', () async {
      final repository = _FakeMenuRepository()
        ..createFailure = _httpFailure(
          400,
          errors: <Map<String, dynamic>>[
            <String, dynamic>{
              'field': 'name',
              'code': 'isString',
              'message': 'نام باید متن باشد',
            },
          ],
        );
      final container = _container(repository);
      final controller = await _opened(container);
      controller.editName('دسر');

      expect(await controller.publish(), MenuCategoryOutcome.invalidFields);

      final state = container.read(menuCategoriesControllerProvider);
      expect(state.draft?.fieldErrors, <String, String>{
        'name': 'نام باید متن باشد',
      });
      expect(state.draft?.name, 'دسر');
      expect(state.publishFailure, isNull);
    });

    test('شکست شبکه پیش‌نویس را نگه می‌دارد', () async {
      final repository = _FakeMenuRepository()
        ..createFailure = _httpFailure(500);
      final container = _container(repository);
      final controller = await _opened(container);
      controller.editName('دسر');

      expect(await controller.publish(), MenuCategoryOutcome.failed);

      final state = container.read(menuCategoriesControllerProvider);
      expect(state.publishFailure?.kind, FailureKind.server);
      expect(state.draft?.name, 'دسر');
      expect(state.draft?.publishing, isFalse);
    });
  });
}
