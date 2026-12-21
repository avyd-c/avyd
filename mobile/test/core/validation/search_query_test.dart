import 'package:avyd_mobile/core/validation/search_query.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('capSearchQuery', () {
    test('۸۰ کاراکتر دست‌نخورده می‌ماند', () {
      final value = 'x' * searchQueryMaxLength;
      expect(capSearchQuery(value), value);
    });

    test('۸۱ کاراکتر به ۸۰ کوتاه می‌شود', () {
      expect(capSearchQuery('x' * 81), 'x' * searchQueryMaxLength);
    });

    test('فاصله‌ها حذف نمی‌شوند؛ فقط طول سقف دارد', () {
      expect(capSearchQuery('  علی  '), '  علی  ');

      final capped = capSearchQuery(' ${'x' * 100}');
      expect(capped, hasLength(searchQueryMaxLength));
      expect(capped.startsWith(' '), isTrue);
    });

    test('رشتهٔ کوتاه‌تر از سقف همان‌طور برمی‌گردد', () {
      expect(capSearchQuery(''), '');
      expect(capSearchQuery('علی'), 'علی');
    });
  });
}
