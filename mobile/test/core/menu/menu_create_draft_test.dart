import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_edit_draft.dart' show menuPriceMax;
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:flutter_test/flutter_test.dart';

MenuCategory _category({String id = 'cat-1', String name = 'نوشیدنی'}) =>
    MenuCategory(id: id, name: name, items: const <MenuItem>[]);

ApiFieldError _fieldError(String field, String message) =>
    ApiFieldError(field: field, code: 'invalid', message: message);

MenuItemCreateDraft _validDraft() => const MenuItemCreateDraft()
    .editCategory('cat-1')
    .editName('چای')
    .editPrice(50000);

void main() {
  group('CreateItemBody', () {
    test('دقیقاً فیلدهای مستند را با قیمت و موجودی متن می‌فرستد', () {
      const body = CreateItemBody(
        categoryId: 'cat-1',
        name: 'چای',
        price: 0,
        available: false,
        description: 'تازه',
      );

      expect(body.toMultipart(), <String, String>{
        'categoryId': 'cat-1',
        'name': 'چای',
        'price': '0',
        'available': 'false',
        'description': 'تازه',
      });
    });

    test('توضیحات خالی کلید نمی‌گیرد', () {
      const body = CreateItemBody(
        categoryId: 'cat-1',
        name: 'چای',
        price: 50000,
        available: true,
      );

      final fields = body.toMultipart();
      expect(fields.containsKey('description'), isFalse);
      expect(fields['available'], 'true');
    });
  });

  group('CreateCategoryBody و UpdateCategoryBody', () {
    test('ساخت فقط menuId و name را می‌فرستد', () {
      const body = CreateCategoryBody(menuId: 'menu-1', name: 'نوشیدنی');

      expect(body.toMultipart(), <String, String>{
        'menuId': 'menu-1',
        'name': 'نوشیدنی',
      });
    });

    test('تغییر نام categoryId و name را می‌فرستد', () {
      const body = UpdateCategoryBody(categoryId: 'cat-1', name: 'گرم');

      expect(body.toMultipart(), <String, String>{
        'categoryId': 'cat-1',
        'name': 'گرم',
      });
    });

    test('نام غایب در به‌روزرسانی فرستاده نمی‌شود', () {
      const body = UpdateCategoryBody(categoryId: 'cat-1');

      expect(body.toMultipart(), <String, String>{'categoryId': 'cat-1'});
    });
  });

  group('MenuItemCreateDraft', () {
    test('پیش‌نویس خالی تغییری ندارد و بدنه نمی‌سازد', () {
      const draft = MenuItemCreateDraft();

      expect(draft.hasChanges, isFalse);
      expect(draft.available, isTrue);
      expect(draft.price, isNull);
      expect(draft.buildCreateItemBody(), isNull);
      expect(draft.validate()[MenuItemCreateField.name.key], 'required');
      expect(draft.validate()[MenuItemCreateField.price.key], 'required');
      expect(draft.validate()[MenuItemCreateField.category.key], 'required');
    });

    test('فرم کامل بدنهٔ تمیزشده می‌سازد', () {
      final draft = _validDraft().editName('  چای  ');

      expect(draft.validate(), isEmpty);
      final body = draft.buildCreateItemBody()!;
      expect(body.name, 'چای');
      expect(body.toMultipart(), <String, String>{
        'categoryId': 'cat-1',
        'name': 'چای',
        'price': '50000',
        'available': 'true',
      });
    });

    test('نام بیش از سقف DTO نامعتبر است', () {
      final draft = _validDraft().editName('ا' * (menuItemNameMaxLength + 1));

      expect(draft.validate()[MenuItemCreateField.name.key], 'maxLength');
      expect(draft.buildCreateItemBody(), isNull);
    });

    test('توضیحات بیش از سقف DTO نامعتبر است', () {
      final draft = _validDraft().editDescription(
        'ا' * (menuItemDescriptionMaxLength + 1),
      );

      expect(
        draft.validate()[MenuItemCreateField.description.key],
        'maxLength',
      );
      expect(draft.buildCreateItemBody(), isNull);
    });

    test('قیمت خارج از بازهٔ ستون نامعتبر است', () {
      final draft = _validDraft().editPrice(menuPriceMax + 1);

      expect(draft.validate()[MenuItemCreateField.price.key], 'price');
      expect(draft.buildCreateItemBody(), isNull);
    });

    test('خالی کردن قیمت آن را از بدنه برمی‌دارد', () {
      final draft = _validDraft().editPrice(null);

      expect(draft.price, isNull);
      expect(draft.buildCreateItemBody(), isNull);
    });

    test('ناموجود کردن آیتم تغییر است و false را در بدنه می‌فرستد', () {
      final draft = _validDraft().editAvailable(false);

      expect(draft.hasChanges, isTrue);
      expect(draft.buildCreateItemBody()!.toMultipart()['available'], 'false');
    });

    test('انتخاب دسته تنها تغییر محتوا نیست و بدنهٔ کامل هم ندارد', () {
      const draft = MenuItemCreateDraft(categoryId: 'cat-1');

      expect(draft.hasChanges, isFalse);
      expect(draft.buildCreateItemBody(), isNull);
    });

    test('revert همه‌چیز را پاک می‌کند ولی دستهٔ انتخابی می‌ماند', () {
      final draft = _validDraft().editDescription('توضیح').withFieldErrors(
        <String, String>{'name': 'خطا'},
      );

      final reverted = draft.revert();

      expect(reverted.categoryId, 'cat-1');
      expect(reverted.name, isEmpty);
      expect(reverted.price, isNull);
      expect(reverted.description, isEmpty);
      expect(reverted.available, isTrue);
      expect(reverted.fieldErrors, isEmpty);
    });

    test(
      'ویرایش یک فیلد خطای همان فیلد را پاک می‌کند و بقیه را نگه می‌دارد',
      () {
        final draft = _validDraft().withFieldErrors(<String, String>{
          'name': 'نام نامعتبر',
          'price': 'قیمت نامعتبر',
        });

        final next = draft.editName('چای سبز');

        expect(next.fieldErrors, <String, String>{'price': 'قیمت نامعتبر'});
      },
    );

    test('پرچم انتشار با ویرایش فیلد از دست نمی‌رود', () {
      final draft = _validDraft().markPublishing(true);

      expect(draft.editPrice(60000).publishing, isTrue);
      expect(draft.markPublishing(false).publishing, isFalse);
    });
  });

  group('MenuCategoryDraft', () {
    test('حالت ساخت تا نام نگیرد تغییری ندارد', () {
      final draft = MenuCategoryDraft.create();

      expect(draft.isRename, isFalse);
      expect(draft.hasChanges, isFalse);
      expect(draft.buildCreateCategoryBody('menu-1'), isNull);
    });

    test('ساخت نام تمیزشده را با menuId می‌فرستد', () {
      final draft = MenuCategoryDraft.create().editName('  نوشیدنی  ');

      expect(draft.hasChanges, isTrue);
      expect(
        draft.buildCreateCategoryBody('menu-1')!.toMultipart(),
        <String, String>{'menuId': 'menu-1', 'name': 'نوشیدنی'},
      );
      expect(draft.buildUpdateCategoryBody(), isNull);
    });

    test('نام فقط فاصله نامعتبر است و بدنه نمی‌سازد', () {
      final draft = MenuCategoryDraft.create().editName('   ');

      expect(draft.validate()['name'], 'required');
      expect(draft.buildCreateCategoryBody('menu-1'), isNull);
    });

    test('تغییر نام بدون تفاوت بدنه ندارد', () {
      final draft = MenuCategoryDraft.rename(_category());

      expect(draft.hasChanges, isFalse);
      expect(draft.buildUpdateCategoryBody(), isNull);
    });

    test('تغییر نام واقعی فقط categoryId و name را می‌فرستد', () {
      final draft = MenuCategoryDraft.rename(_category()).editName('گرم');

      expect(draft.buildCreateCategoryBody('menu-1'), isNull);
      expect(draft.buildUpdateCategoryBody()!.toMultipart(), <String, String>{
        'categoryId': 'cat-1',
        'name': 'گرم',
      });
    });

    test('revert نام را به نسخهٔ سرور برمی‌گرداند', () {
      final draft = MenuCategoryDraft.rename(
        _category(),
      ).editName('گرم').withFieldErrors(<String, String>{'name': 'خطا'});

      final reverted = draft.revert();

      expect(reverted.name, 'نوشیدنی');
      expect(reverted.hasChanges, isFalse);
      expect(reverted.fieldErrors, isEmpty);
    });
  });

  group('نگاشت خطاهای فیلد', () {
    test('فیلدهای مستند آیتم را نگه می‌دارد و بقیه را به فرم می‌برد', () {
      final errors = mapItemCreateFieldErrors(<ApiFieldError>[
        _fieldError('name', 'نام الزامی است'),
        _fieldError('price', 'قیمت نامعتبر'),
        _fieldError('(body)', 'فیلد ناشناخته'),
        _fieldError('name', 'خطای دوم نام'),
      ]);

      expect(errors, <String, String>{
        'name': 'نام الزامی است',
        'price': 'قیمت نامعتبر',
        '': 'فیلد ناشناخته',
      });
    });

    test('فیلدهای مستند دسته را نگه می‌دارد و بقیه را به فرم می‌برد', () {
      final errors = mapCategoryFieldErrors(<ApiFieldError>[
        _fieldError('name', 'نام الزامی است'),
        _fieldError('menuId', 'منو پیدا نشد'),
      ]);

      expect(errors, <String, String>{
        'name': 'نام الزامی است',
        '': 'منو پیدا نشد',
      });
    });

    test('فهرست خالی نقشهٔ خالی می‌دهد', () {
      expect(mapItemCreateFieldErrors(const <ApiFieldError>[]), isEmpty);
      expect(mapCategoryFieldErrors(const <ApiFieldError>[]), isEmpty);
    });
  });
}
