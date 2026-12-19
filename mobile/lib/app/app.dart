import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/app/router.dart';
import 'package:avyd_mobile/app/session_scope.dart';
import 'package:avyd_mobile/app/theme_controller.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

/// ریشهٔ ویجت‌ها.
///
/// دو کار در `initState` انجام می‌شود که هیچ‌کدام نباید داخل `build` باشند:
/// بررسی نشست (یک درخواست شبکه) و خواندن تم ذخیره‌شده.
class avydApp extends ConsumerStatefulWidget {
  const avydApp({super.key});

  @override
  ConsumerState<avydApp> createState() => _avydAppState();
}

class _avydAppState extends ConsumerState<avydApp> {
  @override
  void initState() {
    super.initState();
    unawaited(ref.read(themeModeProvider.notifier).load());
    unawaited(ref.read(sessionControllerProvider.notifier).bootstrap());
  }

  @override
  Widget build(BuildContext context) {
    ref.watch(sessionScopeProvider);
    final router = ref.watch(routerProvider);
    final themeMode = ref.watch(themeModeProvider);

    return MaterialApp.router(
      onGenerateTitle: (context) => AppLocalizations.of(context).appTitle,
      debugShowCheckedModeBanner: false,
      theme: buildLightTheme(),
      darkTheme: buildDarkTheme(),
      themeMode: themeMode,
      routerConfig: router,
      // فارسی زبان اصلی و قالب فایل ترجمه است (`l10n.yaml`). `en` هم آمادهٔ
      // کار است ولی بک‌اند هم پیام‌ها را ترجمه می‌کند؛ انتخاب زبان در فاز
      // بعدی (تنظیمات) اضافه می‌شود.
      locale: const Locale('fa'),
      localizationsDelegates: const <LocalizationsDelegate<Object>>[
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      supportedLocales: AppLocalizations.supportedLocales,
    );
  }
}
