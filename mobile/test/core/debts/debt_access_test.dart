import 'package:avyd_mobile/core/debts/debt_access.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:flutter_test/flutter_test.dart';

ApiFailure _failure(int? statusCode) =>
    ApiFailure(kind: FailureKind.invalidRequest, statusCode: statusCode);

void main() {
  group('دستهٔ خطای دفتر بدهی', () {
    test('۴۰۳ یعنی اجازه ندارید', () {
      expect(debtFailureKindOf(_failure(403)), DebtFailureKind.forbidden);
    });

    test('۴۰۴ یعنی پیدا نشد یا برای این حساب دیده نمی‌شود', () {
      expect(debtFailureKindOf(_failure(404)), DebtFailureKind.notFound);
    });

    test('بقیهٔ کدها و خطای بی‌کد عمومی‌اند', () {
      expect(debtFailureKindOf(_failure(400)), DebtFailureKind.other);
      expect(debtFailureKindOf(_failure(500)), DebtFailureKind.other);
      expect(debtFailureKindOf(_failure(null)), DebtFailureKind.other);
      expect(debtFailureKindOf(null), DebtFailureKind.other);
    });
  });
}
