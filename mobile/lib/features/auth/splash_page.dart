import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

/// صفحهٔ انتظار — تا وقتی `GET /user/me` جواب نداده.
///
/// سه حالت دارد و هر سه لازم‌اند:
///
/// | وضعیت | آنچه می‌بینیم |
/// | --- | --- |
/// | در حال بررسی | لوگو + اسپینر |
/// | نشست نامعلوم به‌خاطر خطای شبکه | پیام خطا + «تلاش دوباره» |
/// | بازهٔ کوتاه بین دو حالت | فقط اسپینر |
///
/// حالت دوم دلیلِ نگه‌داشتن `SessionStatus.unknown` است: بدون آن، قطع اینترنت
/// کاربر را بی‌دلیل به صفحهٔ ورود می‌انداخت.
class SplashPage extends ConsumerWidget {
  const SplashPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final session = ref.watch(sessionControllerProvider);

    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              const _Logo(),
              const SizedBox(height: AppSpacing.md),
              Text(
                l10n.appTitle,
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                l10n.splashTagline,
                style: Theme.of(context).textTheme.bodyMedium,
              ),
              const SizedBox(height: AppSpacing.xl),
              if (session.failure != null)
                _FailureNotice(
                  message: localizeFailure(l10n, session.failure!),
                  actionLabel: l10n.actionRetry,
                  onAction: () => ref
                      .read(sessionControllerProvider.notifier)
                      .bootstrap(),
                )
              else
                const CircularProgressIndicator(),
            ],
          ),
        ),
      ),
    );
  }
}

class _Logo extends StatelessWidget {
  const _Logo();

  @override
  Widget build(BuildContext context) => Container(
    width: 72,
    height: 72,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: AppColors.brand,
      borderRadius: BorderRadius.circular(AppRadius.lg),
    ),
    child: ClipRRect(
      borderRadius: BorderRadius.circular(AppRadius.md),
      child: Image.asset(
        'assets/logo.png',
        width: 56,
        fit: BoxFit.contain,
        semanticLabel: AppLocalizations.of(context).appTitle,
      ),
    ),
  );
}

class _FailureNotice extends StatelessWidget {
  const _FailureNotice({
    required this.message,
    required this.actionLabel,
    required this.onAction,
  });

  final String message;
  final String actionLabel;
  final VoidCallback onAction;

  @override
  Widget build(BuildContext context) => Column(
    children: <Widget>[
      Text(message, textAlign: TextAlign.center),
      const SizedBox(height: AppSpacing.md),
      OutlinedButton(onPressed: onAction, child: Text(actionLabel)),
    ],
  );
}
