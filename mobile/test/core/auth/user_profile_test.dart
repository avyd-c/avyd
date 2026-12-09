import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/auth/user_profile.dart';

/// پاسخ‌های سیم را همان‌طور می‌سازیم که سرور می‌فرستد:
/// `UserSerializer` فیلد `role` دارد و `EmployeeSerializer` ندارد ولی
/// `username` دارد.
void main() {
  SessionState signedInWith(UserProfile user) =>
      SessionState(status: SessionStatus.signedIn, user: user);

  group('نقش کاربر از پاسخ سرور', () {
    test('مالک role را همان‌طور که سرور فرستاده نگه می‌دارد', () {
      final user = UserProfile.fromJson(<String, dynamic>{
        '_id': 'owner-1',
        'name': 'مالک',
        'phonenumber': '09120000000',
        'role': 'user',
      });

      expect(user.role, 'user');
      expect(canUseAssistant(signedInWith(user)), isTrue);
    });

    test('ادمین از role عبور می‌کند و دستیار را می‌بیند', () {
      final user = UserProfile.fromJson(<String, dynamic>{
        '_id': 'admin-1',
        'name': 'ادمین',
        'phonenumber': '09120000001',
        'role': 'admin',
      });

      expect(user.role, 'admin');
      expect(canUseAssistant(signedInWith(user)), isTrue);
    });

    test('پاسخ کارمند role ندارد ولی با username کارمند شناخته می‌شود', () {
      final user = UserProfile.fromJson(<String, dynamic>{
        '_id': 'employee-1',
        'ownerId': 'owner-1',
        'username': 'staff',
        'name': 'کارمند',
      });

      expect(user.role, 'employee');
      expect(canUseAssistant(signedInWith(user)), isFalse);
    });

    test('پاسخ بدون role و بدون username مالک فرض می‌شود', () {
      final user = UserProfile.fromJson(<String, dynamic>{
        '_id': 'legacy-1',
        'name': 'قدیمی',
        'phonenumber': '09120000002',
      });

      expect(user.role, 'user');
      expect(canUseAssistant(signedInWith(user)), isTrue);
    });
  });
}
