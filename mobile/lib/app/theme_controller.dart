import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/core/storage/local_store.dart';

/// تم اپ — `system | light | dark`.
///
/// مثل وب، حالت `system` پیش‌فرض است (`next-themes` با `defaultTheme="system"`).
/// تنها تفاوت اینکه اینجا انتخاب کاربر **ماندگار** است و در
/// `SharedPreferences` ذخیره می‌شود؛ صفحهٔ `settings/appearance` وب در واقع
/// به `next-themes` وصل نیست (issue #16 هم‌خانواده) و اپ آن را درست می‌کند.
final themeModeProvider =
    NotifierProvider<ThemeModeController, ThemeMode>(ThemeModeController.new);

class ThemeModeController extends Notifier<ThemeMode> {
  @override
  ThemeMode build() => ThemeMode.system;

  /// خواندن انتخاب ذخیره‌شده. یک‌بار در `initState` صدا زده می‌شود.
  Future<void> load() async {
    final stored = await ref.read(localStoreProvider).readString(LocalStore.themeModeKey);
    state = _parse(stored);
  }

  Future<void> set(ThemeMode mode) async {
    state = mode;
    await ref
        .read(localStoreProvider)
        .writeString(LocalStore.themeModeKey, _name(mode));
  }

  Future<void> toggle() => set(state == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark);

  static ThemeMode _parse(String? stored) => switch (stored) {
    'light' => ThemeMode.light,
    'dark' => ThemeMode.dark,
    _ => ThemeMode.system,
  };

  static String _name(ThemeMode mode) => switch (mode) {
    ThemeMode.light => 'light',
    ThemeMode.dark => 'dark',
    ThemeMode.system => 'system',
  };
}
