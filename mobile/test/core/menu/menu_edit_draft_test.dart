import 'package:avyd_mobile/core/menu/menu_edit_draft.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:flutter_test/flutter_test.dart';

MenuItem _item({
  String id = 'item-1',
  int price = 50000,
  String description = 'چای تازه',
  bool available = true,
}) => MenuItem(
  id: id,
  name: 'چای',
  price: price,
  available: available,
  description: description,
);

ApiFieldError _fieldError(String field, String message) =>
    ApiFieldError(field: field, code: 'invalid', message: message);

void main() {
  group('MenuEditDraft', () {
    test('آیتم بارگذاری‌شده پیش‌نویس تمیزی می‌سازد که بدنه ندارد', () {
      final draft = MenuEditDraft.fromItem(_item());

      expect(draft.itemId, 'item-1');
      expect(draft.price, 50000);
      expect(draft.description, 'چای تازه');
      expect(draft.available, isTrue);
      expect(draft.hasChanges, isFalse);
      expect(draft.changedFields, isEmpty);
      expect(draft.buildUpdateItemBody(), isNull);
      expect(draft.publishing, isFalse);
      expect(draft.conflict, isNull);
    });

    test('تغییر قیمت فقط price را در بدنه می‌گذارد', () {
      final draft = MenuEditDraft.fromItem(_item()).editPrice(65000);

      expect(draft.hasChanges, isTrue);
      expect(draft.changedFields, <MenuEditField>[MenuEditField.price]);
      final body = draft.buildUpdateItemBody()!;
      expect(body.toJson(), <String, dynamic>{
        'itemId': 'item-1',
        'price': 65000,
      });
      expect(body.toJson().containsKey('description'), isFalse);
      expect(body.toJson().containsKey('available'), isFalse);
    });

    test('تغییر توضیحات فقط description را می‌فرستد، حتی به رشتهٔ خالی', () {
      final draft = MenuEditDraft.fromItem(_item()).editDescription('');

      expect(draft.changedFields, <MenuEditField>[MenuEditField.description]);
      expect(draft.buildUpdateItemBody()!.toJson(), <String, dynamic>{
        'itemId': 'item-1',
        'description': '',
      });
    });

    test('ناموجود کردن آیتم available=false را می‌فرستد، نه حذفش', () {
      final draft = MenuEditDraft.fromItem(_item()).editAvailable(false);

      final json = draft.buildUpdateItemBody()!.toJson();
      expect(json.containsKey('available'), isTrue);
      expect(json['available'], isFalse);
    });

    test('هر سه فیلد عوض‌شده، هر سه را با مقدار جاری می‌فرستد', () {
      final draft = MenuEditDraft.fromItem(_item())
          .editPrice(0)
          .editDescription('بدون چای')
          .editAvailable(false);

      expect(draft.changedFields, <MenuEditField>[
        MenuEditField.price,
        MenuEditField.description,
        MenuEditField.available,
      ]);
      expect(draft.buildUpdateItemBody()!.toJson(), <String, dynamic>{
        'itemId': 'item-1',
        'price': 0,
        'description': 'بدون چای',
        'available': false,
      });
    });

    test('برگرداندن یک فیلد به مقدار اولیه آن را از diff برمی‌دارد', () {
      final draft = MenuEditDraft.fromItem(_item())
          .editPrice(65000)
          .editPrice(50000);

      expect(draft.hasChanges, isFalse);
      expect(draft.buildUpdateItemBody(), isNull);
    });

    test('revert همه‌چیز را به نسخهٔ بارگذاری‌شده برمی‌گرداند', () {
      final draft = MenuEditDraft.fromItem(_item())
          .editPrice(65000)
          .editAvailable(false)
          .withFieldErrors(<String, String>{'price': 'خطا'})
          .revert();

      expect(draft.price, 50000);
      expect(draft.available, isTrue);
      expect(draft.hasChanges, isFalse);
      expect(draft.fieldErrors, isEmpty);
      expect(draft.conflict, isNull);
    });

    test('ویرایش یک فیلد خطای همان فیلد را پاک می‌کند و بقیه را نگه می‌دارد', () {
      final draft = MenuEditDraft.fromItem(_item()).withFieldErrors(
        <String, String>{'price': 'قیمت نامعتبر', 'description': 'توضیح'},
      );

      final next = draft.editPrice(60000);

      expect(next.fieldErrors, <String, String>{'description': 'توضیح'});
      expect(next.conflict, same(draft.conflict));
    });

    test('پرچم انتشار با ویرایش فیلد از دست نمی‌رود', () {
      final draft = MenuEditDraft.fromItem(_item()).markPublishing(true);

      expect(draft.editPrice(60000).publishing, isTrue);
      expect(draft.markPublishing(false).publishing, isFalse);
    });
  });

  group('classifyMenuEditConflict', () {
    test('نسخهٔ یکسان تعارضی ندارد', () {
      final baseline = MenuItemEditable.fromItem(_item());

      expect(
        classifyMenuEditConflict(
          baseline: baseline,
          server: MenuItemEditable.fromItem(_item()),
        ),
        isNull,
      );
    });

    test('قیمت تغییر‌کرده روی سرور تعارض با همان فیلد است', () {
      final conflict = classifyMenuEditConflict(
        baseline: MenuItemEditable.fromItem(_item()),
        server: MenuItemEditable.fromItem(_item(price: 90000)),
      );

      expect(conflict, isNotNull);
      expect(conflict!.fields, <MenuEditField>[MenuEditField.price]);
      expect(conflict.server.price, 90000);
    });

    test('چند فیلد تغییر‌کرده به ترتیب ثابت enum گزارش می‌شود', () {
      final conflict = classifyMenuEditConflict(
        baseline: MenuItemEditable.fromItem(_item()),
        server: MenuItemEditable.fromItem(
          _item(price: 90000, description: 'دیگر', available: false),
        ),
      );

      expect(conflict!.fields, <MenuEditField>[
        MenuEditField.price,
        MenuEditField.description,
        MenuEditField.available,
      ]);
    });

    test('ویرایش خود کاربر تعارض نیست؛ فقط baseline با سرور مقایسه می‌شود', () {
      final draft = MenuEditDraft.fromItem(_item()).editPrice(80000);

      final conflict = classifyMenuEditConflict(
        baseline: draft.baseline,
        server: MenuItemEditable.fromItem(_item()),
      );

      expect(conflict, isNull);
      expect(draft.price, 80000);
    });
  });

  group('پذیرفتن نسخهٔ سرور', () {
    test('adoptServer مقدارها و baseline را از سرور می‌گیرد و تعارض را پاک می‌کند', () {
      final server = MenuItemEditable.fromItem(_item(price: 90000));
      final draft = MenuEditDraft.fromItem(_item())
          .editPrice(70000)
          .withConflict(MenuEditConflict(server: server, fields: <MenuEditField>[MenuEditField.price]));

      final next = draft.adoptServer(server);

      expect(next.price, 90000);
      expect(next.baseline.price, 90000);
      expect(next.hasChanges, isFalse);
      expect(next.conflict, isNull);
    });

    test('rebase فقط فیلدهای ارسال‌شده را نگه می‌دارد و بقیه را از سرور می‌گیرد', () {
      final server = MenuItemEditable.fromItem(
        _item(price: 70000, description: 'نسخهٔ سرور', available: false),
      );
      final draft = MenuEditDraft.fromItem(_item()).editPrice(70000);
      final sent = draft.buildUpdateItemBody()!;

      final next = draft.rebase(server, sent);

      expect(next.baseline, server);
      expect(next.price, 70000); // ارسال شده: مقدار محلی
      expect(next.description, 'نسخهٔ سرور'); // نفرستاده: مقدار سرور
      expect(next.available, isFalse); // نفرستاده: مقدار سرور
      expect(next.hasChanges, isFalse);
    });

    test('ویرایش هم‌زمان وب روی فیلد نفرستاده تغییر فانتوم نمی‌سازد', () {
      // سرور بعد از نوشتن ما: available همان چیزی است که فرستادیم، ولی قیمت
      // را کس دیگری در این فاصله عوض کرده است.
      final server = MenuItemEditable.fromItem(
        _item(price: 90000, available: false),
      );
      final draft = MenuEditDraft.fromItem(_item()).editAvailable(false);
      final sent = draft.buildUpdateItemBody()!;

      final next = draft.rebase(server, sent);

      expect(next.price, 90000);
      expect(next.available, isFalse);
      expect(next.hasChanges, isFalse);
    });
  });

  group('parseMenuPrice', () {
    test('عدد لاتین و فارسی و فاصله‌های دورش را می‌پذیرد', () {
      expect(parseMenuPrice('50000'), 50000);
      expect(parseMenuPrice(' ۵۰۰۰۰ '), 50000);
      expect(parseMenuPrice('٠'), 0);
      expect(parseMenuPrice('0'), 0);
    });

    test('خالی، منفی و متن قیمت نیست', () {
      expect(parseMenuPrice(''), isNull);
      expect(parseMenuPrice('  '), isNull);
      expect(parseMenuPrice('-5'), isNull);
      expect(parseMenuPrice('abc'), isNull);
    });

    test('بیشتر از سقف ستون قیمت پذیرفته نمی‌شود', () {
      expect(parseMenuPrice('$menuPriceMax'), menuPriceMax);
      expect(parseMenuPrice('${menuPriceMax + 1}'), isNull);
    });
  });

  group('mapItemUpdateFieldErrors', () {
    test('فیلدهای مستند را نگه می‌دارد و بقیه را به فرم می‌برد', () {
      final errors = mapItemUpdateFieldErrors(<ApiFieldError>[
        _fieldError('price', 'قیمت نامعتبر'),
        _fieldError('(body)', 'فیلد ناشناخته'),
        _fieldError('price', 'خطای دوم قیمت'),
      ]);

      expect(errors, <String, String>{
        'price': 'قیمت نامعتبر',
        menuEditFormErrorKey: 'فیلد ناشناخته',
      });
    });

    test('فهرست خالی نقشهٔ خالی می‌دهد', () {
      expect(mapItemUpdateFieldErrors(const <ApiFieldError>[]), isEmpty);
    });
  });
}
