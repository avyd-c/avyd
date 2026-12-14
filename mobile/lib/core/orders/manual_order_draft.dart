import 'dart:convert';

import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:equatable/equatable.dart';

/// یک خط پیش‌نویس در صفحهٔ سفارش دستی (#225).
///
/// فقط دادهٔ خالص است تا بدون ویجت تست شود؛ ویجت با همین فهرست، سبد و
/// استپر تعداد را می‌سازد و در پایان [draftLineInputs] آن را به ورودی
/// `buildManualOrderBody` تبدیل می‌کند.
class ManualOrderDraftLine extends Equatable {
  const ManualOrderDraftLine({
    required this.menuItemId,
    required this.qty,
    this.selections = const <OrderLineSelection>[],
  });

  final String menuItemId;
  final int qty;
  final List<OrderLineSelection> selections;

  /// هویت canonical: همان آیتم با همان انتخاب‌ها (هر ترتیبی) یک خط است.
  String get key =>
      draftLineKey(menuItemId: menuItemId, selections: selections);

  @override
  List<Object?> get props => <Object?>[menuItemId, qty, selections];
}

/// کلید یکسان‌سازی خط: `menuItemId` + انتخاب‌های نرمال‌شده.
///
/// `jsonEncode` جداکنندهٔ امن می‌دهد؛ نام گروه/گزینه می‌تواند هر کاراکتری
/// داشته باشد و قالب `group:option|` با `|` در نام اشتباه ادغام می‌شد.
String draftLineKey({
  required String menuItemId,
  required List<OrderLineSelection> selections,
}) {
  final normalized = normalizeSelections(selections);
  return jsonEncode(<Object?>[
    menuItemId,
    <Object?>[
      for (final selection in normalized)
        <String>[selection.groupName, selection.optionName],
    ],
  ]);
}

/// افزودن یک آیتم به سبد: خط هم‌کلید را زیاد می‌کند، وگرنه خط تازه می‌سازد.
///
/// `qty` بین ۱ و [ManualOrderRules.maxQty] نگه داشته می‌شود؛ `qty <= 0` یعنی
/// هیچ تغییری.
List<ManualOrderDraftLine> addDraftLine(
  List<ManualOrderDraftLine> lines, {
  required String menuItemId,
  required List<OrderLineSelection> selections,
  int qty = 1,
}) {
  if (qty <= 0) {
    return lines;
  }
  final key = draftLineKey(menuItemId: menuItemId, selections: selections);
  final index = lines.indexWhere((line) => line.key == key);
  if (index < 0) {
    return <ManualOrderDraftLine>[
      ...lines,
      ManualOrderDraftLine(
        menuItemId: menuItemId,
        qty: qty.clamp(1, ManualOrderRules.maxQty),
        selections: normalizeSelections(selections),
      ),
    ];
  }
  final current = lines[index];
  final next = <ManualOrderDraftLine>[
    for (var i = 0; i < lines.length; i++)
      if (i == index)
        ManualOrderDraftLine(
          menuItemId: current.menuItemId,
          qty: (current.qty + qty).clamp(1, ManualOrderRules.maxQty),
          selections: current.selections,
        )
      else
        lines[i],
  ];
  return next;
}

/// تغییر تعداد یک خط با استپر؛ رسیدن به صفر یا کمتر خط را حذف می‌کند.
List<ManualOrderDraftLine> changeDraftQty(
  List<ManualOrderDraftLine> lines,
  String key,
  int delta,
) {
  final index = lines.indexWhere((line) => line.key == key);
  if (index < 0) {
    return lines;
  }
  final current = lines[index];
  final qty = current.qty + delta;
  if (qty <= 0) {
    return <ManualOrderDraftLine>[
      for (var i = 0; i < lines.length; i++)
        if (i != index) lines[i],
    ];
  }
  return <ManualOrderDraftLine>[
    for (var i = 0; i < lines.length; i++)
      if (i == index)
        ManualOrderDraftLine(
          menuItemId: current.menuItemId,
          qty: qty.clamp(1, ManualOrderRules.maxQty),
          selections: current.selections,
        )
      else
        lines[i],
  ];
}

/// حذف یک خط از سبد (کلید ناشناخته: بدون تغییر).
List<ManualOrderDraftLine> removeDraftLine(
  List<ManualOrderDraftLine> lines,
  String key,
) => <ManualOrderDraftLine>[
  for (final line in lines)
    if (line.key != key) line,
];

/// سبد → ورودی `buildManualOrderBody`، با گروه‌های واقعی هر آیتم وقتی منو
/// در دست است (اعتبارسنجی اجباری‌ها قبل از درخواست).
List<ManualOrderLineInput> draftLineInputs(
  List<ManualOrderDraftLine> lines,
  MenuDetail? menu,
) => <ManualOrderLineInput>[
  for (final line in lines)
    ManualOrderLineInput(
      menuItemId: line.menuItemId,
      qty: line.qty,
      selections: line.selections,
      optionGroups: menu?.itemById(line.menuItemId)?.optionGroups,
    ),
];

/// قیمت واحد تقریبی خط برای نمایش؛ آیتم ناشناخته صفر است.
int draftLineUnitPrice(ManualOrderDraftLine line, MenuDetail? menu) {
  final item = menu?.itemById(line.menuItemId);
  if (item == null) {
    return 0;
  }
  return lineUnitPrice(item.price, item.optionGroups, line.selections);
}

/// جمع تقریبی سبد — عدد نهایی همیشه از سرور می‌آید.
int draftTotal(List<ManualOrderDraftLine> lines, MenuDetail? menu) {
  var total = 0;
  for (final line in lines) {
    total += draftLineUnitPrice(line, menu) * line.qty;
  }
  return total;
}

/// انتخاب/برداشتن یک گزینه در شیت؛ هر گروه تک‌انتخابی می‌ماند.
Map<String, String> toggleOptionPick(
  Map<String, String> picks, {
  required String groupName,
  required String optionName,
}) {
  final next = Map<String, String>.of(picks);
  if (next[groupName] == optionName) {
    next.remove(groupName);
  } else {
    next[groupName] = optionName;
  }
  return next;
}

/// نقشهٔ گروه → گزینه → فهرست انتخاب canonical.
List<OrderLineSelection> selectionsFromPicks(Map<String, String> picks) =>
    normalizeSelections(<OrderLineSelection>[
      for (final entry in picks.entries)
        OrderLineSelection(groupName: entry.key, optionName: entry.value),
    ]);

/// انتخاب‌های یک خط → نقشهٔ گروه → گزینه (آخرین انتخاب هر گروه).
Map<String, String> picksFromSelections(List<OrderLineSelection> selections) {
  final picks = <String, String>{};
  for (final selection in normalizeSelections(selections)) {
    picks[selection.groupName] = selection.optionName;
  }
  return picks;
}

/// خطاهای گروه گزینه برای شیت: نام گروه → کد، و خطای کل خط زیر کلید `''`.
///
/// همان [validateLineOptions] که بدنهٔ ارسال هم استفاده می‌کند؛ UI فقط
/// اولین کد هر گروه را نشان می‌دهد.
Map<String, String> optionGroupErrors({
  required List<MenuOptionGroup> groups,
  required List<OrderLineSelection> selections,
}) {
  final result = validateLineOptions(groups: groups, selections: selections);
  final errors = <String, String>{};
  if (result.lineError != null) {
    errors[''] = result.lineError!;
  }
  for (final error in result.groupErrors) {
    errors.putIfAbsent(error.groupName, () => error.code);
  }
  return errors;
}

/// آیتم‌های منو فیلترشده با جستجو؛ دستهٔ بی‌آیتم حذف می‌شود.
///
/// نام دسته هم جستجو می‌شود (پیدا کردن «نوشیدنی» باید همهٔ آیتم‌هایش را
/// بیاورد) و مقایسه بدون حساسیت به حروف است.
List<MenuCategory> filterMenuCategories(MenuDetail menu, String query) {
  final needle = query.trim().toLowerCase();
  if (needle.isEmpty) {
    return <MenuCategory>[
      for (final category in menu.categories)
        if (category.items.isNotEmpty) category,
    ];
  }
  final result = <MenuCategory>[];
  for (final category in menu.categories) {
    final categoryMatches = category.name.toLowerCase().contains(needle);
    final items = categoryMatches
        ? category.items
        : <MenuItem>[
            for (final item in category.items)
              if (item.name.toLowerCase().contains(needle)) item,
          ];
    if (items.isNotEmpty) {
      result.add(
        MenuCategory(id: category.id, name: category.name, items: items),
      );
    }
  }
  return result;
}

/// خطاهای اعتبارسنجی سمت کلاینت → نقشهٔ فیلد → کد (اولین خطا هر فیلد).
///
/// گروه‌های گزینه کلید `items.<i>.selections.<group>` می‌گیرند تا زیر همان
/// خط نشان داده شوند.
Map<String, String> manualOrderFieldErrors(
  List<ManualOrderValidationError> errors,
) {
  final result = <String, String>{};
  for (final error in errors) {
    final key = error.groupName == null
        ? error.field
        : '${error.field}.${error.groupName}';
    result.putIfAbsent(key, () => error.code);
  }
  return result;
}

/// خطاهای فیلد سرور → نقشهٔ فیلد → پیام آمادهٔ نمایش (اولین خطا هر فیلد).
Map<String, String> serverFieldErrors(ApiFailure failure) {
  final result = <String, String>{};
  for (final error in failure.fieldErrors) {
    result.putIfAbsent(error.field, () => error.message);
  }
  return result;
}

/// آیا دکمهٔ ثبت باید فعال باشد؟
///
/// منو باید بار شده باشد، حداقل یک خط باشد و درخواستی در جریان نباشد
/// (گارد دوبار-ارسال در UI و کنترلر هر دو از همین قاعده استفاده می‌کنند).
bool canSubmitManualOrder({
  required bool menuReady,
  required int lineCount,
  required bool submitting,
}) => menuReady && lineCount > 0 && !submitting;
