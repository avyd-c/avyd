import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

/// پوستهٔ فاز ۱ — `NavigationBar` پایین با مقصدهای کسب‌وکار.
///
/// جایگزین `ShellPage` موقت (roadmap ۱.۶): سفارش‌ها خانهٔ مالک است، مرور منو
/// (#303)، دفتر بدهی (#226) و دستیار کنارش می‌نشینند. `FAB` و
/// `bottom-sheet` هر صفحه داخل خود صفحه‌اند، نه اینجا.
///
/// تب دستیار برای کارمند ساخته نمی‌شود: `canUseAssistant` همان قاعدهٔ ۴۰۳
/// بک‌اند است و مسیر امن‌تر این است که اصلاً مقصدی وجود نداشته باشد. ترتیب
/// مقصدها با شاخه‌های `StatefulShellRoute` یکی است ([AppShellBranch])، پس
/// ایندکس مقصد همان ایندکس شاخه است.
class AppShell extends ConsumerWidget {
  const AppShell({required this.navigationShell, super.key});

  final StatefulNavigationShell navigationShell;

  void _go(int branchIndex) {
    navigationShell.goBranch(
      branchIndex,
      initialLocation: branchIndex == navigationShell.currentIndex,
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final showAssistant = canUseAssistant(ref.watch(sessionControllerProvider));
    final selectedIndex = shellSelectedBranch(
      navigationShell.currentIndex,
      showAssistant: showAssistant,
    );

    return Scaffold(
      body: navigationShell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: selectedIndex,
        onDestinationSelected: _go,
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
        elevation: 3,
        destinations: <Widget>[
          NavigationDestination(
            icon: const Icon(Icons.receipt_long_outlined, size: 22),
            selectedIcon: const Icon(Icons.receipt_long, size: 22),
            label: l10n.navOrders,
          ),
          NavigationDestination(
            icon: const Icon(Icons.restaurant_menu_outlined, size: 22),
            selectedIcon: const Icon(Icons.restaurant_menu, size: 22),
            label: l10n.navMenu,
          ),
          NavigationDestination(
            icon: const Icon(Icons.account_balance_wallet_outlined, size: 22),
            selectedIcon: const Icon(Icons.account_balance_wallet, size: 22),
            label: l10n.navDebts,
          ),
          if (showAssistant)
            NavigationDestination(
              icon: const Icon(Icons.auto_awesome_outlined, size: 22),
              selectedIcon: const Icon(Icons.auto_awesome, size: 22),
              label: l10n.navAssistant,
            ),
        ],
      ),
    );
  }
}
