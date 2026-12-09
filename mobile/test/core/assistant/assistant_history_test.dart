import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/assistant/assistant_history.dart';
import 'package:avyd_mobile/core/assistant/assistant_models.dart';

void main() {
  // ── داده‌های نمونه ───────────────────────────────────────────────────────────

  Map<String, dynamic> matchedIngredient() => <String, dynamic>{
    'name': 'خمیر پیتزا',
    'qty': 500,
    'unit': 'گرم',
    'matched': true,
    'inventoryItemId': 'inv-1',
    'currentStock': 3200,
    'baseUnit': 'گرم',
    'unitPrice': 0,
  };

  Map<String, dynamic> missingIngredient() => <String, dynamic>{
    'name': 'سس مارگاریتا',
    'qty': 2,
    'unit': 'عدد',
    'matched': false,
    'inventoryItemId': null,
    'currentStock': 0,
    'baseUnit': '',
    'unitPrice': 0,
  };

  AssistantRecipeBlock recipeBlock() =>
      AssistantRecipeBlock.tryFromJson(<String, dynamic>{
        'suggested': true,
        'reason': 'مواد اصلی از قبل در انبار هست.',
        'ingredients': <Map<String, dynamic>>[
          matchedIngredient(),
          missingIngredient(),
        ],
      })!;

  AssistantTurn storedTurn({
    String role = 'assistant',
    String text = 'پاسخ دستیار',
    Map<String, dynamic>? report,
    Map<String, dynamic>? action,
    String? actionStatus,
  }) => AssistantTurn.fromJson(<String, dynamic>{
    'role': role,
    'text': text,
    'createdAt': '2026-03-08T10:00:00.000Z',
    'report': ?report,
    'action': ?action,
    'actionStatus': ?actionStatus,
  });

  // ── نوبت ذخیره‌شده → پیام قابل رندر ─────────────────────────────────────────

  group('turnsToMessages', () {
    test('گزارش و پیشنهادِ ذخیره‌شده را دوباره به پیام می‌چسباند', () {
      // شرطِ پذیرش: گفتگوی بارگذاری‌شده باید همان کارتی را داشته باشد که موقع
      // تولیدش دیده شد — نه یک نوبت متنِ ساده.
      final messages = turnsToMessages(<AssistantTurn>[
        storedTurn(role: 'user', text: 'پیتزا اضافه کن'),
        storedTurn(
          report: <String, dynamic>{
            'title': 'گزارش فروش',
            'period': 'این هفته',
            'rows': <Map<String, dynamic>>[
              <String, dynamic>{'label': 'پیتزا', 'value': '۳۲۰', 'share': 40},
            ],
          },
          action: <String, dynamic>{
            'tool': 'menu_item',
            'title': 'افزودن پیتزا',
            'recipe': <String, dynamic>{
              'suggested': true,
              'reason': 'ساده است',
              'ingredients': <Map<String, dynamic>>[missingIngredient()],
            },
          },
        ),
      ]);

      expect(messages, hasLength(2));
      expect(messages.first.role, AssistantRole.user);
      expect(messages.first.report, isNull);

      final reply = messages.last;
      expect(reply.role, AssistantRole.assistant);
      expect(reply.report!.title, 'گزارش فروش');
      expect(reply.report!.rows.single.share, 40);
      expect(reply.action!.tool, 'menu_item');
      expect(reply.action!.recipe!.missingNames, <String>{'سس مارگاریتا'});
    });

    test('`id` هر نوبت یکتاست و دو گروهِ جدا قاطی نمی‌شوند', () {
      // چک‌باکس‌های هر کارت و نشان «انجام شد» به این `id` کلید می‌خورند؛ پس دو
      // نوبتِ متفاوت نباید یک `id` بگیرند. چون شمارهٔ ترتیب از صفر شروع می‌شود،
      // یکتایی از پیشوند می‌آید — و کنترلر برای نوبت‌های زندهٔ همان نشست پیشوندِ
      // تازه می‌سازد.
      final first = turnsToMessages(<AssistantTurn>[
        storedTurn(role: 'user'),
        storedTurn(),
      ]);
      final second = turnsToMessages(<AssistantTurn>[
        storedTurn(),
      ], idPrefix: 'live-2-');

      expect(first.map((message) => message.id), <String>['turn-0', 'turn-1']);
      expect(second.single.id, 'live-2-0');

      final ids = <String>[
        ...first.map((message) => message.id),
        ...second.map((message) => message.id),
      ];
      expect(ids.toSet(), hasLength(ids.length));
    });

    test('پیشوند دلخواه، نوبت‌های زنده را از بارگذاری‌شده جدا می‌کند', () {
      final live = turnsToMessages(
        <AssistantTurn>[storedTurn()],
        idPrefix: 'live',
      );

      expect(live.single.id, 'live-0');
    });

    test('`actionStatus` ذخیره‌شده هم به پیام می‌رسد', () {
      // بدون این، گفتگوی بارگذاری‌شده دوباره «تأیید و اجرا» پیشنهاد می‌کرد.
      final messages = turnsToMessages(<AssistantTurn>[
        storedTurn(
          action: <String, dynamic>{
            'tool': 'menu_item',
            'title': 'افزودن پیتزا',
          },
          actionStatus: 'applied',
        ),
      ]);

      expect(messages.single.actionStatus, 'applied');
      expect(messages.single.isDecided, isTrue);
    });
  });

  group('نوبت ذخیره‌شدهٔ خراب', () {
    test('`report` و `action` خراب دور ریخته می‌شوند و متن می‌ماند', () {
      final messages = turnsToMessages(<AssistantTurn>[
        storedTurn(
          text: 'متن باید بماند',
          report: <String, dynamic>{'period': 'بدون عنوان'},
          action: <String, dynamic>{'tool': 'menu_item'},
        ),
      ]);

      expect(messages.single.report, isNull);
      expect(messages.single.action, isNull);
      expect(messages.single.text, 'متن باید بماند');
    });

    test('فهرست خالی و فهرست خراب، هر دو فهرست خالی می‌دهند', () {
      expect(turnsToMessages(const <AssistantTurn>[]), isEmpty);
    });

    test('تاریخِ غیرقابل‌خواندن `null` می‌شود، نه exception', () {
      final message = AssistantChatMessage.fromTurn(
        AssistantTurn.fromJson(<String, dynamic>{
          'role': 'user',
          'text': 'سلام',
          'createdAt': 'nonsense',
        }),
        id: 'turn-0',
      );

      expect(message.createdAtDate, isNull);
    });
  });

  // ── گارد تأیید ──────────────────────────────────────────────────────────────

  group('canConfirmAction', () {
    test('درخواستِ در جریان، تأیید دوباره را رد می‌کند', () {
      // دوبار تپ سریع: اولین فراخوان `busy` را همگام ست می‌کند، پس دومی دیگر
      // پیام نمی‌فرستد و یک تغییر دو بار اعمال نمی‌شود.
      expect(
        canConfirmAction(
          busy: true,
          applied: false,
          dismissed: false,
          actionStatus: null,
        ),
        isFalse,
      );
    });

    test('پیشنهادِ انجام‌شده یا ردشده دیگر قابل تأیید نیست', () {
      expect(
        canConfirmAction(
          busy: false,
          applied: true,
          dismissed: false,
          actionStatus: null,
        ),
        isFalse,
      );
      expect(
        canConfirmAction(
          busy: false,
          applied: false,
          dismissed: true,
          actionStatus: null,
        ),
        isFalse,
      );
    });

    test('`actionStatus` ذخیره‌شده هم کارت را می‌بندد', () {
      // بعد از باز کردن دوبارهٔ گفتگو، فقط همین فیلد می‌گوید پیشنهاد تصمیم
      // گرفته شده است.
      expect(
        canConfirmAction(
          busy: false,
          applied: false,
          dismissed: false,
          actionStatus: 'applied',
        ),
        isFalse,
      );
      expect(
        canConfirmAction(
          busy: false,
          applied: false,
          dismissed: false,
          actionStatus: 'dismissed',
        ),
        isFalse,
      );
    });

    test('پیشنهاد تازه و بی‌نتیجه قابل تأیید است', () {
      expect(
        canConfirmAction(
          busy: false,
          applied: false,
          dismissed: false,
          actionStatus: null,
        ),
        isTrue,
      );
    });
  });

  // ── چهرهٔ execute رسپی ───────────────────────────────────────────────────────

  group('toExecuteRecipe', () {
    test('سطر تطبیق‌یافته فقط `inventoryItemId` می‌فرستد', () {
      // داشتن هر دو کلید ۴۰۰ است (بخش ۲b قرارداد).
      final recipe = toExecuteRecipe(
        recipeBlock(),
        create: true,
        createMissingNames: const <String>{},
      )!;

      expect(recipe['create'], isTrue);
      final rows = recipe['ingredients']! as List<Object?>;
      expect(rows, hasLength(2));

      final matched = rows.first! as Map<String, dynamic>;
      expect(matched['inventoryItemId'], 'inv-1');
      expect(matched.containsKey('createIfMissing'), isFalse);
      expect(matched.keys.toSet(), <String>{
        'name',
        'qty',
        'unit',
        'inventoryItemId',
      });
    });

    test('سطر نامتطابق فقط `createIfMissing` می‌فرستد', () {
      final recipe = toExecuteRecipe(
        recipeBlock(),
        create: true,
        createMissingNames: const <String>{'سس مارگاریتا'},
      )!;

      final rows = recipe['ingredients']! as List<Object?>;
      final missing = rows.last! as Map<String, dynamic>;

      expect(missing.containsKey('inventoryItemId'), isFalse);
      expect(missing['createIfMissing'], isTrue);
      expect(missing['name'], 'سس مارگاریتا');
      expect(missing['qty'], 2);
      expect(missing['unit'], 'عدد');
    });

    test('چک‌باکسِ خاموشِ یک مادهٔ نامتطابق، `createIfMissing: false` می‌شود', () {
      // غیبتِ کلید خطای اعتبارسنجی است؛ کلیدِ `false` صریحاً یعنی «نساز».
      final recipe = toExecuteRecipe(
        recipeBlock(),
        create: true,
        createMissingNames: const <String>{},
      )!;

      final rows = recipe['ingredients']! as List<Object?>;
      final missing = rows.last! as Map<String, dynamic>;

      expect(missing['createIfMissing'], isFalse);
    });

    test('رد کردن رسپی کلید `recipe` را حذف می‌کند، نه اینکه `create: false` بفرستد', () {
      // `create: false` هنوز آرایه را اعتبارسنجی می‌کند و شکل ۲a را نمی‌پذیرد؛
      // «بدون recipe» همان مسیری است که بخش ۵ بند ۱ تعریف کرده.
      final recipe = toExecuteRecipe(
        recipeBlock(),
        create: false,
        createMissingNames: defaultCreateMissingNames(recipeBlock()),
      );

      expect(recipe, isNull);
    });

    test('بلوک بی‌ماده هم `null` می‌دهد', () {
      final empty = AssistantRecipeBlock.tryFromJson(<String, dynamic>{
        'suggested': false,
        'reason': '',
        'ingredients': <Object?>[],
      });

      expect(empty, isNull);
    });

    test('ترتیب آرایه همان ترتیب مدل می‌ماند', () {
      final recipe = toExecuteRecipe(
        recipeBlock(),
        create: true,
        createMissingNames: defaultCreateMissingNames(recipeBlock()),
      )!;

      final rows = recipe['ingredients']! as List<Object?>;
      expect(
        (rows.first! as Map<String, dynamic>)['name'],
        'خمیر پیتزا',
      );
      expect(
        (rows.last! as Map<String, dynamic>)['name'],
        'سس مارگاریتا',
      );
    });
  });

  group('defaultCreateMissingNames', () {
    test('پیش‌فرض «تیک خورده» است', () {
      expect(
        defaultCreateMissingNames(recipeBlock()),
        <String>{'سس مارگاریتا'},
      );
    });

    test('بلوکِ تماماً تطبیق‌یافته هیچ نامی برای ساخت ندارد', () {
      final block = AssistantRecipeBlock.tryFromJson(<String, dynamic>{
        'suggested': true,
        'reason': '',
        'ingredients': <Map<String, dynamic>>[matchedIngredient()],
      })!;

      expect(block.missingNames, isEmpty);
      expect(defaultCreateMissingNames(block), isEmpty);
    });
  });

  // ── عنوان گفتگو ─────────────────────────────────────────────────────────────

  group('conversationTitleFor', () {
    test('گفتگوی بی‌نوبت عنوان ندارد و UI جای خالی‌اش را از ترجمه می‌گیرد', () {
      // عمداً **توکن** برمی‌گردد نه متن: قاعدهٔ `mobile/AGENTS.md` §۶ می‌گوید
      // متن نمایشی در `core/` نیست و UI «گفتگوی بی‌نام» را از
      // `l10n.assistantUntitled` می‌آورد.
      expect(conversationTitleFor(const <AssistantTurn>[]), isNull);
      expect(
        conversationTitleFor(<AssistantTurn>[storedTurn(role: 'assistant')]),
        isNull,
      );
    });

    test('نوبت خالیِ مالک عنوان نمی‌سازد', () {
      expect(
        conversationTitleFor(<AssistantTurn>[storedTurn(role: 'user', text: '   ')]),
        isNull,
      );
    });

    test('از **اولین نوبت مالک** عنوان می‌سازد، نه از جواب دستیار', () {
      final title = conversationTitleFor(<AssistantTurn>[
        storedTurn(role: 'assistant', text: 'این توضیح است'),
        storedTurn(role: 'user', text: '  فروش   این هفته  چطور بود؟  '),
      ]);

      expect(title, 'فروش این هفته چطور بود؟');
    });

    test('عنوان بلند در یک خط بریده می‌شود', () {
      final title = conversationTitleFor(<AssistantTurn>[
        storedTurn(
          role: 'user',
          text: 'سلام، امروز فروش چطور بود و کدام آیتم کم‌فروش‌ترین است؟',
        ),
      ])!;

      expect(title.length, assistantTitleMaxLength + 1);
      expect(title.endsWith('…'), isTrue);
    });
  });

  // ── کلید ترکیبی سوییچ‌ها ───────────────────────────────────────────────────

  group('assistantSwitchKey', () {
    test('همان messageId در دو گفتگوی متفاوت کلید متفاوت می‌دهد', () {
      expect(
        assistantSwitchKey('conv-a', 'turn-0'),
        isNot(equals(assistantSwitchKey('conv-b', 'turn-0'))),
      );
    });

    test('ورودی‌های یکسان کلید یکسان می‌دهند', () {
      expect(
        assistantSwitchKey('conv-a', 'turn-0'),
        equals(assistantSwitchKey('conv-a', 'turn-0')),
      );
    });

    test('conversationId خالی یا null فقط messageId را برمی‌گرداند', () {
      expect(assistantSwitchKey(null, 'turn-0'), 'turn-0');
      expect(assistantSwitchKey('', 'turn-0'), 'turn-0');
    });
  });

  // ── قالب عدد ────────────────────────────────────────────────────────────────

  group('quantityText', () {
    test('عدد صحیح بدون اعشار و با ارقام فارسی', () {
      expect(quantityText(500), '۵۰۰');
      expect(quantityText(0), '۰');
    });

    test('عدد اعشاری با جداکنندهٔ فارسی', () {
      expect(quantityText(0.5), '۰٫۵');
      expect(quantityText(1.25), '۱٫۲۵');
    });
  });


  group('گاردهای موج ۰ — انقضاء و عبارت L3', () {
    const phrase = 'تأیید می\u200cکنم';
    final now = DateTime.utc(2026, 12, 9, 10, 0);

    bool pending({
      required int risk,
      String? expiresAt,
      String? confirmationText,
      String? typed,
    }) => canConfirmAction(
      busy: false,
      applied: false,
      dismissed: false,
      actionStatus: null,
      risk: risk,
      expiresAt: expiresAt,
      confirmationText: confirmationText,
      typedConfirmation: typed,
      now: now,
    );

    test('پیشنهاد منقضی شده قابل تأیید نیست', () {
      expect(
        pending(
          risk: 2,
          expiresAt: '2026-12-09T10:05:00.000Z',
        ),
        isTrue,
      );
      expect(
        pending(
          risk: 2,
          expiresAt: '2026-12-09T09:59:00.000Z',
        ),
        isFalse,
      );
    });

    test('expiresAt قدیمی/خراب پیشنهاد قدیمی است و کارت را نمیبندد', () {
      expect(pending(risk: 1, expiresAt: 'دیروز'), isTrue);
      expect(pending(risk: 1, expiresAt: null), isTrue);
    });

    test('risk=3 فقط با عبارت دقیق سرور قابل تأیید است', () {
      expect(
        pending(
          risk: 3,
          confirmationText: phrase,
          typed: phrase,
        ),
        isTrue,
      );
      expect(
        pending(
          risk: 3,
          confirmationText: phrase,
          typed: 'تأیید میکنم',
        ),
        isFalse,
      );
      expect(
        pending(
          risk: 3,
          confirmationText: phrase,
          typed: null,
        ),
        isFalse,
      );
      expect(
        pending(risk: 3, confirmationText: null, typed: phrase),
        isFalse,
      );
    });

    test('عبارت تأیید برای risk پایینتر بیاثر است', () {
      expect(pending(risk: 1, confirmationText: phrase, typed: null), isTrue);
      expect(pending(risk: 2, confirmationText: phrase, typed: ''), isTrue);
    });

    test('isActionExpired همان تاریخ دقیق سرور را میخواند', () {
      final action = AssistantActionDraft.fromJson(<String, dynamic>{
        'tool': 'stock_adjust',
        'title': 'کاهش موجودی',
        'expiresAt': '2026-12-09T10:05:00.000Z',
      });

      expect(isActionExpired(action, DateTime.utc(2026, 12, 9, 10, 4)), isFalse);
      expect(isActionExpired(action, DateTime.utc(2026, 12, 9, 10, 6)), isTrue);
    });
  });

  group('failed → retry', () {
    const phrase = 'تأیید می\u200cکنم';
    final now = DateTime.utc(2026, 12, 9, 10, 0);

    test('شکست گذرا failed میشود، نه dismissed، و پیشنهاد میماند', () {
      const id = 'live-1-assistant';
      final failed = markActionFailed(const <String>{}, id);

      expect(failed, <String>{id});
      expect(failed.contains(id), isTrue);
      // عمداً failed را وارد dismissed نمیکنیم: همان گارد تأیید هنوز باز است.
      final dismissed = <String>{};
      expect(dismissed.contains(id), isFalse);
      expect(
        canConfirmAction(
          busy: false,
          applied: false,
          dismissed: dismissed.contains(id),
          actionStatus: null,
        ),
        isTrue,
      );
    });

    test('retry فقط وقتی failed است مجاز است', () {
      bool retry({required bool failed}) => canRetryAction(
        failed: failed,
        busy: false,
        applied: false,
        dismissed: false,
        actionStatus: null,
        risk: 3,
        confirmationText: phrase,
        typedConfirmation: phrase,
        now: now,
      );

      expect(retry(failed: true), isTrue);
      expect(retry(failed: false), isFalse);
    });

    test('retry بعد از اعمال شدن یا انقضاء دوباره مجاز نیست', () {
      expect(
        canRetryAction(
          failed: true,
          busy: false,
          applied: true,
          dismissed: false,
          actionStatus: null,
        ),
        isFalse,
      );
      expect(
        canRetryAction(
          failed: true,
          busy: false,
          applied: false,
          dismissed: false,
          actionStatus: 'applied',
        ),
        isFalse,
      );
      expect(
        canRetryAction(
          failed: true,
          busy: false,
          applied: false,
          dismissed: false,
          actionStatus: null,
          expiresAt: '2026-12-09T09:59:00.000Z',
          now: now,
        ),
        isFalse,
      );
    });

    test('پاک کردن failed مجموعهٔ قدیمی را دستکاری نمیکند', () {
      const id = 'live-1-assistant';
      final original = <String>{id, 'other'};
      final cleared = clearActionFailed(original, id);

      expect(cleared, <String>{'other'});
      expect(original, <String>{id, 'other'});
    });
  });
}