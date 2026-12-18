import 'package:avyd_mobile/core/orders/dropdown_value.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('مقدار دراپ‌داون', () {
    test('مقدار موجود همان می‌ماند', () {
      expect(
        clampDropdownValue('ready', <String>['', 'pending', 'ready']),
        'ready',
      );
    });

    test('مقدار حذف‌شده به گزینهٔ بازگشتی می‌رود', () {
      expect(
        clampDropdownValue('ready', <String>['', 'pending'], fallback: ''),
        '',
      );
    });

    test('بدون گزینهٔ بازگشتی، اولین گزینه انتخاب می‌شود', () {
      expect(clampDropdownValue('gone', <String>['m1', 'm2']), 'm1');
    });

    test('فهرست خالی همان بازگشتی است', () {
      expect(clampDropdownValue('m1', const <String>[]), '');
    });

    test('گزینه‌ها می‌توانند Iterable تنبل باشند', () {
      expect(
        clampDropdownValue(
          'm2',
          <String>['m1', 'm2'].where((id) => id.isNotEmpty),
        ),
        'm2',
      );
    });

    test('انتخاب خالی با گزینهٔ خالی موجود می‌ماند', () {
      expect(clampDropdownValue('', <String>['', 'pending']), '');
    });
  });
}
