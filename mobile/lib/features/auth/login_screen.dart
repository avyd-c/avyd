import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/core/validation/validators.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

/// قدم‌های ورود.
///
/// **تصمیم قدم بعدی را سرور می‌دهد، نه این صفحه.** الگو کپیِ عیناً
/// `frontend/src/app/login/page.tsx` است: اول `POST /user/check-phone`، و اگر
/// کاربر نبود یا رمز نداشت، مسیر OTP، وگرنه مسیر رمز.
enum LoginStep { phone, password, otp }

/// پیکربندی دسترس‌پذیری تنها فیلد هر قدم.
///
/// `autofillHints` به مدیر رمز می‌گوید چه چیزی را پر کند و
/// `textInputAction` می‌گوید کلید کیبورد «بعدی» است (ادامهٔ ورود) یا
/// «تمام» (ارسال همان قدم). تابع خالص است تا بدون ویجت تست شود.
({List<String> autofillHints, TextInputAction textInputAction})
loginFieldInput(LoginStep step) => switch (step) {
  LoginStep.phone => (
    autofillHints: const <String>[AutofillHints.telephoneNumber],
    textInputAction: TextInputAction.next,
  ),
  LoginStep.password => (
    autofillHints: const <String>[AutofillHints.password],
    textInputAction: TextInputAction.done,
  ),
  LoginStep.otp => (
    autofillHints: const <String>[AutofillHints.oneTimeCode],
    textInputAction: TextInputAction.done,
  ),
};

/// فاصلهٔ ارسال دوبارهٔ کد — هم‌ریتم با شمارش معکوس وب (۱۸۰ ثانیه).
const int _resendCooldownSeconds = 180;

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final TextEditingController _phone = TextEditingController();
  final TextEditingController _password = TextEditingController();
  final TextEditingController _code = TextEditingController();

  LoginStep _step = LoginStep.phone;
  String? _phoneToken;
  String? _passwordToken;
  String? _codeToken;
  int _resendIn = 0;
  Timer? _resendTimer;

  @override
  void dispose() {
    _resendTimer?.cancel();
    _phone.dispose();
    _password.dispose();
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final session = ref.watch(sessionControllerProvider);
    final theme = Theme.of(context);

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.lg,
              vertical: AppSpacing.xl,
            ),
            child: ConstrainedBox(
              // برابر `max-w-md` فرم ورود وب (۴۴۸ پیکسل).
              constraints: const BoxConstraints(maxWidth: 448),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Container(
                    padding: const EdgeInsets.all(AppSpacing.lg),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        begin: Alignment.topRight,
                        end: Alignment.bottomLeft,
                        colors: <Color>[
                          AppColors.dashboardStrong,
                          AppColors.dashboard,
                        ],
                      ),
                      borderRadius: BorderRadius.circular(AppRadius.lg),
                    ),
                    child: Row(
                      children: <Widget>[
                        Container(
                          width: 48,
                          height: 48,
                          decoration: BoxDecoration(
                            gradient: const LinearGradient(
                              begin: Alignment.topCenter,
                              end: Alignment.bottomCenter,
                              colors: <Color>[
                                AppColors.brand,
                                AppColors.brandStrong,
                              ],
                            ),
                            borderRadius: BorderRadius.circular(
                              AppRadius.md,
                            ),
                          ),
                          alignment: Alignment.center,
                          child: const Icon(
                            Icons.storefront,
                            color: AppColors.onBrand,
                            size: 26,
                          ),
                        ),
                        const SizedBox(width: AppSpacing.md),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                l10n.loginHeading,
                                style: theme.textTheme.headlineSmall?.copyWith(
                                  color: AppColors.cream,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: AppSpacing.xs),
                              Text(
                                l10n.loginSubtitle,
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  color: AppColors.brandSoft.withValues(
                                    alpha: 0.9,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  if (session.failure != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: AppSpacing.lg),
                      child: _ErrorBanner(
                        message: localizeFailure(l10n, session.failure!),
                      ),
                    ),
                  AutofillGroup(
                    child: switch (_step) {
                      LoginStep.phone => _buildPhoneStep(l10n, session.busy),
                      LoginStep.password => _buildPasswordStep(
                        l10n,
                        session.busy,
                      ),
                      LoginStep.otp => _buildOtpStep(l10n, session.busy),
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  // ── قدم ۱: شماره ────────────────────────────────────────────────────────────

  Widget _buildPhoneStep(AppLocalizations l10n, bool busy) {
    final input = loginFieldInput(LoginStep.phone);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        TextField(
          controller: _phone,
          keyboardType: TextInputType.phone,
          textInputAction: input.textInputAction,
          autofillHints: input.autofillHints,
          textDirection: TextDirection.ltr, // شماره همیشه لاتین خوانده می‌شود
          textAlign: TextAlign.left,
          inputFormatters: <TextInputFormatter>[
            NormalizingDigitFormatter(
              maxLength: 11,
              normalize: Validators.normalizePhone,
            ),
          ],
          decoration: InputDecoration(
            labelText: l10n.phoneLabel,
            hintText: l10n.phoneHint,
            errorText: _phoneToken == null
                ? null
                : localizeValidationToken(l10n, _phoneToken!, field: 'phone'),
          ),
          onSubmitted: busy ? null : (_) => _submitPhone(),
        ),
        const SizedBox(height: AppSpacing.lg),
        FilledButton(
          onPressed: busy ? null : _submitPhone,
          child: Text(busy ? l10n.busy : l10n.actionContinue),
        ),
      ],
    );
  }

  // ── قدم ۲: رمز ────────────────────────────────────────────────────────────

  Widget _buildPasswordStep(AppLocalizations l10n, bool busy) {
    final input = loginFieldInput(LoginStep.password);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        TextField(
          controller: _password,
          obscureText: true,
          autofocus: true,
          autofillHints: input.autofillHints,
          textInputAction: input.textInputAction,
          textDirection: TextDirection.ltr,
          decoration: InputDecoration(
            labelText: l10n.passwordLabel,
            errorText: _passwordToken == null
                ? null
                : localizeValidationToken(l10n, _passwordToken!),
          ),
          onSubmitted: busy ? null : (_) => _submitPassword(),
        ),
        const SizedBox(height: AppSpacing.lg),
        FilledButton(
          onPressed: busy ? null : _submitPassword,
          child: Text(busy ? l10n.busy : l10n.actionLogin),
        ),
        const SizedBox(height: AppSpacing.sm),
        _buildChangeNumber(l10n, busy),
      ],
    );
  }

  // ── قدم ۳: کد تأیید ───────────────────────────────────────────────────────

  Widget _buildOtpStep(AppLocalizations l10n, bool busy) {
    final input = loginFieldInput(LoginStep.otp);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        TextField(
          controller: _code,
          keyboardType: TextInputType.number,
          autofocus: true,
          autofillHints: input.autofillHints,
          textInputAction: input.textInputAction,
          textDirection: TextDirection.ltr,
          textAlign: TextAlign.center,
          maxLength: 6,
          inputFormatters: <TextInputFormatter>[
            NormalizingDigitFormatter(
              maxLength: 6,
              normalize: Validators.normalizeOtp,
            ),
          ],
          decoration: InputDecoration(
            labelText: l10n.codeLabel,
            counterText: '',
            errorText: _codeToken == null
                ? null
                : localizeValidationToken(l10n, _codeToken!, field: 'otp'),
          ),
          onSubmitted: busy ? null : (_) => _submitOtp(),
        ),
        const SizedBox(height: AppSpacing.sm),
        Text(
          _resendIn > 0 ? l10n.resendIn(_resendIn) : l10n.actionResendCode,
          style: Theme.of(context).textTheme.bodySmall,
        ),
        const SizedBox(height: AppSpacing.lg),
        FilledButton(
          onPressed: busy || _resendIn > 0 ? null : _resend,
          child: Text(l10n.actionSendCode),
        ),
        const SizedBox(height: AppSpacing.sm),
        FilledButton(
          onPressed: busy ? null : _submitOtp,
          child: Text(busy ? l10n.busy : l10n.actionLogin),
        ),
        const SizedBox(height: AppSpacing.sm),
        _buildChangeNumber(l10n, busy),
      ],
    );
  }

  // ── منطق ───────────────────────────────────────────────────────────────────

  /// دکمهٔ مشترک بازگشت به قدم شماره از قدم رمز یا کد تأیید.
  Widget _buildChangeNumber(AppLocalizations l10n, bool busy) => TextButton(
    onPressed: busy ? null : _backToPhone,
    child: Text(l10n.actionChangeNumber),
  );

  /// بازگشت به قدم شماره.
  ///
  /// رمز، کد و خطاهایشان پاک می‌شوند و شمارش معکوس ارسال دوباره متوقف
  /// می‌شود: کد به شمارهٔ قبلی فرستاده شده و رمز هم مال همان شماره است؛
  /// نگه‌داشتن‌شان بعد از تغییر شماره گمراه‌کننده است.
  void _backToPhone() {
    ref.read(sessionControllerProvider.notifier).clearFailure();
    _resendTimer?.cancel();
    _password.clear();
    _code.clear();
    setState(() {
      _step = LoginStep.phone;
      _resendIn = 0;
      _passwordToken = null;
      _codeToken = null;
    });
  }

  Future<void> _submitPhone() async {
    final token = Validators.phoneError(_phone.text);
    final phone = Validators.normalizePhone(_phone.text);
    setState(() => _phoneToken = token);
    if (token != null) {
      return;
    }

    final probe = await ref
        .read(sessionControllerProvider.notifier)
        .probePhone(phone);
    if (!mounted) {
      return;
    }
    if (probe == null) {
      return; // پیام خطا از state می‌آید و banner بالا نشانش می‌دهد
    }

    if (!probe.needsOtp) {
      setState(() => _step = LoginStep.password);
      return;
    }

    final sent = await ref
        .read(sessionControllerProvider.notifier)
        .sendOtp(phone);
    if (!mounted) {
      return;
    }
    if (sent) {
      _startResendCountdown();
      setState(() => _step = LoginStep.otp);
    }
  }

  Future<void> _submitPassword() async {
    final token = Validators.passwordError(_password.text);
    setState(() => _passwordToken = token);
    if (token != null) {
      return;
    }
    final ok = await ref
        .read(sessionControllerProvider.notifier)
        .loginWithPassword(Validators.normalizePhone(_phone.text), _password.text);
    if (!mounted || !ok) {
      return;
    }
    // ناوبری را `redirect` در router.dart انجام می‌دهد.
  }

  Future<void> _submitOtp() async {
    final token = Validators.otpError(_code.text);
    setState(() => _codeToken = token);
    if (token != null) {
      return;
    }
    await ref
        .read(sessionControllerProvider.notifier)
        .loginWithOtp(
          Validators.normalizePhone(_phone.text),
          Validators.normalizeOtp(_code.text),
        );
  }

  Future<void> _resend() async {
    final sent = await ref
        .read(sessionControllerProvider.notifier)
        .sendOtp(Validators.normalizePhone(_phone.text));
    if (!mounted) {
      return;
    }
    if (sent) {
      _startResendCountdown();
    }
  }

  void _startResendCountdown() {
    _resendTimer?.cancel();
    setState(() => _resendIn = _resendCooldownSeconds);
    _resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_resendIn <= 1) {
        timer.cancel();
        setState(() => _resendIn = 0);
        return;
      }
      setState(() => _resendIn -= 1);
    });
  }
}

/// فرمت‌کنندهٔ ورودی عددی: ارقام فارسی/عربی را به لاتین نگاشت می‌کند
/// (با `normalize`) و فقط `maxLength` رقم نگه می‌دارد؛ بقیه حذف می‌شوند.
class NormalizingDigitFormatter extends TextInputFormatter {
  const NormalizingDigitFormatter({
    required this.maxLength,
    required this.normalize,
  });

  final int maxLength;
  final String Function(String) normalize;

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final normalized = normalize(newValue.text);
    final truncated = normalized.length > maxLength
        ? normalized.substring(0, maxLength)
        : normalized;
    return TextEditingValue(
      text: truncated,
      selection: TextSelection.collapsed(offset: truncated.length),
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  const _ErrorBanner({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(AppSpacing.md),
    decoration: BoxDecoration(
      color: AppColors.danger.withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(AppRadius.sm),
      border: Border.all(color: AppColors.danger.withValues(alpha: 0.4)),
    ),
    child: Row(
      children: <Widget>[
        const Icon(Icons.error_outline, color: AppColors.danger, size: 18),
        const SizedBox(width: AppSpacing.sm),
        Expanded(child: Text(message)),
      ],
    ),
  );
}
