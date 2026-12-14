import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_key.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:flutter_test/flutter_test.dart';

const String _itemId = '11111111-1111-4111-8111-111111111111';

ManualOrderInput _input({
  String customerName = 'علی',
  String type = 'takeaway',
  int qty = 1,
  List<OrderLineSelection> selections = const <OrderLineSelection>[],
  String idempotencyKey = '',
}) => ManualOrderInput(
  items: <ManualOrderLineInput>[
    ManualOrderLineInput(menuItemId: _itemId, qty: qty, selections: selections),
  ],
  type: type,
  customerName: customerName,
  idempotencyKey: idempotencyKey,
);

ManualOrderBody _body({
  String customerName = 'علی',
  String type = 'takeaway',
  int qty = 1,
  List<OrderLineSelection> selections = const <OrderLineSelection>[],
  String idempotencyKey = '',
}) => buildManualOrderBody(
  _input(
    customerName: customerName,
    type: type,
    qty: qty,
    selections: selections,
    idempotencyKey: idempotencyKey,
  ),
).body!;

void main() {
  group('کلید تکرارپذیری', () {
    test('بدنهٔ یکسان از دو ساخت مستقل، همان کلید را می‌دهد', () {
      expect(
        manualOrderIdempotencyKey(_body()),
        manualOrderIdempotencyKey(_body()),
      );
    });

    test('هر تغییر واقعی در بدنه کلید را عوض می‌کند', () {
      final base = manualOrderIdempotencyKey(_body());

      expect(
        manualOrderIdempotencyKey(_body(customerName: 'سارا')),
        isNot(base),
      );
      expect(manualOrderIdempotencyKey(_body(qty: 2)), isNot(base));
      expect(manualOrderIdempotencyKey(_body(type: 'delivery')), isNot(base));
      expect(
        manualOrderIdempotencyKey(
          _body(
            selections: const <OrderLineSelection>[
              OrderLineSelection(groupName: 'اندازه', optionName: 'بزرگ'),
            ],
          ),
        ),
        isNot(base),
      );
    });

    test('scope دامنه است: همان بدنه با scope دیگر کلید دیگر می‌دهد', () {
      final body = _body();

      expect(
        manualOrderIdempotencyKey(body, scope: 'session-1'),
        manualOrderIdempotencyKey(body, scope: 'session-1'),
      );
      expect(
        manualOrderIdempotencyKey(body, scope: 'session-1'),
        isNot(manualOrderIdempotencyKey(body, scope: 'session-2')),
      );
      expect(
        manualOrderIdempotencyKey(body, scope: 'session-1'),
        isNot(manualOrderIdempotencyKey(body)),
      );
    });

    test('کلید کوتاه، امن و حداکثر ۱۰۰ کاراکتر است', () {
      final key = manualOrderIdempotencyKey(_body(), scope: 'x' * 200);

      expect(key, isNotEmpty);
      expect(
        key.length,
        lessThanOrEqualTo(ManualOrderRules.maxIdempotencyKeyLength),
      );
      expect(key, matches(RegExp(r'^[A-Za-z0-9-]+$')));
    });

    test('فیلد idempotencyKey خود بدنه در اثرانگشت حساب نمی‌شود', () {
      expect(
        manualOrderIdempotencyKey(_body(idempotencyKey: 'key-a')),
        manualOrderIdempotencyKey(_body(idempotencyKey: 'key-b')),
      );
    });
  });

  group('withDerivedIdempotencyKey', () {
    test('ورودی معتبر کلید مشتق از بدنهٔ نهایی می‌گیرد', () {
      final input = _input();

      final derived = withDerivedIdempotencyKey(input, scope: 's1');

      expect(derived.idempotencyKey, isNotEmpty);
      expect(
        derived.idempotencyKey,
        manualOrderIdempotencyKey(
          buildManualOrderBody(input).body!,
          scope: 's1',
        ),
      );
      // بقیهٔ فیلدها دست‌نخورده.
      expect(derived.customerName, input.customerName);
      expect(derived.items.single.qty, input.items.single.qty);
    });

    test('دو بار پشت سر هم همان کلید است (ویرایش بی‌اثر عوضش نمی‌کند)', () {
      final input = _input();

      expect(
        withDerivedIdempotencyKey(input).idempotencyKey,
        withDerivedIdempotencyKey(input).idempotencyKey,
      );
    });

    test('ورودی نامعتبر دست‌نخورده می‌ماند', () {
      final input = _input(customerName: '');

      final derived = withDerivedIdempotencyKey(input);

      expect(derived.idempotencyKey, '');
      expect(derived.customerName, '');
    });
  });
}
