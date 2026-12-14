import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/features/assistant/assistant_controller.dart';
import 'package:avyd_mobile/features/debts/debts_controller.dart';
import 'package:avyd_mobile/features/menu/menu_controller.dart';
import 'package:avyd_mobile/features/orders/orders_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// آیا تغییر نشست باید state مالک قبلی را پاک کند؟
///
/// خروج (و انقضای نشست) همیشه `true` است — به‌جز وقتی از قبل `signedOut`
/// بوده‌ایم، وگرنه اینترسپتور با هر ۴۰۱ دوباره reset می‌زند و حلقه می‌شود.
/// ورود کاربر تازه هم `true` است؛ چه از `signedOut` بیاید و چه مستقیم جای
/// کاربر قبلی بنشیند — تا گفتگوی دستیار با کوکی‌های کاربر تازه از نو ساخته شود.
bool shouldResetSessionScope(SessionState? previous, SessionState next) {
  if (previous == null) {
    return false;
  }
  if (next.status == SessionStatus.signedOut) {
    return previous.status != SessionStatus.signedOut;
  }
  if (next.status != SessionStatus.signedIn ||
      previous.status == SessionStatus.unknown) {
    return false;
  }
  return previous.user?.id != next.user?.id;
}

/// پاک‌کردن state وابسته به مالک با هر تغییر هویت نشست.
///
/// در ریشهٔ اپ یک‌بار watch می‌شود؛ `core/` به `features/` دسترسی ندارد، پس
/// اتصال همین‌جاست.
final sessionScopeProvider = Provider<void>((ref) {
  ref.listen<SessionState>(sessionControllerProvider, (previous, next) {
    if (!shouldResetSessionScope(previous, next)) {
      return;
    }
    ref.read(ordersControllerProvider.notifier).resetForSession();
    ref.invalidate(assistantControllerProvider);
    // دفتر بدهی هم مالک‌محور است: ردیف یا ماندهٔ کاربر قبلی نباید به نشست بعد
    // برسد. Notifier با invalidate از نو ساخته می‌شود (state پیش‌فرض).
    ref.invalidate(debtsControllerProvider);
    // مرور منو هم دادهٔ مالک است (نام منوها و درخت آیتم‌ها)؛ بعد از
    // خروج/ورود کاربر دیگر نباید چیزی از مالک قبلی روی صفحه بماند.
    ref.invalidate(menuBrowseControllerProvider);
  });
});
