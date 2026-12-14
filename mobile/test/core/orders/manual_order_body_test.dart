import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:flutter_test/flutter_test.dart';

const String _itemId = '11111111-1111-4111-8111-111111111111';
const String _menuId = '22222222-2222-4222-8222-222222222222';
const String _registerId = '33333333-3333-4333-8333-333333333333';
const String _customerId = '44444444-4444-4444-8444-444444444444';

/// UUID یکتا برای فهرست‌های بلند؛ همان قالب ۸-۴-۴-۴-۱۲.
String _uuidFor(int index) =>
    '00000000-0000-4000-8000-${index.toString().padLeft(12, '0')}';

MenuOptionGroup _group(
  String name, {
  bool required = false,
  List<MenuOption> options = const <MenuOption>[],
}) => MenuOptionGroup(name: name, required: required, options: options);

MenuOption _option(String name, int priceDelta) =>
    MenuOption(name: name, priceDelta: priceDelta);

ManualOrderBuildResult _build({
  String customerName = 'علی',
  String type = 'takeaway',
  String table = '',
  String notes = '',
  String discountCode = '',
  String idempotencyKey = '',
  List<ManualOrderLineInput>? items,
}) => buildManualOrderBody(
  ManualOrderInput(
    items:
        items ??
        const <ManualOrderLineInput>[
          ManualOrderLineInput(menuItemId: _itemId, qty: 1),
        ],
    type: type,
    customerName: customerName,
    table: table,
    notes: notes,
    discountCode: discountCode,
    idempotencyKey: idempotencyKey,
  ),
);

List<Map<String, dynamic>> _lines(ManualOrderBody body) =>
    (body.toJson()['items'] as List).cast<Map<String, dynamic>>();

void main() {
  group('بدنهٔ ارسال', () {
    test('کمترین بدنه فقط کلیدهای اجباری را دارد', () {
      final result = _build();

      expect(result.isValid, isTrue);
      final body = result.body!.toJson();
      expect(
        body.keys,
        unorderedEquals(<String>['items', 'type', 'customerName']),
      );
      expect(body['type'], 'takeaway');
      expect(body['customerName'], 'علی');
      expect(_lines(result.body!).single, <String, dynamic>{
        'menuItemId': _itemId,
        'qty': 1,
      });
    });

    test('فیلدهای اختیاری خالی یا فقط فاصله حذف می‌شوند', () {
      final result = buildManualOrderBody(
        const ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: _itemId, qty: 1),
          ],
          type: 'takeaway',
          customerName: ' علی ',
          table: '   ',
          customerPhone: '',
          notes: ' ',
          discountCode: '',
          lang: ' ',
          source: '',
          menuId: '',
          slug: '',
          cashRegisterId: '',
          paymentMethod: '',
          customerId: '',
          idempotencyKey: ' ',
        ),
      );

      expect(result.isValid, isTrue);
      expect(
        result.body!.toJson().keys,
        unorderedEquals(<String>['items', 'type', 'customerName']),
      );
    });

    test('همهٔ فیلدهای مستند trimشده و با همان نام می‌آیند', () {
      final result = buildManualOrderBody(
        const ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: ' $_itemId ', qty: 2),
          ],
          type: ' takeaway ',
          customerName: ' علی ',
          table: ' 5 ',
          customerPhone: '09123456789',
          notes: ' یادداشت ',
          discountCode: ' off10 ',
          lang: 'fa',
          source: 'owner',
          menuId: ' $_menuId ',
          slug: ' avyd ',
          cashRegisterId: ' $_registerId ',
          paymentMethod: 'cash',
          customerId: ' $_customerId ',
          idempotencyKey: ' key-1 ',
        ),
      );

      expect(result.isValid, isTrue);
      final body = result.body!.toJson();
      expect(body, <String, dynamic>{
        'items': <Object?>[
          <String, dynamic>{'menuItemId': _itemId, 'qty': 2},
        ],
        'type': 'takeaway',
        'table': '5',
        'customerName': 'علی',
        'customerPhone': '09123456789',
        'notes': 'یادداشت',
        'discountCode': 'off10',
        'lang': 'fa',
        'source': 'owner',
        'menuId': _menuId,
        'slug': 'avyd',
        'cashRegisterId': _registerId,
        'paymentMethod': 'cash',
        'customerId': _customerId,
        'idempotencyKey': 'key-1',
      });
    });

    test('selections خالی حذف می‌شود و انتخاب‌ها canonical می‌شوند', () {
      final result = buildManualOrderBody(
        const ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: _itemId, qty: 1),
            ManualOrderLineInput(
              menuItemId: _itemId,
              qty: 1,
              selections: <OrderLineSelection>[
                OrderLineSelection(groupName: 'نوشیدنی', optionName: 'چای'),
                OrderLineSelection(groupName: ' اندازه ', optionName: ' بزرگ '),
              ],
            ),
          ],
          type: 'takeaway',
          customerName: 'علی',
        ),
      );

      final lines = _lines(result.body!);
      expect(lines[0].containsKey('selections'), isFalse);
      // trim و ترتیب گروه/گزینه الفبایی است.
      expect(lines[1]['selections'], <Object?>[
        <String, dynamic>{'groupName': 'اندازه', 'optionName': 'بزرگ'},
        <String, dynamic>{'groupName': 'نوشیدنی', 'optionName': 'چای'},
      ]);
    });

    test('کارمند paymentMethod اجباری دارد و cashRegisterId نمی‌فرستد', () {
      final missing = buildManualOrderBody(
        const ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: _itemId, qty: 1),
          ],
          type: 'takeaway',
          customerName: 'علی',
          isEmployee: true,
        ),
      );
      expect(missing.isValid, isFalse);
      expect(
        missing.errors,
        contains(
          const ManualOrderValidationError(
            field: 'paymentMethod',
            code: ManualOrderErrorCode.required,
          ),
        ),
      );

      final paid = buildManualOrderBody(
        const ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: _itemId, qty: 1),
          ],
          type: 'takeaway',
          customerName: 'علی',
          isEmployee: true,
          paymentMethod: 'cash',
          cashRegisterId: _registerId,
        ),
      );
      expect(paid.isValid, isTrue);
      expect(paid.body!.toJson().containsKey('cashRegisterId'), isFalse);
      expect(paid.body!.toJson()['paymentMethod'], 'cash');
    });

    test('فروش اعتباری بدون شمارهٔ تلفن رد می‌شود', () {
      final result = buildManualOrderBody(
        const ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: _itemId, qty: 1),
          ],
          type: 'takeaway',
          customerName: 'علی',
          paymentMethod: 'credit',
        ),
      );

      expect(result.isValid, isFalse);
      expect(
        result.errors,
        contains(
          const ManualOrderValidationError(
            field: 'customerPhone',
            code: ManualOrderErrorCode.required,
          ),
        ),
      );
    });

    test('روش پرداخت نامعتبر رد می‌شود', () {
      final result = buildManualOrderBody(
        const ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: _itemId, qty: 1),
          ],
          type: 'takeaway',
          customerName: 'علی',
          paymentMethod: 'bitcoin',
        ),
      );

      expect(result.isValid, isFalse);
      expect(
        result.errors,
        contains(
          const ManualOrderValidationError(
            field: 'paymentMethod',
            code: ManualOrderErrorCode.invalid,
          ),
        ),
      );
    });

    test('نوع سفارش نامعتبر یا خالی رد می‌شود', () {
      for (final type in <String>['', 'unknown']) {
        final result = _build(type: type);
        expect(result.isValid, isFalse);
        expect(result.errors.map((error) => error.field), contains('type'));
      }
    });

    test('سبد خالی رد می‌شود', () {
      final result = _build(items: const <ManualOrderLineInput>[]);

      expect(result.isValid, isFalse);
      expect(
        result.errors,
        contains(
          const ManualOrderValidationError(
            field: 'items',
            code: ManualOrderErrorCode.required,
          ),
        ),
      );
    });

    test('بیش از ۱۰۰ خط رد می‌شود', () {
      final items = List<ManualOrderLineInput>.generate(
        101,
        (index) => ManualOrderLineInput(menuItemId: _uuidFor(index), qty: 1),
      );
      final result = _build(items: items);

      expect(result.isValid, isFalse);
      expect(
        result.errors,
        contains(
          const ManualOrderValidationError(
            field: 'items',
            code: ManualOrderErrorCode.max,
          ),
        ),
      );
    });

    test('qty زیر ۱ و بالای ۱۰۰۰ رد می‌شود و مرزها می‌مانند', () {
      for (final qty in <int>[0, -1, 1001]) {
        final result = _build(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: _itemId, qty: qty),
          ],
        );
        expect(result.isValid, isFalse, reason: 'qty=$qty');
        expect(result.errors.single.field, 'items.0.qty', reason: 'qty=$qty');
      }
      for (final qty in <int>[1, 1000]) {
        expect(
          _build(
            items: <ManualOrderLineInput>[
              ManualOrderLineInput(menuItemId: _itemId, qty: qty),
            ],
          ).isValid,
          isTrue,
          reason: 'qty=$qty',
        );
      }
    });

    test('شمارهٔ تلفن نامعتبر رد می‌شود', () {
      for (final phone in <String>['0912345678', '08123456789', '9123456789']) {
        final result = buildManualOrderBody(
          ManualOrderInput(
            items: const <ManualOrderLineInput>[
              ManualOrderLineInput(menuItemId: _itemId, qty: 1),
            ],
            type: 'takeaway',
            customerName: 'علی',
            customerPhone: phone,
          ),
        );
        expect(result.isValid, isFalse, reason: phone);
        expect(
          result.errors,
          contains(
            const ManualOrderValidationError(
              field: 'customerPhone',
              code: ManualOrderErrorCode.invalid,
            ),
          ),
          reason: phone,
        );
      }
    });

    test('source خارج از qr/owner رد می‌شود', () {
      final result = buildManualOrderBody(
        const ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(menuItemId: _itemId, qty: 1),
          ],
          type: 'takeaway',
          customerName: 'علی',
          source: 'pos',
        ),
      );

      expect(result.isValid, isFalse);
      expect(
        result.errors,
        contains(
          const ManualOrderValidationError(
            field: 'source',
            code: ManualOrderErrorCode.invalid,
          ),
        ),
      );
    });

    test('menuItemId خالی رد می‌شود', () {
      final result = _build(
        items: const <ManualOrderLineInput>[
          ManualOrderLineInput(menuItemId: '  ', qty: 1),
        ],
      );

      expect(result.isValid, isFalse);
      expect(
        result.errors,
        contains(
          const ManualOrderValidationError(
            field: 'items.0.menuItemId',
            code: ManualOrderErrorCode.required,
          ),
        ),
      );
    });

    test('menuItemId غیر UUID رد می‌شود', () {
      final result = _build(
        items: const <ManualOrderLineInput>[
          ManualOrderLineInput(menuItemId: 'item-1', qty: 1),
        ],
      );

      expect(result.isValid, isFalse);
      expect(
        result.errors,
        contains(
          const ManualOrderValidationError(
            field: 'items.0.menuItemId',
            code: ManualOrderErrorCode.invalid,
          ),
        ),
      );
    });

    test('menuId/cashRegisterId/customerId غیر UUID رد می‌شوند', () {
      final cases = <(String, ManualOrderInput)>[
        (
          'menuId',
          const ManualOrderInput(
            items: <ManualOrderLineInput>[
              ManualOrderLineInput(menuItemId: _itemId, qty: 1),
            ],
            type: 'takeaway',
            customerName: 'علی',
            menuId: 'menu-1',
          ),
        ),
        (
          'cashRegisterId',
          const ManualOrderInput(
            items: <ManualOrderLineInput>[
              ManualOrderLineInput(menuItemId: _itemId, qty: 1),
            ],
            type: 'takeaway',
            customerName: 'علی',
            cashRegisterId: 'reg-1',
          ),
        ),
        (
          'customerId',
          const ManualOrderInput(
            items: <ManualOrderLineInput>[
              ManualOrderLineInput(menuItemId: _itemId, qty: 1),
            ],
            type: 'takeaway',
            customerName: 'علی',
            customerId: 'customer-1',
          ),
        ),
      ];

      for (final (field, input) in cases) {
        final result = buildManualOrderBody(input);
        expect(result.isValid, isFalse, reason: field);
        expect(
          result.errors,
          contains(
            ManualOrderValidationError(
              field: field,
              code: ManualOrderErrorCode.invalid,
            ),
          ),
          reason: field,
        );
      }
    });

    test('سفارش حضوری بدون میز رد می‌شود و با میز می‌گذرد', () {
      final missing = _build(type: 'dine_in');
      expect(missing.isValid, isFalse);
      expect(
        missing.errors,
        contains(
          const ManualOrderValidationError(
            field: 'table',
            code: ManualOrderErrorCode.required,
          ),
        ),
      );

      final withTable = _build(type: 'dine_in', table: ' 5 ');
      expect(withTable.isValid, isTrue);
      expect(withTable.body!.toJson()['table'], '5');
    });
  });

  group('طول‌های مرزی DTO', () {
    test('نام مشتری ۸۰ می‌پذیرد و ۸۱ رد می‌شود', () {
      expect(_build(customerName: 'a' * 80).isValid, isTrue);
      final over = _build(customerName: 'a' * 81);
      expect(over.isValid, isFalse);
      expect(
        over.errors,
        contains(
          const ManualOrderValidationError(
            field: 'customerName',
            code: ManualOrderErrorCode.maxLength,
          ),
        ),
      );
    });

    test('میز ۴۰ می‌پذیرد و ۴۱ رد می‌شود', () {
      expect(_build(table: 'a' * 40).isValid, isTrue);
      expect(
        _build(table: 'a' * 41).errors,
        contains(
          const ManualOrderValidationError(
            field: 'table',
            code: ManualOrderErrorCode.maxLength,
          ),
        ),
      );
    });

    test('یادداشت ۵۰۰ می‌پذیرد و ۵۰۱ رد می‌شود', () {
      expect(_build(notes: 'a' * 500).isValid, isTrue);
      expect(
        _build(notes: 'a' * 501).errors,
        contains(
          const ManualOrderValidationError(
            field: 'notes',
            code: ManualOrderErrorCode.maxLength,
          ),
        ),
      );
    });

    test('کد تخفیف ۴۰ می‌پذیرد و ۴۱ رد می‌شود', () {
      expect(_build(discountCode: 'a' * 40).isValid, isTrue);
      expect(
        _build(discountCode: 'a' * 41).errors,
        contains(
          const ManualOrderValidationError(
            field: 'discountCode',
            code: ManualOrderErrorCode.maxLength,
          ),
        ),
      );
    });

    test('idempotencyKey ۱۰۰ می‌پذیرد و ۱۰۱ رد می‌شود', () {
      expect(_build(idempotencyKey: 'a' * 100).isValid, isTrue);
      expect(
        _build(idempotencyKey: 'a' * 101).errors,
        contains(
          const ManualOrderValidationError(
            field: 'idempotencyKey',
            code: ManualOrderErrorCode.maxLength,
          ),
        ),
      );
    });

    test('نام گروه/گزینه ۸۰ می‌پذیرد و ۸۱ رد می‌شود', () {
      final ok = buildManualOrderBody(
        ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(
              menuItemId: _itemId,
              qty: 1,
              selections: <OrderLineSelection>[
                OrderLineSelection(groupName: 'g' * 80, optionName: 'o' * 80),
              ],
            ),
          ],
          type: 'takeaway',
          customerName: 'علی',
        ),
      );
      expect(ok.isValid, isTrue);

      final over = buildManualOrderBody(
        ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(
              menuItemId: _itemId,
              qty: 1,
              selections: <OrderLineSelection>[
                OrderLineSelection(groupName: 'g' * 81, optionName: 'o'),
              ],
            ),
          ],
          type: 'takeaway',
          customerName: 'علی',
        ),
      );
      expect(over.isValid, isFalse);
      expect(
        over.errors,
        contains(
          ManualOrderValidationError(
            field: 'items.0.selections',
            code: ManualOrderErrorCode.maxLength,
            groupName: 'g' * 81,
          ),
        ),
      );
    });

    test('مرزهای مثبت: ۱۰۰ خط و ۱۰ انتخاب پذیرفته می‌شوند', () {
      final hundredLines = List<ManualOrderLineInput>.generate(
        100,
        (index) => ManualOrderLineInput(menuItemId: _uuidFor(index), qty: 1),
      );
      expect(_build(items: hundredLines).isValid, isTrue);

      final tenSelections = List<OrderLineSelection>.generate(
        10,
        (index) =>
            OrderLineSelection(groupName: 'g$index', optionName: 'o$index'),
      );
      final result = buildManualOrderBody(
        ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(
              menuItemId: _itemId,
              qty: 1,
              selections: tenSelections,
            ),
          ],
          type: 'takeaway',
          customerName: 'علی',
        ),
      );
      expect(result.isValid, isTrue);
      expect(_lines(result.body!).single['selections'], hasLength(10));
    });
  });

  group('گروه‌های گزینه', () {
    test('گروه اجباری بدون انتخاب خطا با نام گروه می‌دهد', () {
      final groups = <MenuOptionGroup>[
        _group(
          'اندازه',
          required: true,
          options: <MenuOption>[_option('بزرگ', 1000)],
        ),
      ];
      final result = buildManualOrderBody(
        ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(
              menuItemId: _itemId,
              qty: 1,
              optionGroups: groups,
            ),
          ],
          type: 'takeaway',
          customerName: 'علی',
        ),
      );

      expect(result.isValid, isFalse);
      expect(
        result.errors,
        contains(
          const ManualOrderValidationError(
            field: 'items.0.selections',
            code: ManualOrderErrorCode.required,
            groupName: 'اندازه',
          ),
        ),
      );
    });

    test('گروه اختیاری بدون انتخاب خطا نیست', () {
      final groups = <MenuOptionGroup>[
        _group('اندازه', options: <MenuOption>[_option('بزرگ', 1000)]),
      ];
      final result = buildManualOrderBody(
        ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(
              menuItemId: _itemId,
              qty: 1,
              optionGroups: groups,
            ),
          ],
          type: 'takeaway',
          customerName: 'علی',
        ),
      );

      expect(result.isValid, isTrue);
    });

    test('گروه اجباری با یک انتخاب معتبر راضی می‌شود', () {
      final groups = <MenuOptionGroup>[
        _group(
          'اندازه',
          required: true,
          options: <MenuOption>[_option('بزرگ', 1000)],
        ),
      ];
      final result = buildManualOrderBody(
        ManualOrderInput(
          items: <ManualOrderLineInput>[
            ManualOrderLineInput(
              menuItemId: _itemId,
              qty: 1,
              optionGroups: groups,
              selections: const <OrderLineSelection>[
                OrderLineSelection(groupName: 'اندازه', optionName: 'بزرگ'),
              ],
            ),
          ],
          type: 'takeaway',
          customerName: 'علی',
        ),
      );

      expect(result.isValid, isTrue);
    });

    test('دو انتخاب از یک گروه max است', () {
      final groups = <MenuOptionGroup>[
        _group(
          'اندازه',
          options: <MenuOption>[_option('بزرگ', 0), _option('کوچک', 0)],
        ),
      ];
      final result = validateLineOptions(
        groups: groups,
        selections: const <OrderLineSelection>[
          OrderLineSelection(groupName: 'اندازه', optionName: 'بزرگ'),
          OrderLineSelection(groupName: 'اندازه', optionName: 'کوچک'),
        ],
      );

      expect(result.isValid, isFalse);
      expect(
        result.groupErrors,
        contains(
          const OptionGroupError(
            groupName: 'اندازه',
            code: ManualOrderErrorCode.max,
          ),
        ),
      );
    });

    test('گروه/گزینهٔ ناشناخته جدا گزارش می‌شود', () {
      final groups = <MenuOptionGroup>[
        _group('اندازه', options: <MenuOption>[_option('بزرگ', 0)]),
      ];
      final result = validateLineOptions(
        groups: groups,
        selections: const <OrderLineSelection>[
          OrderLineSelection(groupName: 'رنگ', optionName: 'قرمز'),
          OrderLineSelection(groupName: 'اندازه', optionName: 'غول'),
        ],
      );

      expect(
        result.groupErrors,
        containsAll(<OptionGroupError>[
          const OptionGroupError(
            groupName: 'رنگ',
            code: ManualOrderErrorCode.unknownGroup,
          ),
          const OptionGroupError(
            groupName: 'اندازه',
            code: ManualOrderErrorCode.unknownOption,
          ),
        ]),
      );
    });

    test('بیش از ۱۰ انتخاب خطای خط می‌دهد', () {
      final selections = List<OrderLineSelection>.generate(
        11,
        (index) =>
            OrderLineSelection(groupName: 'g$index', optionName: 'o$index'),
      );
      final result = validateLineOptions(groups: null, selections: selections);

      expect(result.isValid, isFalse);
      expect(result.lineError, ManualOrderErrorCode.max);
    });

    test('بدون گروه‌های شناخته‌شده فقط قواعد ساختاری اعمال می‌شود', () {
      final result = validateLineOptions(
        groups: null,
        selections: const <OrderLineSelection>[
          OrderLineSelection(groupName: 'هرچیز', optionName: 'هرچه'),
        ],
      );

      expect(result.isValid, isTrue);
    });

    test('normalizeSelections تکراری‌ها را حذف و مرتب می‌کند', () {
      expect(
        normalizeSelections(const <OrderLineSelection>[
          OrderLineSelection(groupName: 'b', optionName: '2'),
          OrderLineSelection(groupName: ' a ', optionName: ' 1 '),
          OrderLineSelection(groupName: 'b', optionName: '3'),
          OrderLineSelection(groupName: ' ', optionName: 'x'),
        ]),
        const <OrderLineSelection>[
          OrderLineSelection(groupName: 'a', optionName: '1'),
          OrderLineSelection(groupName: 'b', optionName: '2'),
        ],
      );
    });

    test('انتخاب با نام خالی required است', () {
      final result = validateLineOptions(
        groups: null,
        selections: const <OrderLineSelection>[
          OrderLineSelection(groupName: ' ', optionName: 'بزرگ'),
        ],
      );

      expect(
        result.groupErrors,
        contains(
          const OptionGroupError(
            groupName: '',
            code: ManualOrderErrorCode.required,
          ),
        ),
      );
    });
  });

  group('قیمت گزینه‌ها', () {
    final groups = <MenuOptionGroup>[
      _group(
        'اندازه',
        options: <MenuOption>[_option('بزرگ', 5000), _option('کوچک', 0)],
      ),
      _group('نوشیدنی', options: <MenuOption>[_option('چای', 2000)]),
    ];

    test('priceDelta انتخاب‌های شناخته‌شده جمع می‌شود', () {
      expect(
        selectionsPriceDelta(groups, const <OrderLineSelection>[
          OrderLineSelection(groupName: 'اندازه', optionName: 'بزرگ'),
          OrderLineSelection(groupName: 'نوشیدنی', optionName: 'چای'),
        ]),
        7000,
      );
    });

    test('گزینهٔ ناشناخته یا گروه ناشناخته صفر حساب می‌شود', () {
      expect(
        selectionsPriceDelta(groups, const <OrderLineSelection>[
          OrderLineSelection(groupName: 'اندازه', optionName: 'غول'),
          OrderLineSelection(groupName: 'رنگ', optionName: 'قرمز'),
        ]),
        0,
      );
      expect(
        selectionsPriceDelta(null, const <OrderLineSelection>[
          OrderLineSelection(groupName: 'اندازه', optionName: 'بزرگ'),
        ]),
        0,
      );
    });

    test('lineUnitPrice پایه به‌علاوهٔ دلتاهاست', () {
      expect(
        lineUnitPrice(10000, groups, const <OrderLineSelection>[
          OrderLineSelection(groupName: 'اندازه', optionName: 'بزرگ'),
        ]),
        15000,
      );
    });
  });
}
