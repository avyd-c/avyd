import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/menu/menu_models.dart';
import 'package:avyd_mobile/core/orders/manual_order_draft.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';
import 'package:flutter/material.dart';

/// شیت انتخاب گزینه‌های یک آیتم منو.
///
/// هر گروه تک‌انتخابی است و گروه اجباری باید دقیقاً یک انتخاب داشته باشد؛
/// همین قاعدهٔ سرور با [validateLineOptions] (از طریق
/// [optionGroupErrors]) قبل از بستن شیت اعمال می‌شود تا ۴۰۰ سرور اولین
/// بازخورد نباشد. خروجی، انتخاب‌های canonical یا `null` (انصراف) است.
class ManualOrderOptionSheet extends StatefulWidget {
  const ManualOrderOptionSheet({required this.item, super.key});

  final MenuItem item;

  static Future<List<OrderLineSelection>?> show(
    BuildContext context,
    MenuItem item,
  ) => showModalBottomSheet<List<OrderLineSelection>>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.lg)),
    ),
    builder: (context) => ManualOrderOptionSheet(item: item),
  );

  @override
  State<ManualOrderOptionSheet> createState() => _ManualOrderOptionSheetState();
}

class _ManualOrderOptionSheetState extends State<ManualOrderOptionSheet> {
  Map<String, String> _picks = const <String, String>{};
  Map<String, String> _errors = const <String, String>{};

  List<MenuOptionGroup> get _groups => widget.item.optionGroups;

  void _toggle(String groupName, String optionName) {
    setState(() {
      _picks = toggleOptionPick(
        _picks,
        groupName: groupName,
        optionName: optionName,
      );
      // انتخاب تازه، خطای قبلی همان گروه و خطای کل خط را پاک می‌کند؛
      // خطای گروه‌های دیگر دست‌نخورده می‌ماند.
      if (_errors.isNotEmpty) {
        _errors = Map<String, String>.of(_errors)
          ..remove(groupName)
          ..remove('');
      }
    });
  }

  void _add() {
    final selections = selectionsFromPicks(_picks);
    final errors = optionGroupErrors(groups: _groups, selections: selections);
    if (errors.isNotEmpty) {
      setState(() => _errors = errors);
      return;
    }
    Navigator.of(context).pop(selections);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final muted = AppColors.textMutedFor(theme.brightness);
    final danger = AppColors.dangerFor(theme.brightness);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.8,
          ),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.all(AppSpacing.lg),
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          widget.item.name,
                          style: theme.textTheme.titleMedium,
                        ),
                        Text(
                          formatToman(widget.item.price),
                          style: theme.textTheme.labelMedium?.copyWith(
                            color: muted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: MaterialLocalizations.of(
                      context,
                    ).closeButtonTooltip,
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close, size: 20),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              for (final group in _groups) ...<Widget>[
                const SizedBox(height: AppSpacing.sm),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        group.name,
                        style: theme.textTheme.titleSmall,
                      ),
                    ),
                    if (group.required)
                      Text(
                        l10n.manualOrderRequired,
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: theme.colorScheme.primary,
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: AppSpacing.xs),
                Wrap(
                  spacing: AppSpacing.sm,
                  runSpacing: AppSpacing.xs,
                  children: <Widget>[
                    for (final option in group.options)
                      ChoiceChip(
                        label: Text(
                          option.priceDelta == 0
                              ? option.name
                              : '${option.name} · ${formatToman(option.priceDelta)}',
                        ),
                        selected: _picks[group.name] == option.name,
                        onSelected: (_) => _toggle(group.name, option.name),
                      ),
                  ],
                ),
                if (_errors[group.name] != null)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.xs),
                    child: Text(
                      localizeValidationToken(
                        l10n,
                        _errors[group.name]!,
                        field: 'option',
                      ),
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: danger,
                      ),
                    ),
                  ),
              ],
              if (_errors[''] != null)
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.sm),
                  child: Text(
                    localizeValidationToken(l10n, _errors['']!),
                    style: theme.textTheme.labelSmall?.copyWith(color: danger),
                  ),
                ),
              const SizedBox(height: AppSpacing.lg),
              FilledButton.icon(
                onPressed: _add,
                icon: const Icon(Icons.add, size: 18),
                label: Text(l10n.manualOrderAdd),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
