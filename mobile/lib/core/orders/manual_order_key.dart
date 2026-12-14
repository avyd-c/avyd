import 'dart:convert';

import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';

/// کلید تکرارپذیری درخواست ساخت سفارش (#290) از اثرانگشت بدنهٔ نهایی.
///
/// * بدنهٔ یکسان ⇒ کلید یکسان: تلاش دوباره بعد از شکست مبهم شبکه (پاسخ گم
///   شده ولی سفارش ساخته شده) همان سفارش را replay می‌کند، نه سفارش دوم.
///   به همین دلیل نباید با یک ویرایش بی‌اثر (لمس دوبارهٔ همان گزینه) عوض شود.
/// * هر تغییر واقعی در بدنه ⇒ کلید تازه: سرور همان کلید با بدنهٔ متفاوت را
///   ۴۰۹ می‌کند (`order.create_idempotency_conflict`)، پس کلید کهنه بماند
///   یعنی ویرایش بعد از شکست همیشه ۴۰۹.
/// * [scope] دامنهٔ فرم است (شناسهٔ یکتای هر ورود به صفحه): دو سفارش کاملاً
///   یکسان در دو نشست باید دو سفارش باشند، چون
///   `@@unique([userId, idempotencyKey])` بک‌اند کلید را برای همیشه نگه
///   می‌دارد و بدون scope سفارش دوم replay سفارش اول می‌شد.
/// * فیلد `idempotencyKey` خود بدنه در اثرانگشت حساب نمی‌شود؛ وگرنه چرخهٔ
///   کلید ← بدنه ← کلید بود.
String manualOrderIdempotencyKey(ManualOrderBody body, {String scope = ''}) {
  final canonical = jsonEncode(
    Map<String, dynamic>.of(body.toJson())..remove('idempotencyKey'),
  );
  // دو دور FNV-1a با دانهٔ متفاوت = ۶۴ بیت اثرانگشت، قطعی و بدون بستهٔ اضافه.
  final digest =
      '${_fnv1a32(canonical, 0x811c9dc5).toRadixString(16).padLeft(8, '0')}'
      '${_fnv1a32(canonical, 0x01000193).toRadixString(16).padLeft(8, '0')}';
  final trimmedScope = scope.trim();
  final scopePart = trimmedScope.isEmpty
      ? ''
      : '-${trimmedScope.length > 24 ? trimmedScope.substring(0, 24) : trimmedScope}';
  final key = 'mobile$scopePart-${canonical.length}-$digest';
  return key.length <= ManualOrderRules.maxIdempotencyKeyLength
      ? key
      : key.substring(0, ManualOrderRules.maxIdempotencyKeyLength);
}

/// همان ورودی با کلید مشتق از بدنهٔ نهایی.
///
/// ورودی نامعتبر دست‌نخورده برمی‌گردد: خطاهای اعتبارسنجی مسیر عادی خودشان
/// را می‌روند و کلیدی روی درخواستی که فرستاده نمی‌شود معنا ندارد.
ManualOrderInput withDerivedIdempotencyKey(
  ManualOrderInput input, {
  String scope = '',
}) {
  final built = buildManualOrderBody(input);
  final body = built.body;
  if (body == null) {
    return input;
  }
  return input.withIdempotencyKey(
    manualOrderIdempotencyKey(body, scope: scope),
  );
}

/// FNV-1a ۳۲ بیتی؛ `& 0xffffffff` چون Dart VM عدد صحیح ۶۴ بیتی است.
int _fnv1a32(String input, int seed) {
  var hash = seed;
  for (final unit in utf8.encode(input)) {
    hash = ((hash ^ unit) * 0x01000193) & 0xffffffff;
  }
  return hash;
}
