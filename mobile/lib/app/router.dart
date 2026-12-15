import 'package:avyd_mobile/app/app_shell.dart';
import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/features/assistant/assistant_screen.dart';
import 'package:avyd_mobile/features/auth/login_screen.dart';
import 'package:avyd_mobile/features/auth/splash_page.dart';
import 'package:avyd_mobile/features/debts/debt_detail_screen.dart';
import 'package:avyd_mobile/features/debts/debts_screen.dart';
import 'package:avyd_mobile/features/menu/menu_categories_screen.dart';
import 'package:avyd_mobile/features/menu/menu_create_item_screen.dart';
import 'package:avyd_mobile/features/menu/menu_detail_screen.dart';
import 'package:avyd_mobile/features/menu/menu_item_detail_screen.dart';
import 'package:avyd_mobile/features/menu/menu_item_edit_screen.dart';
import 'package:avyd_mobile/features/menu/menu_list_screen.dart';
import 'package:avyd_mobile/features/orders/manual_order_screen.dart';
import 'package:avyd_mobile/features/orders/order_detail_screen.dart';
import 'package:avyd_mobile/features/orders/orders_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

/// تنها جایی که مسیرها به صفحه‌ها وصل می‌شوند.
///
/// تصمیم مسیر در `navigation.dart` (تابع خالص و تست‌شده) است؛ این فایل فقط
/// آن را به `GoRouter` می‌دهد و با هر تغییر وضعیت نشست، دوباره ارزیابی‌اش
/// می‌کند. فاز ۱: چهار شاخهٔ `StatefulShellRoute` با نوار پایین — سفارش‌ها
/// خانه است و منو، بدهی‌ها و دستیار کنارش.
final routerProvider = Provider<GoRouter>((ref) {
  final router = GoRouter(
    initialLocation: AppRoutes.splash,
    redirect: (context, state) {
      final session = ref.read(sessionControllerProvider);
      final location = state.matchedLocation;

      // انقضا (یا ۴۰۱) وسط کار: مقصد فعلی را در نشانی ورود نگه دار.
      if (session.status == SessionStatus.signedOut &&
          isBusinessLocation(location)) {
        return loginLocationFor(location);
      }

      // بعد از ورود دوباره: یک‌بار به همان مقصد برگرد.
      if (session.status == SessionStatus.signedIn &&
          location == AppRoutes.login) {
        final target = returnAfterLogin(
          session,
          state.uri.queryParameters['from'],
        );
        if (target != null) {
          return target;
        }
      }

      return redirectFor(location, session);
    },
    routes: <RouteBase>[
      GoRoute(
        path: AppRoutes.splash,
        builder: (context, state) => const SplashPage(),
      ),
      GoRoute(
        path: AppRoutes.login,
        builder: (context, state) => const LoginScreen(),
      ),
      // سازگاری با لینک قدیمی فاز بیس.
      GoRoute(
        path: AppRoutes.shell,
        redirect: (context, state) => AppRoutes.orders,
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) =>
            AppShell(navigationShell: navigationShell),
        branches: <StatefulShellBranch>[
          StatefulShellBranch(
            routes: <RouteBase>[
              GoRoute(
                path: AppRoutes.orders,
                builder: (context, state) => const OrdersScreen(),
                routes: <RouteBase>[
                  // قبل از `:id` اعلان می‌شود؛ go_router به ترتیب تطبیق می‌دهد.
                  GoRoute(
                    path: 'new',
                    builder: (context, state) => const ManualOrderScreen(),
                  ),
                  GoRoute(
                    path: ':id',
                    builder: (context, state) => OrderDetailScreen(
                      orderId: state.pathParameters['id'] ?? '',
                    ),
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: <RouteBase>[
              GoRoute(
                path: AppRoutes.menu,
                builder: (context, state) => const MenuListScreen(),
                routes: <RouteBase>[
                  // `:id` بعد از هیچ قطعهٔ ثابتی نیست، ولی زیرمسیرهایش
                  // (`item/:itemId`) ثابت‌اند و به ترتیب تطبیق داده می‌شوند.
                  GoRoute(
                    path: ':id',
                    builder: (context, state) => MenuDetailScreen(
                      menuId: state.pathParameters['id'] ?? '',
                    ),
                    routes: <RouteBase>[
                      GoRoute(
                        path: 'categories',
                        builder: (context, state) => MenuCategoriesScreen(
                          menuId: state.pathParameters['id'] ?? '',
                        ),
                      ),
                      // `item/new` قبل از `item/:itemId` اعلان می‌شود؛
                      // go_router به ترتیب تطبیق می‌دهد و «new» شناسه نیست.
                      GoRoute(
                        path: 'item/new',
                        builder: (context, state) => MenuCreateItemScreen(
                          menuId: state.pathParameters['id'] ?? '',
                        ),
                      ),
                      GoRoute(
                        path: 'item/:itemId',
                        builder: (context, state) => MenuItemDetailScreen(
                          menuId: state.pathParameters['id'] ?? '',
                          itemId: state.pathParameters['itemId'] ?? '',
                        ),
                        routes: <RouteBase>[
                          GoRoute(
                            path: 'edit',
                            builder: (context, state) => MenuItemEditScreen(
                              menuId: state.pathParameters['id'] ?? '',
                              itemId: state.pathParameters['itemId'] ?? '',
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: <RouteBase>[
              GoRoute(
                path: AppRoutes.debts,
                builder: (context, state) => const DebtsScreen(),
                routes: <RouteBase>[
                  GoRoute(
                    path: ':orderId',
                    builder: (context, state) => DebtDetailScreen(
                      orderId: state.pathParameters['orderId'] ?? '',
                    ),
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: <RouteBase>[
              GoRoute(
                path: AppRoutes.assistant,
                builder: (context, state) => const AssistantScreen(),
              ),
            ],
          ),
        ],
      ),
    ],
  );

  // بدون این، کاربر بعد از ورود روی صفحهٔ ورود می‌ماند تا دستی برگردد.
  ref.listen<SessionState>(sessionControllerProvider, (previous, next) {
    router.refresh();
  });

  return router;
});
