import 'package:avyd_mobile/core/menu/menu_multipart.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('flattenMultipart', () {
    test('نگاشت تخت کلیدها را نگه می‌دارد و bool و عدد را متن می‌کند', () {
      final fields = flattenMultipart(<String, Object?>{
        'name': 'چای',
        'price': 50000,
        'available': false,
        'required': true,
      });

      expect(fields, <String, String>{
        'name': 'چای',
        'price': '50000',
        'available': 'false',
        'required': 'true',
      });
    });

    test('عضو آرایه با ایندکس می‌آید و ویژگی‌اش با نقطه، نه براکت', () {
      final fields = flattenMultipart(<String, Object?>{
        'optionGroups': <Object?>[
          <String, Object?>{
            'name': 'اندازه',
            'options': <Object?>[
              <String, Object?>{'name': 'بزرگ', 'priceDelta': 20000},
            ],
          },
        ],
      });

      expect(fields, <String, String>{
        'optionGroups[0].name': 'اندازه',
        'optionGroups[0].options[0].name': 'بزرگ',
        'optionGroups[0].options[0].priceDelta': '20000',
      });
      // مسیر براکت خالی هرگز ساخته نمی‌شود.
      expect(fields.keys.where((key) => key.contains('[]')), isEmpty);
    });

    test('آرایهٔ خالی و مقدار null اصلاً فیلد نمی‌سازند', () {
      final fields = flattenMultipart(<String, Object?>{
        'translations': <Object?>[],
        'image': null,
        'name': 'چای',
      });

      expect(fields, <String, String>{'name': 'چای'});
    });

    test('آرایهٔ تودرتو زیر نگاشت مسیر کامل می‌سازد', () {
      final fields = flattenMultipart(<String, Object?>{
        'recipe': <String, Object?>{
          'ingredients': <Object?>[
            <String, Object?>{'stockId': 's-1', 'quantity': 2},
          ],
        },
      });

      expect(fields, <String, String>{
        'recipe[ingredients][0].stockId': 's-1',
        'recipe[ingredients][0].quantity': '2',
      });
    });

    test('صفر و رشتهٔ خالی مقدارند و حذف نمی‌شوند', () {
      final fields = flattenMultipart(<String, Object?>{
        'price': 0,
        'description': '',
      });

      expect(fields, <String, String>{'price': '0', 'description': ''});
    });
  });
}
