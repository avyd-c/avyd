import 'package:avyd_mobile/app/theme_controller.dart';
import 'package:avyd_mobile/core/storage/local_store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

/// انبار حافظه‌ای به‌جای `SharedPreferences`؛ هیچ پلاگین یا کانال پلتفرمی
/// لازم نیست. `LocalStore` فقط با همین سه عضو عمومی معنا دارد.
class _MemoryLocalStore implements LocalStore {
  _MemoryLocalStore([Map<String, String>? seed]) {
    if (seed != null) {
      values.addAll(seed);
    }
  }

  final Map<String, String> values = <String, String>{};

  @override
  Future<String?> readString(String key) async => values[key];

  @override
  Future<void> writeString(String key, String value) async {
    values[key] = value;
  }

  @override
  Future<void> remove(String key) async {
    values.remove(key);
  }
}

({ProviderContainer container, ThemeModeController controller, _MemoryLocalStore store})
_setup({Map<String, String>? seed}) {
  final store = _MemoryLocalStore(seed);
  final container = ProviderContainer.test(
    overrides: [localStoreProvider.overrideWithValue(store)],
  );
  addTearDown(container.dispose);
  return (
    container: container,
    controller: container.read(themeModeProvider.notifier),
    store: store,
  );
}

void main() {
  group('ThemeModeController', () {
    test('حالت اولیه system است', () {
      final setup = _setup();

      expect(setup.container.read(themeModeProvider), ThemeMode.system);
    });

    test('load هر مقدار ذخیره‌شده را می‌خواند', () async {
      for (final (stored, expected) in <(String, ThemeMode)>[
        ('light', ThemeMode.light),
        ('dark', ThemeMode.dark),
        ('system', ThemeMode.system),
      ]) {
        final setup = _setup(seed: <String, String>{LocalStore.themeModeKey: stored});

        await setup.controller.load();

        expect(
          setup.container.read(themeModeProvider),
          expected,
          reason: stored,
        );
      }
    });

    test('load مقدار ناشناخته یا غایب را system می‌کند', () async {
      final unknown = _setup(
        seed: <String, String>{LocalStore.themeModeKey: 'sepia'},
      );
      await unknown.controller.load();
      expect(unknown.container.read(themeModeProvider), ThemeMode.system);

      final empty = _setup();
      await empty.controller.load();
      expect(empty.container.read(themeModeProvider), ThemeMode.system);
    });

    test('set state را عوض و نام سیم را همان کلید ذخیره می‌کند', () async {
      final setup = _setup();

      await setup.controller.set(ThemeMode.dark);
      expect(setup.container.read(themeModeProvider), ThemeMode.dark);
      expect(setup.store.values[LocalStore.themeModeKey], 'dark');

      await setup.controller.set(ThemeMode.light);
      expect(setup.store.values[LocalStore.themeModeKey], 'light');

      await setup.controller.set(ThemeMode.system);
      expect(setup.store.values[LocalStore.themeModeKey], 'system');
    });

    test('toggle از system به dark و بین dark/light می‌چرخد', () async {
      final setup = _setup();

      await setup.controller.toggle();
      expect(setup.container.read(themeModeProvider), ThemeMode.dark);

      await setup.controller.toggle();
      expect(setup.container.read(themeModeProvider), ThemeMode.light);

      await setup.controller.toggle();
      expect(setup.container.read(themeModeProvider), ThemeMode.dark);
    });

    test('ذخیره‌شده در دفعهٔ بعد خوانده می‌شود (رفت‌وبرگشت)', () async {
      final setup = _setup();
      await setup.controller.set(ThemeMode.dark);

      // همان انبار، کانتینر تازه: مثل باز شدن دوبارهٔ اپ.
      final next = ProviderContainer.test(
        overrides: [
          localStoreProvider.overrideWithValue(setup.store),
        ],
      );
      addTearDown(next.dispose);

      await next.read(themeModeProvider.notifier).load();

      expect(next.read(themeModeProvider), ThemeMode.dark);
    });
  });
}
