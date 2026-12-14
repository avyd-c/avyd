import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_draft.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:flutter_test/flutter_test.dart';

const String _teaId = '11111111-1111-4111-8111-111111111111';
const String _cakeId = '22222222-2222-4222-8222-222222222222';

MenuOptionGroup _group(
  String name, {
  bool required = false,
  List<MenuOption> options = const <MenuOption>[],
}) => MenuOptionGroup(name: name, required: required, options: options);

MenuItem _item(
  String id, {
  String name = 'چای',
  int price = 50000,
  bool available = true,
  List<MenuOptionGroup> groups = const <MenuOptionGroup>[],
}) => MenuItem(
  id: id,
  name: name,
  price: price,
  available: available,
  optionGroups: groups,
);

MenuDetail _menu(List<MenuItem> items) => MenuDetail(
  id: 'menu-1',
  name: 'منوی آوید',
  slug: 'avyd',
  categories: <MenuCategory>[
    MenuCategory(id: 'cat-1', name: 'نوشیدنی', items: items),
    MenuCategory(
      id: 'cat-2',
      name: 'غذا',
      items: <MenuItem>[_item(_cakeId, name: 'کیک', price: 80000)],
    ),
  ],
);

OrderLineSelection _pick(String group, String option) =>
    OrderLineSelection(groupName: group, optionName: option);

void main() {
  group('کلید خط', () {
    test('همان آیتم با همان انتخاب‌ها در ترتیب دیگر یک کلید است', () {
      final a = draftLineKey(
        menuItemId: _teaId,
        selections: <OrderLineSelection>[
          _pick('اندازه', 'بزرگ'),
          _pick('شکر', 'کم'),
        ],
      );
      final b = draftLineKey(
        menuItemId: _teaId,
        selections: <OrderLineSelection>[
          _pick(' شکر ', ' کم '),
          _pick('اندازه', 'بزرگ'),
        ],
      );

      expect(a, b);
    });

    test('آیتم یا انتخاب متفاوت کلید متفاوت می‌دهد', () {
      final base = draftLineKey(menuItemId: _teaId, selections: const []);
      final otherItem = draftLineKey(menuItemId: _cakeId, selections: const []);
      final withPick = draftLineKey(
        menuItemId: _teaId,
        selections: <OrderLineSelection>[_pick('اندازه', 'بزرگ')],
      );

      expect(base, isNot(otherItem));
      expect(base, isNot(withPick));
    });
  });

  group('سبد خطوط', () {
    test('افزودن آیتم تکراری، همان خط را یکی زیاد می‌کند', () {
      var lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );
      lines = addDraftLine(
        lines,
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );

      expect(lines, hasLength(1));
      expect(lines.single.qty, 2);
    });

    test('انتخاب متفاوت خط دوم می‌سازد', () {
      final first = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );
      final second = addDraftLine(
        first,
        menuItemId: _teaId,
        selections: <OrderLineSelection>[_pick('اندازه', 'بزرگ')],
      );

      expect(second, hasLength(2));
    });

    test('کم کردن تا صفر خط را حذف می‌کند', () {
      final lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );

      final next = changeDraftQty(lines, lines.single.key, -1);

      expect(next, isEmpty);
    });

    test('افزایش بیشتر از سقف qty در همان سقف می‌ماند', () {
      final lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
        qty: ManualOrderRules.maxQty,
      );

      final next = changeDraftQty(lines, lines.single.key, 1);

      expect(next.single.qty, ManualOrderRules.maxQty);
    });

    test('افزودن با تعداد صفر هیچ تغییری نمی‌دهد', () {
      final lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
        qty: 0,
      );

      expect(lines, isEmpty);
    });

    test('تغییر تعداد روی کلید ناموجود همان فهرست را برمی‌گرداند', () {
      final lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );

      final next = changeDraftQty(lines, 'missing', 1);

      expect(next, lines);
      expect(next.single.qty, 1);
    });

    test('حذف خط با کلید، فقط همان خط را برمی‌دارد', () {
      var lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );
      lines = addDraftLine(
        lines,
        menuItemId: _cakeId,
        selections: const <OrderLineSelection>[],
      );

      final next = removeDraftLine(lines, lines.first.key);

      expect(next, hasLength(1));
      expect(next.single.menuItemId, _cakeId);
      expect(removeDraftLine(next, 'missing'), hasLength(1));
    });

    test('تغییر qty یک خط، بقیه را دست نمی‌زند', () {
      var lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );
      lines = addDraftLine(
        lines,
        menuItemId: _cakeId,
        selections: const <OrderLineSelection>[],
      );

      final next = changeDraftQty(lines, lines.first.key, 2);

      expect(next.first.qty, 3);
      expect(next.last.qty, 1);
    });
  });

  group('خطوط روی سیم', () {
    test('گروه‌های آیتم از منو ضمیمه می‌شوند و انتخاب‌ها canonical‌اند', () {
      final groups = <MenuOptionGroup>[
        _group(
          'اندازه',
          required: true,
          options: <MenuOption>[MenuOption(name: 'بزرگ', priceDelta: 20000)],
        ),
      ];
      final menu = _menu(<MenuItem>[_item(_teaId, groups: groups)]);
      final lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: <OrderLineSelection>[_pick(' اندازه ', ' بزرگ ')],
      );

      final inputs = draftLineInputs(lines, menu);

      expect(inputs.single.menuItemId, _teaId);
      expect(inputs.single.qty, 1);
      expect(inputs.single.optionGroups, groups);
      expect(inputs.single.selections, <OrderLineSelection>[
        _pick('اندازه', 'بزرگ'),
      ]);
    });

    test('آیتم ناشناخته در منو، گروه‌ها را null می‌گذارد', () {
      final lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );

      final inputs = draftLineInputs(lines, null);

      expect(inputs.single.optionGroups, isNull);
    });
  });

  group('قیمت تقریبی', () {
    test('قیمت پایه + دلتای گزینه‌ها، ضرب در تعداد', () {
      final menu = _menu(<MenuItem>[
        _item(
          _teaId,
          price: 50000,
          groups: <MenuOptionGroup>[
            _group(
              'اندازه',
              options: <MenuOption>[
                MenuOption(name: 'بزرگ', priceDelta: 20000),
              ],
            ),
          ],
        ),
      ]);
      var lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: <OrderLineSelection>[_pick('اندازه', 'بزرگ')],
      );
      lines = changeDraftQty(lines, lines.single.key, 1);

      expect(draftLineUnitPrice(lines.single, menu), 70000);
      expect(draftTotal(lines, menu), 140000);
    });

    test('آیتم ناشناخته صفر حساب می‌شود', () {
      final lines = addDraftLine(
        const <ManualOrderDraftLine>[],
        menuItemId: _teaId,
        selections: const <OrderLineSelection>[],
      );

      expect(draftLineUnitPrice(lines.single, null), 0);
      expect(draftTotal(lines, null), 0);
    });
  });

  group('انتخاب گزینه‌ها', () {
    test('انتخاب دوباره همان گزینه، انتخاب را برمی‌دارد', () {
      var picks = toggleOptionPick(
        const <String, String>{},
        groupName: 'اندازه',
        optionName: 'بزرگ',
      );
      expect(picks, <String, String>{'اندازه': 'بزرگ'});

      picks = toggleOptionPick(picks, groupName: 'اندازه', optionName: 'بزرگ');
      expect(picks, isEmpty);
    });

    test('گزینهٔ دیگر همان گروه جایگزین می‌شود (تک‌انتخابی)', () {
      final picks = toggleOptionPick(
        <String, String>{'اندازه': 'کوچک'},
        groupName: 'اندازه',
        optionName: 'بزرگ',
      );

      expect(picks, <String, String>{'اندازه': 'بزرگ'});
    });

    test('انتخاب‌ها به ترتیب گروه ساخته می‌شوند', () {
      final selections = selectionsFromPicks(<String, String>{
        'شکر': 'کم',
        'اندازه': 'بزرگ',
      });

      expect(selections.map((selection) => selection.groupName), <String>[
        'اندازه',
        'شکر',
      ]);
    });

    test('پرش از انتخاب‌ها همان نقشه را برمی‌گرداند', () {
      const selections = <OrderLineSelection>[
        OrderLineSelection(groupName: 'اندازه', optionName: 'بزرگ'),
      ];

      expect(picksFromSelections(selections), <String, String>{
        'اندازه': 'بزرگ',
      });
    });
  });

  group('خطاهای گروه گزینه', () {
    test('گروه اجباری بدون انتخاب، کد required می‌گیرد', () {
      final errors = optionGroupErrors(
        groups: <MenuOptionGroup>[
          _group('اندازه', required: true),
          _group('شکر'),
        ],
        selections: const <OrderLineSelection>[],
      );

      expect(errors, <String, String>{'اندازه': ManualOrderErrorCode.required});
    });

    test('انتخاب ناشناخته، کد unknownOption می‌گیرد', () {
      final errors = optionGroupErrors(
        groups: <MenuOptionGroup>[
          _group(
            'اندازه',
            options: <MenuOption>[MenuOption(name: 'بزرگ', priceDelta: 0)],
          ),
        ],
        selections: <OrderLineSelection>[_pick('اندازه', 'غول')],
      );

      expect(errors, <String, String>{
        'اندازه': ManualOrderErrorCode.unknownOption,
      });
    });

    test('تکرار در یک گروه، کد max می‌گیرد', () {
      final errors = optionGroupErrors(
        groups: <MenuOptionGroup>[
          _group(
            'اندازه',
            options: <MenuOption>[
              MenuOption(name: 'بزرگ', priceDelta: 0),
              MenuOption(name: 'کوچک', priceDelta: 0),
            ],
          ),
        ],
        selections: <OrderLineSelection>[
          _pick('اندازه', 'بزرگ'),
          _pick('اندازه', 'کوچک'),
        ],
      );

      expect(errors['اندازه'], ManualOrderErrorCode.max);
    });

    test('گروه ناشناخته، کد unknownGroup می‌گیرد', () {
      final errors = optionGroupErrors(
        groups: <MenuOptionGroup>[_group('اندازه')],
        selections: <OrderLineSelection>[_pick('غایب', 'بزرگ')],
      );

      expect(errors['غایب'], ManualOrderErrorCode.unknownGroup);
    });

    test('انتخاب معتبر خطایی ندارد', () {
      final errors = optionGroupErrors(
        groups: <MenuOptionGroup>[
          _group(
            'اندازه',
            required: true,
            options: <MenuOption>[MenuOption(name: 'بزرگ', priceDelta: 0)],
          ),
        ],
        selections: <OrderLineSelection>[_pick('اندازه', 'بزرگ')],
      );

      expect(errors, isEmpty);
    });

    test('بیش از ۱۰ انتخاب، خطای کل خط زیر کلید خالی می‌نشیند', () {
      final groups = <MenuOptionGroup>[
        for (var index = 0; index < 11; index++) _group('گروه $index'),
      ];
      final selections = <OrderLineSelection>[
        for (var index = 0; index < 11; index++)
          _pick('گروه $index', 'گزینه $index'),
      ];

      final errors = optionGroupErrors(groups: groups, selections: selections);

      expect(errors[''], ManualOrderErrorCode.max);
    });
  });

  group('جستجوی آیتم', () {
    final menu = _menu(<MenuItem>[
      _item(_teaId, name: 'چای سبز'),
      _item(_cakeId, name: 'کیک شکلاتی'),
    ]);

    test('جستجوی خالی همهٔ دسته‌های دارای آیتم را نگه می‌دارد', () {
      final withEmpty = MenuDetail(
        id: menu.id,
        name: menu.name,
        slug: menu.slug,
        categories: <MenuCategory>[
          ...menu.categories,
          const MenuCategory(id: 'empty', name: 'خالی', items: <MenuItem>[]),
        ],
      );

      expect(filterMenuCategories(withEmpty, '  '), hasLength(2));
    });

    test('نام آیتم فیلتر می‌شود و دستهٔ بی‌آیتم حذف می‌شود', () {
      final result = filterMenuCategories(menu, 'چای');

      expect(result, hasLength(1));
      expect(result.single.items.single.id, _teaId);
    });

    test('نام دسته هم جستجو می‌شود', () {
      final result = filterMenuCategories(menu, 'غذا');

      expect(result.single.items.single.id, _cakeId);
    });
  });

  group('نگاشت خطاهای فرم', () {
    test('هر فیلد اولین کد را نگه می‌دارد و گروه به کلید جدا می‌رود', () {
      final errors = manualOrderFieldErrors(const <ManualOrderValidationError>[
        ManualOrderValidationError(
          field: 'customerName',
          code: ManualOrderErrorCode.required,
        ),
        ManualOrderValidationError(
          field: 'customerName',
          code: ManualOrderErrorCode.maxLength,
        ),
        ManualOrderValidationError(
          field: 'items.0.selections',
          code: ManualOrderErrorCode.required,
          groupName: 'اندازه',
        ),
        ManualOrderValidationError(
          field: 'items.0.qty',
          code: ManualOrderErrorCode.min,
        ),
      ]);

      expect(errors['customerName'], ManualOrderErrorCode.required);
      expect(
        errors['items.0.selections.اندازه'],
        ManualOrderErrorCode.required,
      );
      expect(errors['items.0.qty'], ManualOrderErrorCode.min);
      expect(errors, hasLength(3));
    });

    test('خطای فیلد سرور هم به همان نقشه می‌رود', () {
      final failure = ApiFailure(
        kind: FailureKind.invalidRequest,
        fieldErrors: const <ApiFieldError>[
          ApiFieldError(
            field: 'customerName',
            code: 'isNotEmpty',
            message: 'نام مشتری لازم است',
          ),
          ApiFieldError(
            field: 'customerName',
            code: 'maxLength',
            message: 'نام مشتری طولانی است',
          ),
        ],
      );

      final errors = serverFieldErrors(failure);

      expect(errors, <String, String>{'customerName': 'نام مشتری لازم است'});
    });
  });

  group('فعال بودن ثبت', () {
    test('فقط با منو، حداقل یک خط و بدون درخواست در جریان فعال است', () {
      expect(
        canSubmitManualOrder(menuReady: true, lineCount: 1, submitting: false),
        isTrue,
      );
      expect(
        canSubmitManualOrder(menuReady: false, lineCount: 1, submitting: false),
        isFalse,
      );
      expect(
        canSubmitManualOrder(menuReady: true, lineCount: 0, submitting: false),
        isFalse,
      );
      expect(
        canSubmitManualOrder(menuReady: true, lineCount: 1, submitting: true),
        isFalse,
      );
    });
  });
}
