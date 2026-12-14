import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/auth/user_profile.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  const unknown = SessionState(); // status پیش‌فرض = unknown
  const signedOut = SessionState(status: SessionStatus.signedOut);
  const owner = UserProfile(
    id: 'owner',
    name: 'مالک',
    phonenumber: '09120000000',
  );
  const employee = UserProfile(
    id: 'employee',
    name: 'کارمند',
    phonenumber: '09120000001',
    role: 'employee',
  );
  const signedIn = SessionState(status: SessionStatus.signedIn, user: owner);
  const employeeSignedIn = SessionState(
    status: SessionStatus.signedIn,
    user: employee,
  );

  group('تا وقتی جواب سرور نرسیده', () {
    test('هر مسیری جز splash به splash می‌رود', () {
      expect(redirectFor(AppRoutes.login, unknown), AppRoutes.splash);
      expect(redirectFor(AppRoutes.orders, unknown), AppRoutes.splash);
      expect(redirectFor(AppRoutes.menu, unknown), AppRoutes.splash);
      expect(redirectFor(AppRoutes.assistant, unknown), AppRoutes.splash);
    });

    test('روی splash می‌ماند (بی‌نهایت loop نمی‌شود)', () {
      expect(redirectFor(AppRoutes.splash, unknown), isNull);
    });
  });

  group('کاربر وارد نشده', () {
    test('هر مسیری جز login به login می‌رود', () {
      expect(redirectFor(AppRoutes.splash, signedOut), AppRoutes.login);
      expect(redirectFor(AppRoutes.orders, signedOut), AppRoutes.login);
      expect(redirectFor(AppRoutes.assistant, signedOut), AppRoutes.login);
    });

    test('روی login می‌ماند', () {
      expect(redirectFor(AppRoutes.login, signedOut), isNull);
    });
  });

  group('کاربر وارد شده', () {
    test('از login یا splash به سفارش‌ها می‌رود', () {
      expect(redirectFor(AppRoutes.login, signedIn), AppRoutes.orders);
      expect(redirectFor(AppRoutes.splash, signedIn), AppRoutes.orders);
    });

    test('shell قدیمی به سفارش‌ها هدایت می‌شود', () {
      expect(redirectFor(AppRoutes.shell, signedIn), AppRoutes.orders);
    });

    test('داخل خود مسیرهای مجاز دست نمی‌خورد', () {
      expect(redirectFor(AppRoutes.orders, signedIn), isNull);
      expect(redirectFor(AppRoutes.assistant, signedIn), isNull);
      expect(
        redirectFor('${AppRoutes.orders}/abc123', signedIn),
        isNull,
      );
    });

    test('صفحهٔ سفارش دستی هم پشت ورود است', () {
      expect(isBusinessLocation(AppRoutes.newOrder), isTrue);
      expect(redirectFor(AppRoutes.newOrder, signedIn), isNull);
      expect(
        redirectFor(AppRoutes.newOrder, signedOut),
        AppRoutes.login,
      );
      expect(
        loginLocationFor(AppRoutes.newOrder),
        '/login?from=%2Forders%2Fnew',
      );
    });

    test('مسیر ناشناخته به سفارش‌ها می‌رود', () {
      expect(redirectFor('/nowhere', signedIn), AppRoutes.orders);
    });
  });

  group('بازگشت به مقصد قبلی بعد از ورود', () {
    test('مقصد کسب‌وکار در نشانی ورود نگه داشته می‌شود', () {
      expect(loginLocationFor(AppRoutes.orders), '/login?from=%2Forders');
      expect(
        loginLocationFor('${AppRoutes.orders}/abc'),
        '/login?from=%2Forders%2Fabc',
      );
      expect(loginLocationFor(AppRoutes.login), AppRoutes.login);
      expect(loginLocationFor(AppRoutes.splash), AppRoutes.login);
    });

    test('بعد از ورود به همان مقصد برمی‌گردیم', () {
      expect(
        returnAfterLogin(signedIn, '${AppRoutes.orders}/abc'),
        '${AppRoutes.orders}/abc',
      );
      expect(
        returnAfterLogin(signedIn, AppRoutes.assistant),
        AppRoutes.assistant,
      );
      expect(returnAfterLogin(signedIn, null), isNull);
      expect(returnAfterLogin(signedIn, AppRoutes.login), isNull);
      expect(returnAfterLogin(signedIn, '/nowhere'), isNull);
    });

    test('کارمند به دستیار برنمی‌گردد', () {
      expect(returnAfterLogin(employeeSignedIn, AppRoutes.assistant), isNull);
      expect(
        returnAfterLogin(employeeSignedIn, AppRoutes.orders),
        AppRoutes.orders,
      );
    });

    test('فقط مقصدهای پشت ورود قابل بازگشت‌اند', () {
      expect(isBusinessLocation(AppRoutes.orders), isTrue);
      expect(isBusinessLocation('${AppRoutes.orders}/x'), isTrue);
      expect(isBusinessLocation(AppRoutes.menu), isTrue);
      expect(isBusinessLocation(AppRoutes.menuItem('m', 'i')), isTrue);
      expect(isBusinessLocation(AppRoutes.assistant), isTrue);
      expect(isBusinessLocation('${AppRoutes.assistant}/x'), isTrue);
      expect(isBusinessLocation(AppRoutes.login), isFalse);
      expect(isBusinessLocation(AppRoutes.splash), isFalse);
    });
  });

  group('کارمند', () {
    test('دستیار را نمی‌بیند', () {
      expect(canUseAssistant(employeeSignedIn), isFalse);
      expect(canUseAssistant(signedIn), isTrue);
    });

    test('دیپ‌لینک دستیار به سفارش‌ها برمی‌گردد', () {
      expect(redirectFor(AppRoutes.assistant, employeeSignedIn), AppRoutes.orders);
      expect(
        redirectFor('${AppRoutes.assistant}/deep', employeeSignedIn),
        AppRoutes.orders,
      );
    });

    test('سفارش‌ها و ورود همچنان کار می‌کنند', () {
      expect(redirectFor(AppRoutes.orders, employeeSignedIn), isNull);
      expect(redirectFor(AppRoutes.login, employeeSignedIn), AppRoutes.orders);
    });
  });

  group('مرور منو', () {
    test('مقصد کسب‌وکار است و بعد از ورود برمی‌گردد', () {
      expect(isBusinessLocation(AppRoutes.menu), isTrue);
      expect(isBusinessLocation(AppRoutes.menuDetail('m1')), isTrue);
      expect(isBusinessLocation(AppRoutes.menuItem('m1', 'i1')), isTrue);
      expect(loginLocationFor(AppRoutes.menu), '/login?from=%2Fmenu');
      expect(returnAfterLogin(signedIn, AppRoutes.menu), AppRoutes.menu);
      expect(redirectFor(AppRoutes.menu, signedIn), isNull);
      expect(redirectFor(AppRoutes.menu, signedOut), AppRoutes.login);
    });

    test('کارمند هم می‌تواند واردش شود (GET /menu فقط JWT می‌خواهد)', () {
      expect(redirectFor(AppRoutes.menu, employeeSignedIn), isNull);
      expect(
        returnAfterLogin(employeeSignedIn, AppRoutes.menu),
        AppRoutes.menu,
      );
    });

    test('مسیرهای تودرتو با قطعهٔ ثابت item از هم جدا می‌شوند', () {
      expect(AppRoutes.menuDetail('m1'), '/menu/m1');
      expect(AppRoutes.menuItem('m1', 'i1'), '/menu/m1/item/i1');
      expect(redirectFor(AppRoutes.menuItem('m1', 'i1'), signedIn), isNull);
    });

    test('شاخهٔ منو مستقل از نمایش دستیار است', () {
      expect(
        shellSelectedBranch(AppShellBranch.menu, showAssistant: false),
        AppShellBranch.menu,
      );
      expect(
        shellSelectedBranch(AppShellBranch.menu, showAssistant: true),
        AppShellBranch.menu,
      );
      expect(
        shellSelectedBranch(AppShellBranch.assistant, showAssistant: false),
        AppShellBranch.orders,
      );
    });
  });

  group('دفتر بدهی', () {
    test('مقصد کسب‌وکار است و بعد از ورود برمی‌گردد', () {
      expect(isBusinessLocation(AppRoutes.debts), isTrue);
      expect(isBusinessLocation('${AppRoutes.debts}/x'), isTrue);
      expect(
        loginLocationFor(AppRoutes.debts),
        '/login?from=%2Fdebts',
      );
      expect(returnAfterLogin(signedIn, AppRoutes.debts), AppRoutes.debts);
      expect(redirectFor(AppRoutes.debts, signedIn), isNull);
      expect(redirectFor(AppRoutes.debts, signedOut), AppRoutes.login);
    });

    test('کارمند هم می‌تواند واردش شود (قابلیت را سرور ۴۰۳ می‌سنجد)', () {
      expect(redirectFor(AppRoutes.debts, employeeSignedIn), isNull);
      expect(returnAfterLogin(employeeSignedIn, AppRoutes.debts), AppRoutes.debts);
    });

    test('شاخهٔ دستیارِ پنهان به سفارش‌ها نگاشت می‌شود', () {
      expect(
        shellSelectedBranch(
          AppShellBranch.assistant,
          showAssistant: false,
        ),
        AppShellBranch.orders,
      );
      expect(
        shellSelectedBranch(AppShellBranch.debts, showAssistant: false),
        AppShellBranch.debts,
      );
      expect(
        shellSelectedBranch(AppShellBranch.assistant, showAssistant: true),
        AppShellBranch.assistant,
      );
    });
  });
}
