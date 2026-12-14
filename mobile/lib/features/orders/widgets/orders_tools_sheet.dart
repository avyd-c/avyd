import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/app/theme_controller.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/orders/orders_controller.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

/// bottom-sheet ابزارهای تابلو — آینهٔ شیت ابزارهای دستیار وب.
///
/// سه ابزار واقعی (تازه‌کردن، رفتن به دستیار، تغییر تم) + پاک کردن فیلترها.
/// هیچ‌کدام state سرور را دست نمی‌زند؛ فقط همان کنترلر سفارش‌ها را صدا می‌زند.
class OrdersToolsSheet extends ConsumerWidget {
  const OrdersToolsSheet({super.key});

  static Future<void> show(BuildContext context) => showModalBottomSheet<void>(
    context: context,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(
        top: Radius.circular(AppRadius.lg),
      ),
    ),
    builder: (context) => const OrdersToolsSheet(),
  );

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final canAssist = canUseAssistant(ref.watch(sessionControllerProvider));
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(l10n.ordersTools, style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: AppSpacing.md),
            ListTile(
              leading: const Icon(Icons.add_circle_outline, size: 20),
              title: Text(l10n.manualOrderAction),
              onTap: () {
                Navigator.of(context).pop();
                context.push(AppRoutes.newOrder);
              },
            ),
            ListTile(
              leading: const Icon(Icons.refresh, size: 20),
              title: Text(l10n.actionRefresh),
              onTap: () {
                Navigator.of(context).pop();
                unawaited(ref.read(ordersControllerProvider.notifier).refresh());
              },
            ),
            if (canAssist)
              ListTile(
                leading: const Icon(Icons.auto_awesome_outlined, size: 20),
                title: Text(l10n.assistantTitle),
                onTap: () {
                  Navigator.of(context).pop();
                  context.go(AppRoutes.assistant);
                },
              ),
            ListTile(
              leading: Icon(
                ref.watch(themeModeProvider) == ThemeMode.dark
                    ? Icons.light_mode
                    : Icons.dark_mode,
                size: 20,
              ),
              title: Text(l10n.actionSwitchTheme),
              onTap: () {
                Navigator.of(context).pop();
                unawaited(ref.read(themeModeProvider.notifier).toggle());
              },
            ),
            ListTile(
              leading: const Icon(Icons.filter_alt_off_outlined, size: 20),
              title: Text(l10n.ordersAll),
              onTap: () {
                Navigator.of(context).pop();
                unawaited(
                  ref
                      .read(ordersControllerProvider.notifier)
                      .setFilters(status: '', type: '', search: ''),
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
