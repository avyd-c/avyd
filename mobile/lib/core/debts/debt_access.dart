import 'package:avyd_mobile/core/network/api_failure.dart';

/// دستهٔ خطای دفتر بدهی برای UI.
///
/// بک‌اند «اجازه ندارید» و «وجود ندارد» را عمداً نزدیک هم نگه می‌دارد:
/// کارمند بدون قابلیت `debts:read` از گارد قابلیت **۴۰۳** می‌گیرد و بدهی
/// کس دیگر (یا سفارش خارج از رجیسترهایش) **۴۰۴** است، هرگز ۴۰۳
/// (`backend/src/order/services/order.service.ts`). UI برای هر دو یک حالت
/// روشن فارسی نشان می‌دهد، نه خطای عمومی.
enum DebtFailureKind {
  /// ۴۰۳ — قابلیت یا پلن.
  forbidden,

  /// ۴۰۴ — ردیف نیست یا برای این حساب دیده نمی‌شود.
  notFound,

  /// هر چیز دیگر (شبکه، ۵۰۰، ۴۲۹، …).
  other,
}

/// نگاشت خالص کد وضعیت؛ بدون ویجت و بدون متن.
DebtFailureKind debtFailureKindOf(ApiFailure? failure) =>
    switch (failure?.statusCode) {
      403 => DebtFailureKind.forbidden,
      404 => DebtFailureKind.notFound,
      _ => DebtFailureKind.other,
    };
