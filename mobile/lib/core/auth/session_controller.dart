import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/core/auth/auth_repository.dart';
import 'package:avyd_mobile/core/auth/user_profile.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';

/// سه حالت ممکن — نه دو تا.
///
/// `unknown` را نگه داشته‌ایم چون تفاوت «هنوز نمی‌دانیم وارد است یا نه» با
/// «می‌دانیم وارد نیست» در UI فرق دارد: اولی صفحهٔ splash است، دومی صفحهٔ
/// ورود. حذف این حالت یعنی هر بار باز شدن اپ یک فلشِ صفحهٔ ورود می‌بینید.
enum SessionStatus { unknown, signedOut, signedIn }

/// آیا انقضای نشست باید پیام «نشست تمام شد؛ دوباره وارد شوید» نشان دهد؟
///
/// فقط وقتی نشست واقعاً برقرار بوده (`signedIn`). در `unknown` (بوت اولیه)
/// هنوز چیزی برای از دست دادن نبوده و در `signedOut` هم پیام تکراری است.
bool shouldAnnounceSessionExpiry(SessionStatus status) =>
    status == SessionStatus.signedIn;

class SessionState extends Equatable {
  const SessionState({
    this.status = SessionStatus.unknown,
    this.user,
    this.busy = false,
    this.failure,
  });

  final SessionStatus status;
  final UserProfile? user;

  /// درخواستی در جریان است (ورود، بررسی نشست، خروج).
  final bool busy;

  /// آخرین خطا — `null` یعنی خطایی نبوده. عمداً `copyWith` نداریم؛ هر state
  /// از نو ساخته می‌شود تا فراموش کردنِ پاک کردن یک `null` ممکن نباشد.
  final ApiFailure? failure;

  @override
  List<Object?> get props => <Object?>[status, user, busy, failure];
}

final sessionControllerProvider =
    NotifierProvider<SessionController, SessionState>(SessionController.new);

/// صاحب نشست — تنها منبع حقیقت برای «وارد شده یا نه».
///
/// الگو **کپیِ عیناً** `frontend/src/hooks/Auth.ts` است: در هر باز شدن اپ،
/// `GET /user/me` زده می‌شود و نتیجه تعیین می‌کند کجا برویم. اپ ناچار همین
/// کار را می‌کند چون access token ۱۵ دقیقه عمر دارد و کوکی refresh ممکن است
/// منقضی شده باشد.
///
/// قرارداد همهٔ متدها: `null` یعنی شکست، و علت در `state.failure` است. UI
/// هیچ‌وقت `try/catch` نمی‌بیند.
class SessionController extends Notifier<SessionState> {
  @override
  SessionState build() {
    // وقتی refresh از سمت شبکه شکست خورد، این callback نشست را می‌بندد.
    ref.read(apiClientProvider).onSessionExpired = _onSessionExpired;
    return const SessionState();
  }

  /// بررسی کوکی‌های ذخیره‌شده. یک‌بار در `initState` اپ صدا زده می‌شود.
  Future<void> bootstrap() async {
    if (state.status != SessionStatus.unknown) {
      return;
    }
    state = const SessionState(busy: true);
    try {
      final user = await ref.read(authRepositoryProvider).me();
      state = SessionState(status: SessionStatus.signedIn, user: user);
    } on ApiFailure catch (failure) {
      if (failure.isUnauthorized) {
        // کوکی هست ولی باطل است — تمیزش می‌کنیم تا دفعهٔ بعد از نو شروع نکند.
        await ref.read(apiClientProvider).clearCookies();
        state = const SessionState(status: SessionStatus.signedOut);
        return;
      }
      // شبکه خراب است: قضاوت نمی‌کنیم که کاربر وارد است یا نه. در `unknown`
      // می‌مانیم و splash پیام خطا + دکمهٔ تلاش دوباره نشان می‌دهد.
      state = SessionState(failure: failure);
    } on Object catch (error) {
      // خطای غیر HTTP (بدنهٔ نامنتظر یا requireData): همان قرارداد ApiFailure،
      // تا busy برای همیشه روشن نماند.
      state = SessionState(failure: ApiFailure.fromUnexpected(error));
    }
  }

  /// قدم اول: پرسیدن اینکه رمز هست یا باید OTP رفت.
  Future<PhoneProbe?> probePhone(String phonenumber) async {
    state = _with(busy: true);
    try {
      final probe = await ref.read(authRepositoryProvider).checkPhone(phonenumber);
      state = _with();
      return probe;
    } on ApiFailure catch (failure) {
      state = _with(failure: failure);
      return null;
    } on Object catch (error) {
      state = _with(failure: ApiFailure.fromUnexpected(error));
      return null;
    }
  }

  /// ارسال/ارسال‌دوبارهٔ کد. سقف سرور ۶ در ۳ دقیقه است؛ ۴۲۹ یعنی «خیلی زود».
  Future<bool> sendOtp(String phonenumber) async {
    state = _with(busy: true);
    try {
      await ref.read(authRepositoryProvider).sendOtp(phonenumber);
      state = _with();
      return true;
    } on ApiFailure catch (failure) {
      state = _with(failure: failure);
      return false;
    } on Object catch (error) {
      state = _with(failure: ApiFailure.fromUnexpected(error));
      return false;
    }
  }

  Future<bool> loginWithPassword(String phonenumber, String password) async {
    state = _with(busy: true);
    try {
      final user = await ref
          .read(authRepositoryProvider)
          .loginWithPassword(phonenumber, password);
      state = SessionState(status: SessionStatus.signedIn, user: user);
      return true;
    } on ApiFailure catch (failure) {
      state = _with(failure: failure);
      return false;
    } on Object catch (error) {
      state = _with(failure: ApiFailure.fromUnexpected(error));
      return false;
    }
  }

  Future<bool> loginWithOtp(String phonenumber, String code) async {
    state = _with(busy: true);
    try {
      final user = await ref
          .read(authRepositoryProvider)
          .loginWithOtp(phonenumber, code);
      state = SessionState(status: SessionStatus.signedIn, user: user);
      return true;
    } on ApiFailure catch (failure) {
      state = _with(failure: failure);
      return false;
    } on Object catch (error) {
      state = _with(failure: ApiFailure.fromUnexpected(error));
      return false;
    }
  }

  Future<void> logout() async {
    state = _with(busy: true);
    try {
      await ref.read(authRepositoryProvider).logout();
    } on Object {
      // خروج محلی مهم‌تر از موفقیت سمت سرور است؛ کوکی‌ها پاک می‌شوند.
    }
    state = const SessionState(status: SessionStatus.signedOut);
  }

  void clearFailure() {
    if (state.failure != null) {
      state = _with();
    }
  }

  void _onSessionExpired() {
    unawaited(ref.read(apiClientProvider).clearCookies());
    // ۴۰۱/۴۰۳ تکراری: نشست را قبلاً همین ۴۰۱ بسته؛ پیام اول را پاک نکن.
    if (state.status == SessionStatus.signedOut) {
      return;
    }
    // بوت اولیه (`unknown`) هنوز نشستی نداشته که «تمام» شود؛ بی‌صدا به
    // صفحهٔ ورود می‌رویم. فقط نشستِ برقرار پیام «دوباره وارد شوید» می‌گیرد.
    state = shouldAnnounceSessionExpiry(state.status)
        ? const SessionState(
            status: SessionStatus.signedOut,
            failure: ApiFailure(kind: FailureKind.unauthorized),
          )
        : const SessionState(status: SessionStatus.signedOut);
  }

  /// حفظ وضعیت فعلی و تغییر فقط بBusy/failure — برای تماس‌هایی که هنوز
  /// تعیین‌کنندهٔ مسیر نیستند.
  SessionState _with({bool busy = false, ApiFailure? failure}) => SessionState(
    status: state.status,
    user: state.user,
    busy: busy,
    failure: failure,
  );
}
