import 'dart:async';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/app/navigation.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/orders/dropdown_value.dart';
import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_draft.dart';
import 'package:avyd_mobile/core/orders/manual_order_key.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/core/validation/normalizing_digit_formatter.dart';
import 'package:avyd_mobile/core/validation/validators.dart';
import 'package:avyd_mobile/features/orders/manual_order_controller.dart';
import 'package:avyd_mobile/features/orders/widgets/manual_order_option_sheet.dart';
import 'package:avyd_mobile/features/orders/widgets/status_chip.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

// ─────────────────────────────────────────────────────────────────────────────
// سفارش دستی (#225 / #300).
//
// * دادهٔ سرور (منوها، درخت منو، ثبت) در `ManualOrderController` است؛ مقدار
//   فیلدهای فرم در همین `State` می‌ماند (mobile/AGENTS.md §۳) تا شکست شبکه
//   یا بازگشت از ۴۰۱ چیزی را پاک نکند.
// * همهٔ تصمیم‌ها (سبد، خطاها، فعال بودن ثبت) در
//   `core/orders/manual_order_draft.dart` هستند و مستقیم تست می‌شوند.
// * مالک هیچ فیلد کارمندی نمی‌فرستد؛ کارمند روش پرداخت را می‌دهد و
//   `cashRegisterId` هرگز از اپ نمی‌رود (سرور از شیفت بازش می‌خواند).
// ─────────────────────────────────────────────────────────────────────────────

class ManualOrderScreen extends ConsumerStatefulWidget {
  const ManualOrderScreen({super.key});

  @override
  ConsumerState<ManualOrderScreen> createState() => _ManualOrderScreenState();
}

class _ManualOrderScreenState extends ConsumerState<ManualOrderScreen> {
  final TextEditingController _customerName = TextEditingController();
  final TextEditingController _customerPhone = TextEditingController();
  final TextEditingController _table = TextEditingController();
  final TextEditingController _notes = TextEditingController();
  final TextEditingController _search = TextEditingController();

  List<ManualOrderDraftLine> _lines = const <ManualOrderDraftLine>[];

  /// منویی که سبد فعلی به آن تعلق دارد؛ با رسیدن درخت منوی دیگر پاک می‌شود.
  String _draftMenuId = '';
  String _type = 'dine_in';
  String _paymentMethod = '';
  String _query = '';

  /// دامنهٔ این ورود به صفحه برای کلید تکرارپذیری (#290): تلاش دوبارهٔ همان
  /// بدنه در همین نشست همان کلید را می‌دهد، ولی سفارش یکسان در نشست بعد
  /// سفارش تازه است (کلیدهای بک‌اند همیشگی‌اند).
  late final int _sessionToken;

  @override
  void initState() {
    super.initState();
    _sessionToken = DateTime.now().microsecondsSinceEpoch;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final controller = ref.read(manualOrderControllerProvider.notifier);
      controller.reset();
      unawaited(controller.loadMenus());
    });
  }

  @override
  void dispose() {
    _customerName.dispose();
    _customerPhone.dispose();
    _table.dispose();
    _notes.dispose();
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(manualOrderControllerProvider);
    final controller = ref.read(manualOrderControllerProvider.notifier);
    final isEmployee =
        ref.watch(sessionControllerProvider).user?.role == 'employee';
    final menu = state.menu;

    // تغییر منو: سبد فقط وقتی پاک می‌شود که درخت منوی تازه واقعاً رسیده باشد؛
    // شکست بارگذاری نباید انتخاب‌های کاربر را از بین ببرد.
    ref.listen<ManualOrderState>(manualOrderControllerProvider, (
      previous,
      next,
    ) {
      final nextMenu = next.menu;
      if (nextMenu == null || nextMenu.id == _draftMenuId) {
        return;
      }
      _draftMenuId = nextMenu.id;
      if (_lines.isEmpty) {
        return;
      }
      _search.clear();
      setState(() {
        _lines = const <ManualOrderDraftLine>[];
        _query = '';
      });
    });

    ref.listen<ManualOrderState>(manualOrderControllerProvider, (
      previous,
      next,
    ) {
      final created = next.created;
      if (created == null || created == previous?.created) {
        return;
      }
      // بعد از فریم، نه وسط build؛ مقصد همان جزئیات سفارش فاز ۱ است.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) {
          return;
        }
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              content: Text(l10n.manualOrderSuccess(created.orderNumber)),
            ),
          );
        context.go(AppRoutes.orderDetail(created.id));
      });
    });

    final clientErrors = manualOrderFieldErrors(state.validationErrors);
    final serverErrors = state.submitFailure == null
        ? const <String, String>{}
        : serverFieldErrors(state.submitFailure!);
    final canSubmit = canSubmitManualOrder(
      menuReady: menu != null,
      lineCount: _lines.length,
      submitting: state.submitting,
    );

    return Scaffold(
      appBar: AppBar(title: Text(l10n.manualOrderTitle)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.lg,
            AppSpacing.lg,
            AppSpacing.xxl,
          ),
          children: <Widget>[
            _MenuSection(state: state, controller: controller),
            if (menu != null) ...<Widget>[
              const SizedBox(height: AppSpacing.md),
              TextField(
                controller: _search,
                onChanged: (value) => setState(() => _query = value),
                decoration: InputDecoration(
                  hintText: l10n.manualOrderSearchHint,
                  prefixIcon: const Icon(Icons.search, size: 20),
                  isDense: true,
                  suffixIcon: _query.isEmpty
                      ? null
                      : IconButton(
                          tooltip: l10n.actionDismissNotice,
                          onPressed: () {
                            _search.clear();
                            setState(() => _query = '');
                          },
                          icon: const Icon(Icons.close, size: 18),
                        ),
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              _ItemPicker(menu: menu, query: _query, onAdd: _addItem),
              const SizedBox(height: AppSpacing.lg),
              _DraftLines(
                lines: _lines,
                menu: menu,
                clientErrors: clientErrors,
                serverErrors: serverErrors,
                onIncrease: (key) {
                  _onFormEdited();
                  setState(() => _lines = changeDraftQty(_lines, key, 1));
                },
                onDecrease: (key) {
                  _onFormEdited();
                  setState(() => _lines = changeDraftQty(_lines, key, -1));
                },
                onRemove: (key) {
                  _onFormEdited();
                  setState(() => _lines = removeDraftLine(_lines, key));
                },
              ),
              const SizedBox(height: AppSpacing.lg),
              _OrderForm(
                customerName: _customerName,
                customerPhone: _customerPhone,
                table: _table,
                notes: _notes,
                type: _type,
                paymentMethod: _paymentMethod,
                isEmployee: isEmployee,
                typeError: _fieldError(
                  l10n,
                  'type',
                  clientErrors,
                  serverErrors,
                ),
                nameError: _fieldError(
                  l10n,
                  'customerName',
                  clientErrors,
                  serverErrors,
                ),
                phoneError: _fieldError(
                  l10n,
                  'customerPhone',
                  clientErrors,
                  serverErrors,
                ),
                tableError: _fieldError(
                  l10n,
                  'table',
                  clientErrors,
                  serverErrors,
                ),
                paymentError: _fieldError(
                  l10n,
                  'paymentMethod',
                  clientErrors,
                  serverErrors,
                ),
                onTypeChanged: (value) {
                  _onFormEdited();
                  setState(() => _type = value);
                },
                onPaymentChanged: (value) {
                  _onFormEdited();
                  setState(() => _paymentMethod = value);
                },
                onFieldChanged: _onFormEdited,
              ),
              if (state.submitFailure != null) ...<Widget>[
                const SizedBox(height: AppSpacing.md),
                _InlineError(
                  message: localizeFailure(l10n, state.submitFailure!),
                  onRetry: () {
                    controller.clearSubmitFailure();
                    unawaited(_submit(isEmployee));
                  },
                  onClose: controller.clearSubmitFailure,
                ),
              ],
              const SizedBox(height: AppSpacing.lg),
              FilledButton(
                onPressed: canSubmit
                    ? () => unawaited(_submit(isEmployee))
                    : null,
                child: state.submitting
                    ? Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                          const SizedBox(width: AppSpacing.sm),
                          Text(l10n.manualOrderSubmitting),
                        ],
                      )
                    : Text(l10n.manualOrderSubmit),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _addItem(MenuItem item) async {
    if (!item.available) {
      return;
    }
    var selections = const <OrderLineSelection>[];
    if (item.optionGroups.isNotEmpty) {
      final picked = await ManualOrderOptionSheet.show(context, item);
      if (picked == null || !mounted) {
        return;
      }
      selections = picked;
    }
    _onFormEdited();
    setState(() {
      _lines = addDraftLine(
        _lines,
        menuItemId: item.id,
        selections: selections,
      );
      _draftMenuId = ref.read(manualOrderControllerProvider).menuId;
    });
  }

  /// هر ویرایش فرم: خطاهای تلاش قبلی پاک می‌شوند — فقط وقتی خطایی هست، تا
  /// rebuild بی‌دلیل نباشد. کلید تکرارپذیری در `_submit` از بدنهٔ نهایی
  /// مشتق می‌شود، پس یک ویرایش بی‌اثر آن را عوض نمی‌کند.
  void _onFormEdited() {
    if (ref.read(manualOrderControllerProvider).validationErrors.isNotEmpty) {
      ref.read(manualOrderControllerProvider.notifier).clearValidationErrors();
    }
  }

  Future<void> _submit(bool isEmployee) async {
    final menu = ref.read(manualOrderControllerProvider).menu;
    if (menu == null || _lines.isEmpty) {
      return;
    }
    final input = withDerivedIdempotencyKey(
      ManualOrderInput(
        items: draftLineInputs(_lines, menu),
        type: _type,
        customerName: _customerName.text,
        table: _type == 'dine_in' ? _table.text : '',
        customerPhone: _customerPhone.text,
        notes: _notes.text,
        paymentMethod: isEmployee ? _paymentMethod : '',
        isEmployee: isEmployee,
        menuId: menu.id,
        // کارمند منبعش را سرور `pos` می‌گذارد؛ فرستادن owner گمراه‌کننده است.
        source: isEmployee ? '' : 'owner',
      ),
      scope: '$_sessionToken',
    );
    await ref.read(manualOrderControllerProvider.notifier).submit(input);
  }
}

/// متن خطای یک فیلد فرم: پیام سرور مقدم است، بعد توکن محلی ترجمه می‌شود.
String? _fieldError(
  AppLocalizations l10n,
  String field,
  Map<String, String> clientErrors,
  Map<String, String> serverErrors,
) {
  final serverMessage = serverErrors[field];
  if (serverMessage != null) {
    return serverMessage;
  }
  final token = clientErrors[field];
  if (token == null) {
    return null;
  }
  return localizeValidationToken(
    l10n,
    token,
    field: field == 'customerPhone' ? 'phone' : null,
  );
}

/// بخش بالای صفحه: فهرست منوها و درخت منوی انتخاب‌شده.
class _MenuSection extends StatelessWidget {
  const _MenuSection({required this.state, required this.controller});

  final ManualOrderState state;
  final ManualOrderController controller;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    if (state.menusLoading && state.menus.isEmpty) {
      return const Padding(
        padding: EdgeInsets.all(AppSpacing.xl),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    if (state.menusFailure != null && state.menus.isEmpty) {
      return _InlineError(
        message: localizeFailure(l10n, state.menusFailure!),
        onRetry: () => unawaited(controller.loadMenus()),
      );
    }
    // تا اولین پاسخ، «منویی نیست» دروغ است؛ فریم اول نباید حالت خالی نشان دهد.
    if (state.menus.isEmpty && !state.menusLoaded) {
      return const Padding(
        padding: EdgeInsets.all(AppSpacing.xl),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    if (state.menus.isEmpty) {
      return _EmptyBlock(
        icon: Icons.restaurant_menu,
        title: l10n.manualOrderMenusEmpty,
        body: l10n.manualOrderMenusEmptyBody,
      );
    }
    final selectedMenuId = clampDropdownValue(
      state.menuId,
      state.menus.map((menu) => menu.id),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (state.menus.length > 1)
          DropdownButtonFormField<String>(
            // مقدار حذف‌شده (منوی بارگذاری‌نشده) نه assert می‌دهد نه در نمایش
            // می‌ماند: به یک گزینهٔ موجود محدود و با کلید تازه بازساخته می‌شود.
            key: ValueKey<String>(selectedMenuId),
            initialValue: selectedMenuId,
            decoration: InputDecoration(
              labelText: l10n.manualOrderMenu,
              isDense: true,
            ),
            items: <DropdownMenuItem<String>>[
              for (final menu in state.menus)
                DropdownMenuItem<String>(
                  value: menu.id,
                  child: Text(menu.name, overflow: TextOverflow.ellipsis),
                ),
            ],
            onChanged: (value) {
              if (value != null && value != state.menuId) {
                unawaited(controller.selectMenu(value));
              }
            },
          )
        else
          Row(
            children: <Widget>[
              Icon(Icons.restaurant_menu, size: 18, color: muted),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  '${l10n.manualOrderMenu}: ${state.menus.single.name}',
                  style: theme.textTheme.labelLarge,
                ),
              ),
            ],
          ),
        if (state.menusFailure != null && state.menus.isNotEmpty) ...<Widget>[
          const SizedBox(height: AppSpacing.sm),
          _InlineError(
            message: localizeFailure(l10n, state.menusFailure!),
            onRetry: () => unawaited(controller.loadMenus()),
          ),
        ],
        if (state.menuLoading) ...<Widget>[
          const SizedBox(height: AppSpacing.sm),
          const LinearProgressIndicator(),
        ],
        if (state.menuFailure != null) ...<Widget>[
          const SizedBox(height: AppSpacing.sm),
          _InlineError(
            message: localizeFailure(l10n, state.menuFailure!),
            onRetry: () => unawaited(controller.reloadMenu()),
          ),
        ],
      ],
    );
  }
}

/// آیتم‌های منو، گروه‌بندی‌شده بر اساس دسته، با جستجوی محلی.
class _ItemPicker extends StatelessWidget {
  const _ItemPicker({
    required this.menu,
    required this.query,
    required this.onAdd,
  });

  final MenuDetail menu;
  final String query;
  final ValueChanged<MenuItem> onAdd;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    final categories = filterMenuCategories(menu, query);
    if (menu.items.isEmpty) {
      return _EmptyBlock(
        icon: Icons.no_meals_outlined,
        title: l10n.manualOrderMenuEmpty,
        body: l10n.manualOrderMenuEmptyBody,
      );
    }
    if (categories.isEmpty) {
      return Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Text(
          l10n.manualOrderNoMatchingItems,
          textAlign: TextAlign.center,
          style: theme.textTheme.bodySmall?.copyWith(color: muted),
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final category in categories) ...<Widget>[
          Padding(
            padding: const EdgeInsets.only(
              top: AppSpacing.sm,
              bottom: AppSpacing.xs,
            ),
            child: Text(category.name, style: theme.textTheme.titleSmall),
          ),
          Card(
            margin: EdgeInsets.zero,
            child: Column(
              children: <Widget>[
                for (var index = 0; index < category.items.length; index++)
                  Column(
                    children: <Widget>[
                      if (index > 0) const Divider(height: 1),
                      _itemTile(context, l10n, category.items[index]),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }

  Widget _itemTile(BuildContext context, AppLocalizations l10n, MenuItem item) {
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return ListTile(
      enabled: item.available,
      title: Text(item.name),
      subtitle: Text(
        item.available
            ? '${formatToman(item.price)}'
                  '${item.optionGroups.isEmpty ? '' : ' · ${l10n.manualOrderOptionGroups}'}'
            : '${formatToman(item.price)} · ${l10n.manualOrderUnavailable}',
        style: theme.textTheme.labelSmall?.copyWith(color: muted),
      ),
      trailing: IconButton.filledTonal(
        tooltip: item.available
            ? l10n.manualOrderAdd
            : l10n.manualOrderUnavailable,
        onPressed: item.available ? () => onAdd(item) : null,
        icon: Icon(
          item.optionGroups.isEmpty ? Icons.add : Icons.tune,
          size: 20,
        ),
      ),
      onTap: item.available ? () => onAdd(item) : null,
    );
  }
}

/// سبد خطوط انتخاب‌شده با استپر تعداد و حذف.
class _DraftLines extends StatelessWidget {
  const _DraftLines({
    required this.lines,
    required this.menu,
    required this.clientErrors,
    required this.serverErrors,
    required this.onIncrease,
    required this.onDecrease,
    required this.onRemove,
  });

  final List<ManualOrderDraftLine> lines;
  final MenuDetail menu;
  final Map<String, String> clientErrors;
  final Map<String, String> serverErrors;
  final ValueChanged<String> onIncrease;
  final ValueChanged<String> onDecrease;
  final ValueChanged<String> onRemove;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                l10n.manualOrderItems,
                style: theme.textTheme.titleSmall,
              ),
            ),
            Text(
              formatCount(lines.length),
              style: theme.textTheme.labelMedium?.copyWith(color: muted),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        if (lines.isEmpty)
          Text(
            l10n.manualOrderNoLines,
            style: theme.textTheme.bodySmall?.copyWith(color: muted),
          )
        else
          Card(
            margin: EdgeInsets.zero,
            child: Column(
              children: <Widget>[
                for (var index = 0; index < lines.length; index++) ...<Widget>[
                  if (index > 0) const Divider(height: 1),
                  _line(context, l10n, index),
                ],
              ],
            ),
          ),
        if (lines.isNotEmpty) ...<Widget>[
          const SizedBox(height: AppSpacing.sm),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: <Widget>[
              Text(
                l10n.manualOrderEstimatedTotal,
                style: theme.textTheme.labelMedium?.copyWith(color: muted),
              ),
              Text(
                formatToman(draftTotal(lines, menu)),
                style: theme.textTheme.titleSmall,
              ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _line(BuildContext context, AppLocalizations l10n, int index) {
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    final danger = AppColors.dangerFor(theme.brightness);
    final line = lines[index];
    final item = menu.itemById(line.menuItemId);
    final errors = <String>[
      ..._tokenLineMessages(l10n, index, clientErrors),
      ..._messageLineMessages(index, serverErrors),
    ];
    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      item?.name ?? l10n.manualOrderUnknownItem,
                      style: theme.textTheme.bodyMedium,
                    ),
                    if (line.selections.isNotEmpty)
                      Text(
                        _selectionsLabel(line.selections),
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: muted,
                        ),
                      ),
                    Text(
                      formatToman(draftLineUnitPrice(line, menu)),
                      style: theme.textTheme.labelSmall?.copyWith(color: muted),
                    ),
                  ],
                ),
              ),
              _QtyStepper(
                qty: line.qty,
                decreaseLabel: l10n.manualOrderDecrease,
                increaseLabel: l10n.manualOrderIncrease,
                onIncrease: () => onIncrease(line.key),
                onDecrease: () => onDecrease(line.key),
              ),
              IconButton(
                tooltip: l10n.manualOrderRemove,
                onPressed: () => onRemove(line.key),
                icon: const Icon(Icons.delete_outline, size: 20),
              ),
            ],
          ),
          for (final message in errors)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.xs),
              child: Text(
                message,
                style: theme.textTheme.labelSmall?.copyWith(color: danger),
              ),
            ),
        ],
      ),
    );
  }
}

/// توکن‌های اعتبارسنجی محلی برای خط [index] → پیام نمایشی.
List<String> _tokenLineMessages(
  AppLocalizations l10n,
  int index,
  Map<String, String> errors,
) {
  final messages = <String>[];
  for (final entry in errors.entries) {
    final group = _groupOfLineError(entry.key, index);
    if (group == null) {
      continue;
    }
    final message = localizeValidationToken(
      l10n,
      entry.value,
      field: group.isEmpty ? null : 'option',
    );
    messages.add(group.isEmpty ? message : '$group: $message');
  }
  return messages;
}

/// پیام‌های آمادهٔ سرور برای خط [index]؛ خودشان ترجمه‌شده‌اند و دوباره
/// ترجمه نمی‌شوند.
List<String> _messageLineMessages(int index, Map<String, String> errors) {
  final messages = <String>[];
  for (final entry in errors.entries) {
    final group = _groupOfLineError(entry.key, index);
    if (group == null) {
      continue;
    }
    messages.add(group.isEmpty ? entry.value : '$group: ${entry.value}');
  }
  return messages;
}

/// کلید خطای یک خط: `null` اگر مربوط به خط [index] نیست، `''` اگر خطای کل
/// خط است، وگرنه نام گروه گزینه.
String? _groupOfLineError(String key, int index) {
  final prefix = 'items.$index.';
  if (!key.startsWith(prefix)) {
    return null;
  }
  final rest = key.substring(prefix.length);
  if (rest.startsWith('selections.')) {
    return rest.substring('selections.'.length);
  }
  return '';
}

/// `گروه: گزینه · گروه: گزینه` برای نمایش زیر نام آیتم.
String _selectionsLabel(List<OrderLineSelection> selections) =>
    normalizeSelections(selections)
        .map((selection) => '${selection.groupName}: ${selection.optionName}')
        .join(' · ');

class _QtyStepper extends StatelessWidget {
  const _QtyStepper({
    required this.qty,
    required this.decreaseLabel,
    required this.increaseLabel,
    required this.onIncrease,
    required this.onDecrease,
  });

  final int qty;
  final String decreaseLabel;
  final String increaseLabel;
  final VoidCallback onIncrease;
  final VoidCallback onDecrease;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        IconButton(
          tooltip: decreaseLabel,
          onPressed: onDecrease,
          icon: const Icon(Icons.remove_circle_outline, size: 20),
        ),
        Text(
          formatCount(qty),
          style: theme.textTheme.labelLarge,
          textAlign: TextAlign.center,
        ),
        IconButton(
          tooltip: increaseLabel,
          onPressed: onIncrease,
          icon: const Icon(Icons.add_circle_outline, size: 20),
        ),
      ],
    );
  }
}

/// فرم مشتری/نوع سفارش/میز/یادداشت/پرداخت.
class _OrderForm extends StatelessWidget {
  const _OrderForm({
    required this.customerName,
    required this.customerPhone,
    required this.table,
    required this.notes,
    required this.type,
    required this.paymentMethod,
    required this.isEmployee,
    required this.typeError,
    required this.nameError,
    required this.phoneError,
    required this.tableError,
    required this.paymentError,
    required this.onTypeChanged,
    required this.onPaymentChanged,
    required this.onFieldChanged,
  });

  final TextEditingController customerName;
  final TextEditingController customerPhone;
  final TextEditingController table;
  final TextEditingController notes;
  final String type;
  final String paymentMethod;
  final bool isEmployee;
  final String? typeError;
  final String? nameError;
  final String? phoneError;
  final String? tableError;
  final String? paymentError;
  final ValueChanged<String> onTypeChanged;
  final ValueChanged<String> onPaymentChanged;

  /// هر ویرایش فیلد متنی: خطاهای تلاش قبلی پاک می‌شوند.
  final VoidCallback onFieldChanged;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final credit = paymentMethod == 'credit';
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            TextField(
              controller: customerName,
              onChanged: (_) => onFieldChanged(),
              maxLength: ManualOrderRules.maxNameLength,
              textInputAction: TextInputAction.next,
              decoration: InputDecoration(
                labelText: l10n.manualOrderCustomerName,
                errorText: nameError,
                counterText: '',
                isDense: true,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            TextField(
              controller: customerPhone,
              onChanged: (_) => onFieldChanged(),
              keyboardType: TextInputType.phone,
              textDirection: TextDirection.ltr,
              textInputAction: TextInputAction.next,
              inputFormatters: <TextInputFormatter>[
                NormalizingDigitFormatter(
                  maxLength: 11,
                  normalize: Validators.normalizePhone,
                ),
              ],
              decoration: InputDecoration(
                labelText: credit
                    ? l10n.manualOrderCustomerPhoneCredit
                    : l10n.manualOrderCustomerPhone,
                errorText: phoneError,
                hintText: l10n.phoneHint,
                isDense: true,
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            Text(l10n.manualOrderType, style: theme.textTheme.labelMedium),
            const SizedBox(height: AppSpacing.xs),
            Wrap(
              spacing: AppSpacing.sm,
              runSpacing: AppSpacing.xs,
              children: <Widget>[
                for (final value in ManualOrderRules.types)
                  ChoiceChip(
                    label: Text(orderTypeLabelOf(l10n, value)),
                    selected: type == value,
                    onSelected: (_) => onTypeChanged(value),
                  ),
              ],
            ),
            if (typeError != null)
              Padding(
                padding: const EdgeInsets.only(top: AppSpacing.xs),
                child: Text(
                  typeError!,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: AppColors.dangerFor(theme.brightness),
                  ),
                ),
              ),
            if (type == 'dine_in') ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              TextField(
                controller: table,
                onChanged: (_) => onFieldChanged(),
                maxLength: ManualOrderRules.maxTableLength,
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(
                  labelText: l10n.manualOrderTable,
                  errorText: tableError,
                  counterText: '',
                  isDense: true,
                ),
              ),
            ],
            const SizedBox(height: AppSpacing.sm),
            TextField(
              controller: notes,
              onChanged: (_) => onFieldChanged(),
              maxLength: ManualOrderRules.maxNotesLength,
              maxLines: 2,
              decoration: InputDecoration(
                labelText: l10n.manualOrderNotes,
                isDense: true,
              ),
            ),
            if (isEmployee) ...<Widget>[
              const SizedBox(height: AppSpacing.md),
              Text(l10n.manualOrderPayment, style: theme.textTheme.labelMedium),
              const SizedBox(height: AppSpacing.xs),
              Wrap(
                spacing: AppSpacing.sm,
                runSpacing: AppSpacing.xs,
                children: <Widget>[
                  for (final method in ManualOrderRules.paymentMethods)
                    ChoiceChip(
                      label: Text(_paymentLabel(l10n, method)),
                      selected: paymentMethod == method,
                      onSelected: (_) => onPaymentChanged(method),
                    ),
                ],
              ),
              if (paymentError != null)
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.xs),
                  child: Text(
                    paymentError!,
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: AppColors.dangerFor(theme.brightness),
                    ),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }

  String _paymentLabel(AppLocalizations l10n, String method) =>
      switch (method) {
        'cash' => l10n.manualOrderPaymentCash,
        'card' => l10n.manualOrderPaymentCard,
        'credit' => l10n.manualOrderPaymentCredit,
        _ => method,
      };
}

class _EmptyBlock extends StatelessWidget {
  const _EmptyBlock({
    required this.icon,
    required this.title,
    required this.body,
  });

  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    return Padding(
      padding: const EdgeInsets.all(AppSpacing.xl),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(icon, size: 32, color: muted),
          const SizedBox(height: AppSpacing.sm),
          Text(
            title,
            style: theme.textTheme.titleSmall,
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            body,
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(color: muted),
          ),
        ],
      ),
    );
  }
}

class _InlineError extends StatelessWidget {
  const _InlineError({
    required this.message,
    required this.onRetry,
    this.onClose,
  });

  final String message;
  final VoidCallback onRetry;
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.danger.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: AppColors.danger.withValues(alpha: 0.4)),
      ),
      child: Row(
        children: <Widget>[
          const Icon(Icons.error_outline, color: AppColors.danger, size: 18),
          const SizedBox(width: AppSpacing.sm),
          Expanded(child: Text(message, style: theme.textTheme.bodySmall)),
          TextButton(onPressed: onRetry, child: Text(l10n.actionRetry)),
          if (onClose != null)
            IconButton(
              tooltip: l10n.actionDismissNotice,
              onPressed: onClose,
              icon: const Icon(Icons.close, size: 16),
            ),
        ],
      ),
    );
  }
}
