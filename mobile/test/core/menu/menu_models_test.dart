import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _tree() => <String, dynamic>{
  'id': 'menu-1',
  'name': 'منوی آوید',
  'slug': 'avyd',
  'categories': <Object?>[
    <String, dynamic>{
      'id': 'cat-1',
      'name': 'نوشیدنی',
      'items': <Object?>[
        <String, dynamic>{
          'id': 'item-1',
          'name': 'چای',
          'description': 'چای تازه',
          'price': 50000,
          'available': true,
          'image': 'media/1',
          'optionGroups': <Object?>[
            <String, dynamic>{
              'name': 'اندازه',
              'required': true,
              'options': <Object?>[
                <String, dynamic>{'name': 'کوچک', 'priceDelta': 0},
                <String, dynamic>{'name': 'بزرگ', 'priceDelta': 20000},
              ],
            },
          ],
        },
      ],
    },
    <String, dynamic>{
      'id': 'cat-2',
      'name': 'غذا',
      'items': <Object?>[
        <String, dynamic>{'id': 'item-2', 'name': 'پیتزا', 'price': 300000},
      ],
    },
  ],
};

void main() {
  group('MenuDetail.fromJson', () {
    test('درخت منو را با دسته‌ها و آیتم‌ها می‌خواند', () {
      final menu = MenuDetail.fromJson(_tree());

      expect(menu.id, 'menu-1');
      expect(menu.name, 'منوی آوید');
      expect(menu.slug, 'avyd');
      expect(menu.categories, hasLength(2));
      expect(menu.items.map((item) => item.id), <String>['item-1', 'item-2']);
      expect(menu.itemById('item-2')?.name, 'پیتزا');
      expect(menu.itemById('missing'), isNull);
    });

    test('گروه‌های گزینه با required و priceDelta خوانده می‌شوند', () {
      final item = MenuDetail.fromJson(_tree()).itemById('item-1')!;

      expect(item.price, 50000);
      expect(item.available, isTrue);
      expect(item.optionGroups, hasLength(1));
      final group = item.optionGroups.single;
      expect(group.name, 'اندازه');
      expect(group.required, isTrue);
      expect(group.options.map((option) => option.priceDelta), <int>[0, 20000]);
      expect(group.optionNamed('بزرگ')?.priceDelta, 20000);
      expect(group.optionNamed('غول'), isNull);
    });

    test('پوشش کامل {success, data} را هم می‌پذیرد', () {
      final menu = MenuDetail.fromJson(<String, dynamic>{
        'success': true,
        'message': 'ok',
        'statusCode': 200,
        'data': _tree(),
      });

      expect(menu.id, 'menu-1');
      expect(menu.items, hasLength(2));
    });

    test('آیتم بدون optionGroups لیست خالی می‌گیرد، نه null', () {
      final item = MenuDetail.fromJson(_tree()).itemById('item-2')!;

      expect(item.optionGroups, isEmpty);
    });

    test('پرچم available غایب ناموجود خوانده می‌شود', () {
      final item = MenuDetail.fromJson(_tree()).itemById('item-2')!;

      expect(item.available, isFalse);
    });

    test('فیلد گمشده با پیش‌فرض امن خوانده می‌شود', () {
      final menu = MenuDetail.fromJson(<String, dynamic>{});

      expect(menu.id, '');
      expect(menu.name, '');
      expect(menu.slug, '');
      expect(menu.categories, isEmpty);
      expect(menu.items, isEmpty);
    });

    test('id قدیمی _id هم خوانده می‌شود', () {
      final menu = MenuDetail.fromJson(<String, dynamic>{'_id': 'legacy-menu'});

      expect(menu.id, 'legacy-menu');
    });

    test('دستهٔ هر آیتم بدون درخواست دوم پیدا می‌شود', () {
      final menu = MenuDetail.fromJson(_tree());

      expect(menu.categoryOfItem('item-2')?.name, 'غذا');
      expect(menu.categoryOfItem('missing'), isNull);
    });
  });

  group('MenuCategory.fromJson', () {
    test('پوشش {success, data} را هم می‌پذیرد', () {
      final category = MenuCategory.fromJson(<String, dynamic>{
        'success': true,
        'message': 'ok',
        'data': <String, dynamic>{
          'id': 'cat-1',
          'name': 'نوشیدنی',
          'items': <Object?>[
            <String, dynamic>{'id': 'item-1', 'name': 'چای'},
          ],
        },
      });

      expect(category.id, 'cat-1');
      expect(category.name, 'نوشیدنی');
      expect(category.items.single.name, 'چای');
    });
  });

  group('MenuItem.fromJson', () {
    test('بدنهٔ خام را مثل قبل می‌خواند', () {
      final item = MenuItem.fromJson(<String, dynamic>{
        'id': 'item-1',
        'name': 'چای',
        'price': 50000,
        'available': true,
      });

      expect(item.id, 'item-1');
      expect(item.name, 'چای');
      expect(item.price, 50000);
      expect(item.available, isTrue);
    });

    test('پوشش {success, data} را هم می‌پذیرد', () {
      final item = MenuItem.fromJson(<String, dynamic>{
        'success': true,
        'message': 'ok',
        'statusCode': 200,
        'data': <String, dynamic>{
          'id': 'item-1',
          'name': 'چای',
          'price': 50000,
          'available': true,
        },
      });

      expect(item.id, 'item-1');
      expect(item.name, 'چای');
      expect(item.price, 50000);
      expect(item.available, isTrue);
    });

    test('فیلد گمشده و پرچم غایب با پیش‌فرض امن خوانده می‌شوند', () {
      final item = MenuItem.fromJson(<String, dynamic>{});

      expect(item.id, '');
      expect(item.name, '');
      expect(item.price, 0);
      expect(item.available, isFalse);
      expect(item.optionGroups, isEmpty);
    });
  });

  group('MenuSummary.fromJson', () {
    test('ردیف فهرست منوها را با شمارنده‌ها می‌خواند', () {
      final menu = MenuSummary.fromJson(<String, dynamic>{
        'id': 'menu-1',
        'name': 'منوی آوید',
        'slug': 'avyd',
        'categoriesCount': 2,
        'itemsCount': 7,
      });

      expect(menu.id, 'menu-1');
      expect(menu.name, 'منوی آوید');
      expect(menu.slug, 'avyd');
      expect(menu.categoriesCount, 2);
      expect(menu.itemsCount, 7);
    });

    test('فیلد گمشده با پیش‌فرض امن خوانده می‌شود', () {
      final menu = MenuSummary.fromJson(<String, dynamic>{});

      expect(menu.id, '');
      expect(menu.name, '');
      expect(menu.slug, '');
      expect(menu.categoriesCount, 0);
      expect(menu.itemsCount, 0);
    });

    test('id قدیمی _id هم خوانده می‌شود', () {
      final menu = MenuSummary.fromJson(<String, dynamic>{'_id': 'legacy'});

      expect(menu.id, 'legacy');
    });

    test('پوشش {success, data} را هم می‌پذیرد', () {
      final menu = MenuSummary.fromJson(<String, dynamic>{
        'success': true,
        'data': <String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
          'itemsCount': 7,
        },
      });

      expect(menu.id, 'menu-1');
      expect(menu.name, 'منوی آوید');
      expect(menu.itemsCount, 7);
    });
  });
}
