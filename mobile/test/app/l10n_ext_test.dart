import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations_fa.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final l10n = AppLocalizationsFa();

  group('localizeValidationToken', () {
    test('توکن‌های سفارش دستی ترجمه می‌شوند', () {
      expect(localizeValidationToken(l10n, 'min'), l10n.errorMin);
      expect(localizeValidationToken(l10n, 'max'), l10n.errorMax);
      expect(localizeValidationToken(l10n, 'maxLength'), l10n.errorMaxLength);
      expect(
        localizeValidationToken(l10n, 'unknownGroup'),
        l10n.errorOptionGroupUnknown,
      );
      expect(
        localizeValidationToken(l10n, 'unknownOption'),
        l10n.errorOptionUnknown,
      );
      // قیمت منو (ساخت/ویرایش) پیام مشترک دارد.
      expect(localizeValidationToken(l10n, 'price'), l10n.menuEditErrorPrice);
    });

    test('توکن ناشناخته errorUnknown است', () {
      expect(localizeValidationToken(l10n, 'nope'), l10n.errorUnknown);
    });
  });
}
