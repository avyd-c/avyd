import 'dart:async';

import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:avyd_mobile/features/menu/menu_create_controller.dart';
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

  /// پاسخ ساخت؛ `null` یعنی همان [menu].
  MenuDetail? createResult;

  ApiFailure? detailFailure;
  ApiFailure? createFailure;
  Object? createError;

  /// اگر پر باشد، خواندن یا ساخت تا آزاد شدنش معلق می‌ماند.
  Completer<void>? detailGate;
  Completer<void>? createGate;

  int detailCalls = 0;
  final List<CreateItemBody> createCalls = <CreateItemBody>[];

  @override
  Future<MenuDetail> detail(String id) async {
    detailCalls += 1;
    final result = menu;
    final gate = detailGate;
    if (gate != null) {
      await gate.future;
    }
    final failure = detailFailure;
    if (failure != null) {
      throw failure;
    }
    return result;
  }

  @override
  Future<MenuDetail> createItem(CreateItemBody body) async {
    createCalls.add(body);
    final gate = createGate;
    if (gate != null) {
      await gate.future;
    }
    final unexpected = createError;
    if (unexpected != null) {
      throw unexpected;
    }
    final failure = createFailure;
    if (failure != null) {
      throw failure;
    }
    return createResult ?? menu;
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
    test('منو خوانده می‌شود و اولین دسته انتخاب می‌شود', () async {
      final container = _container(_FakeMenuRepository());
      final controller = container.read(menuCreateControllerProvider.notifier);

      expect(await controller.open(_menuId), isTrue);

      final state = container.read(menuCreateControllerProvider);
      expect(state.menuId, _menuId);
      expect(state.menu?.categories, hasLength(2));
      expect(state.draft?.categoryId, 'cat-1');
      expect(state.draft?.available, isTrue);
      expect(state.draft?.hasChanges, isFalse);
      expect(state.loading, isFalse);
      expect(state.loadFailure, isNull);
    });

    test('منوی بدون دسته پیش‌نویس بدون دسته می‌سازد', () async {
      final repository = _FakeMenuRepository()
        ..menu = _menu(categories: const <MenuCategory>[]);
      final container = _container(repository);

      await container.read(menuCreateControllerProvider.notifier).open(_menuId);

      expect(
        container.read(menuCreateControllerProvider).draft?.categoryId,
        isEmpty,
      );
    });

    test('شکست خواندن در loadFailure می‌ماند', () async {
      final repository = _FakeMenuRepository()
        ..detailFailure = _httpFailure(500);
      final container = _container(repository);

      expect(
        await container
            .read(menuCreateControllerProvider.notifier)
            .open(_menuId),
        isFalse,
      );

      final state = container.read(menuCreateControllerProvider);
      expect(state.loadFailure?.kind, FailureKind.server);
      expect(state.draft, isNull);
    });

    test('باز کردن دوبارهٔ همان منو درخت را دوباره نمی‌خواند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);

      await controller.open(_menuId);
      expect(repository.detailCalls, 1);

      await controller.open(_menuId, force: true);
      expect(repository.detailCalls, 2);
    });

    test('بعد از تغییر درخت مرور، ورود دوباره از سرور می‌خواند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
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
      'پیش‌نویس تمیز با درخت تازه هماهنگ می‌شود و دستهٔ حذف‌شده نمی‌ماند',
      () async {
        final repository = _FakeMenuRepository();
        final container = _container(repository);
        final controller = container.read(
          menuCreateControllerProvider.notifier,
        );
        await controller.open(_menuId); // cat-1 انتخاب می‌شود

        final fresh = _menu(
          categories: const <MenuCategory>[
            MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
          ],
        );
        repository.menu = fresh;
        container.read(menuBrowseControllerProvider.notifier).adoptMenu(fresh);

        await controller.open(_menuId);

        final state = container.read(menuCreateControllerProvider);
        expect(state.menu, fresh);
        expect(state.draft?.categoryId, 'cat-2');
        expect(state.draft?.hasChanges, isFalse);
      },
    );

    test('پیش‌نویس دارای تغییر با تازه‌سازی درخت نمی‌رود', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);

      final fresh = _menu(
        categories: const <MenuCategory>[
          MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
        ],
      );
      repository.menu = fresh;
      container.read(menuBrowseControllerProvider.notifier).adoptMenu(fresh);

      await controller.open(_menuId);

      final state = container.read(menuCreateControllerProvider);
      expect(state.menu, fresh);
      expect(state.draft?.name, 'چای');
      expect(state.draft?.price, 50000);
      // دستهٔ حذف‌شده انتخاب نمی‌ماند؛ اولین دستهٔ موجود.
      expect(state.draft?.categoryId, 'cat-2');
    });

    test('تازه‌سازی ناموفق پیش‌نویس دارای تغییر و منوی قبلی را نگه می‌دارد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);
      repository.detailFailure = _httpFailure(500);

      expect(await controller.open(_menuId, force: true), isFalse);

      final state = container.read(menuCreateControllerProvider);
      expect(state.loading, isFalse);
      expect(state.loadFailure?.kind, FailureKind.server);
      expect(state.draft?.name, 'چای');
      expect(state.draft?.price, 50000);
      expect(state.menu?.categories, hasLength(2));
    });

    test('پس از شکست، تلاش دوبارهٔ موفق دستهٔ حذف‌شده را جابه‌جا می‌کند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId); // cat-1 انتخاب می‌شود
      controller
        ..editName('چای')
        ..editPrice(50000);
      repository.detailFailure = _httpFailure(500);
      await controller.open(_menuId, force: true);

      final fresh = _menu(
        categories: const <MenuCategory>[
          MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
        ],
      );
      repository
        ..detailFailure = null
        ..menu = fresh;

      expect(await controller.open(_menuId, force: true), isTrue);

      final state = container.read(menuCreateControllerProvider);
      expect(state.loadFailure, isNull);
      expect(state.menu, fresh);
      expect(state.draft?.name, 'چای');
      expect(state.draft?.price, 50000);
      expect(state.draft?.categoryId, 'cat-2');
    });

    test('شکست باز کردن منوی دیگر پیش‌نویس منوی قبلی را نمی‌برد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);
      repository.detailFailure = _httpFailure(500);

      expect(await controller.open('other-menu'), isFalse);

      final state = container.read(menuCreateControllerProvider);
      expect(state.menuId, 'other-menu');
      expect(state.draft, isNull);
      expect(state.menu, isNull);
      expect(state.loadFailure?.kind, FailureKind.server);
    });

    test('شکست تازه‌سازی پیش‌نویس تمیز را دست‌نخورده نگه می‌دارد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      final before = container.read(menuCreateControllerProvider).draft;
      repository.detailFailure = _httpFailure(500);

      expect(await controller.open(_menuId, force: true), isFalse);

      final state = container.read(menuCreateControllerProvider);
      expect(state.draft, before);
      expect(state.draft?.hasChanges, isFalse);
      expect(state.menu?.categories, hasLength(2));
      expect(state.loadFailure?.kind, FailureKind.server);
    });

    test('درخت مرورِ هم‌محتوا کش را کهنه نمی‌کند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);

      container
          .read(menuBrowseControllerProvider.notifier)
          .adoptMenu(repository.menu);
      await controller.open(_menuId);

      expect(repository.detailCalls, 1);
    });

    test('بعد از انتشار، ورود دوباره از کش می‌خواند', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);
      await controller.publish();

      await controller.open(_menuId);

      expect(repository.detailCalls, 1);
    });

    test('پاسخ دیررس open قبلی کنار گذاشته می‌شود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..detailGate = gate;
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);

      final first = controller.open(_menuId);
      await Future<void>.delayed(Duration.zero);
      repository
        ..detailGate = null
        ..menu = _menu(
          categories: <MenuCategory>[
            const MenuCategory(id: 'cat-9', name: 'تازه', items: <MenuItem>[]),
          ],
        );
      final second = controller.open(_menuId);

      gate.complete();
      expect(await first, isFalse);
      expect(await second, isTrue);
      expect(
        container.read(menuCreateControllerProvider).draft?.categoryId,
        'cat-9',
      );
    });
  });

  group('ویرایش محلی', () {
    test('فرم کامل بدنهٔ دقیق DTO می‌سازد', () async {
      final container = _container(_FakeMenuRepository());
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);

      controller
        ..editName('چای')
        ..editPrice(50000)
        ..editAvailable(false);

      final draft = container.read(menuCreateControllerProvider).draft!;
      expect(draft.validate(), isEmpty);
      expect(draft.buildCreateItemBody()!.toMultipart(), <String, String>{
        'categoryId': 'cat-1',
        'name': 'چای',
        'price': '50000',
        'available': 'false',
      });
    });

    test('revert فیلدها را پاک می‌کند و دسته را نگه می‌دارد', () async {
      final container = _container(_FakeMenuRepository());
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000)
        ..editAvailable(false);

      controller.revert();

      final draft = container.read(menuCreateControllerProvider).draft!;
      expect(draft.name, isEmpty);
      expect(draft.price, isNull);
      expect(draft.available, isTrue);
      expect(draft.categoryId, 'cat-1');
    });

    test(
      'discardDraft پیش‌نویس را پاک می‌کند و ورود بعدی early-return است',
      () async {
        final repository = _FakeMenuRepository();
        final container = _container(repository);
        final controller = container.read(
          menuCreateControllerProvider.notifier,
        );
        await controller.open(_menuId);
        controller.editName('چای');

        controller.discardDraft();
        expect(
          container.read(menuCreateControllerProvider).draft?.name,
          isEmpty,
        );

        await controller.open(_menuId);
        expect(repository.detailCalls, 1);
      },
    );

    test('وقتی انتشار در جریان است ویرایش نادیده گرفته می‌شود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);

      repository.createGate = gate;
      final publishing = controller.publish();
      await Future<void>.delayed(Duration.zero);
      controller.editName('قهوه');

      expect(container.read(menuCreateControllerProvider).draft?.name, 'چای');

      gate.complete();
      await publishing;
    });
  });

  group('انتشار', () {
    test('فرم ناقص هیچ درخواستی نمی‌فرستد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller.editName('چای'); // قیمت ندارد

      expect(await controller.publish(), MenuCreateOutcome.invalid);

      expect(repository.createCalls, isEmpty);
      expect(
        container.read(menuCreateControllerProvider).draft?.publishing,
        isFalse,
      );
    });

    test(
      'ساخت موفق بدنه را می‌فرستد، فرم را پاک می‌کند و درخت مرور را تازه می‌کند',
      () async {
        final created = _menu(
          categories: <MenuCategory>[
            const MenuCategory(
              id: 'cat-1',
              name: 'نوشیدنی',
              items: <MenuItem>[
                MenuItem(
                  id: 'item-2',
                  name: 'چای',
                  price: 50000,
                  available: true,
                ),
              ],
            ),
          ],
        );
        final repository = _FakeMenuRepository()..createResult = created;
        final container = _container(repository);
        await container
            .read(menuBrowseControllerProvider.notifier)
            .openMenu(_menuId);
        final controller = container.read(
          menuCreateControllerProvider.notifier,
        );
        await controller.open(_menuId);
        controller
          ..editName('چای')
          ..editPrice(50000);

        expect(await controller.publish(), MenuCreateOutcome.published);

        expect(repository.createCalls.single.toMultipart(), <String, String>{
          'categoryId': 'cat-1',
          'name': 'چای',
          'price': '50000',
          'available': 'true',
        });
        final state = container.read(menuCreateControllerProvider);
        expect(state.draft?.name, isEmpty);
        expect(state.draft?.price, isNull);
        expect(state.draft?.publishing, isFalse);
        expect(state.menu, created);
        expect(
          container.read(menuBrowseControllerProvider).menu?.itemById('item-2'),
          isNotNull,
        );
      },
    );

    test('دستهٔ حذف‌شده در پاسخ، با اولین دسته جایگزین می‌شود', () async {
      final repository = _FakeMenuRepository()
        ..createResult = _menu(
          categories: <MenuCategory>[
            const MenuCategory(id: 'cat-2', name: 'دسر', items: <MenuItem>[]),
          ],
        );
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);

      await controller.publish();

      expect(
        container.read(menuCreateControllerProvider).draft?.categoryId,
        'cat-2',
      );
    });

    test(
      '۴۰۰ فیلدها را زیر همان فیلدها می‌نشاند و پیش‌نویس را نگه می‌دارد',
      () async {
        final repository = _FakeMenuRepository()
          ..createFailure = _httpFailure(
            400,
            errors: <Map<String, dynamic>>[
              <String, dynamic>{
                'field': 'name',
                'code': 'isNotEmpty',
                'message': 'نام الزامی است',
              },
            ],
          );
        final container = _container(repository);
        final controller = container.read(
          menuCreateControllerProvider.notifier,
        );
        await controller.open(_menuId);
        controller
          ..editName('چای')
          ..editPrice(50000);

        expect(await controller.publish(), MenuCreateOutcome.invalidFields);

        final state = container.read(menuCreateControllerProvider);
        expect(state.draft?.name, 'چای');
        expect(state.draft?.publishing, isFalse);
        expect(state.draft?.fieldErrors, <String, String>{
          'name': 'نام الزامی است',
        });
        expect(state.publishFailure, isNull);
      },
    );

    test('شکست شبکه پیش‌نویس را نگه می‌دارد و بنر خطا می‌دهد', () async {
      final repository = _FakeMenuRepository()
        ..createFailure = _httpFailure(500);
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);

      expect(await controller.publish(), MenuCreateOutcome.failed);

      final state = container.read(menuCreateControllerProvider);
      expect(state.publishFailure?.kind, FailureKind.server);
      expect(state.draft?.name, 'چای');
      expect(state.draft?.publishing, isFalse);
    });

    test('فرم دست‌نخورده unchanged است و درخواستی نمی‌فرستد', () async {
      final repository = _FakeMenuRepository();
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);

      expect(await controller.publish(), MenuCreateOutcome.unchanged);
      expect(repository.createCalls, isEmpty);
    });

    test('وسط انتشار open رد می‌شود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..createGate = gate;
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);

      final publishing = controller.publish();
      await Future<void>.delayed(Duration.zero);
      expect(await controller.open(_menuId, force: true), isFalse);

      gate.complete();
      await publishing;
    });

    test('انتشار دوم هم‌زمان busy می‌گیرد و فقط یک ساخت می‌رود', () async {
      final gate = Completer<void>();
      final repository = _FakeMenuRepository()..createGate = gate;
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);

      final first = controller.publish();
      await Future<void>.delayed(Duration.zero);
      expect(await controller.publish(), MenuCreateOutcome.busy);

      gate.complete();
      expect(await first, MenuCreateOutcome.published);
      expect(repository.createCalls, hasLength(1));
    });

    test('خطای غیر HTTP انتشار را در حالت pending رها نمی‌کند', () async {
      final repository = _FakeMenuRepository()
        ..createError = StateError('bad envelope');
      final container = _container(repository);
      final controller = container.read(menuCreateControllerProvider.notifier);
      await controller.open(_menuId);
      controller
        ..editName('چای')
        ..editPrice(50000);

      expect(await controller.publish(), MenuCreateOutcome.failed);

      final state = container.read(menuCreateControllerProvider);
      expect(state.draft?.publishing, isFalse);
      expect(state.publishFailure?.kind, FailureKind.unknown);
    });
  });
}
