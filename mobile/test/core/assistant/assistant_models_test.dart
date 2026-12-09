import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/assistant/assistant_models.dart';

void main() {
  // ── داده‌های نمونه ───────────────────────────────────────────────────────────
  //
  // همه از `docs/05-api/assistant-tools.md` §۶ و §۳: `report` و `action` روی سیم
  // **JSON ناشناخته**‌اند، پس تست‌های این فایل عمداً شکل‌های خراب را هم می‌آزمایند.

  Map<String, dynamic> sampleReport() => <String, dynamic>{
    'title': 'گزارش فروش هفت روز گذشته',
    'period': '۱ تا ۷ خرداد',
    'metrics': <Map<String, dynamic>>[
      <String, dynamic>{
        'label': 'فروش کل',
        'value': '۱٬۲۵۰٬۰۰۰',
        'delta': '+۱۲٪',
        'tone': 'up',
      },
      <String, dynamic>{'label': 'تعداد سفارش', 'value': '۸۴'},
    ],
    'rows': <Map<String, dynamic>>[
      <String, dynamic>{
        'label': 'پیتزا',
        'value': '۳۲۰٬۰۰۰',
        'share': 42.5,
      },
    ],
    'footer': 'منبع: سفارش‌های پرداخت‌شده',
  };

  Map<String, dynamic> sampleRecipe() => <String, dynamic>{
    'suggested': true,
    'reason': 'ساده است و بیشتر موادش از قبل در انبار هست.',
    'ingredients': <Map<String, dynamic>>[
      <String, dynamic>{
        'name': 'خمیر پیتزا',
        'qty': 500,
        'unit': 'گرم',
        'matched': true,
        'inventoryItemId': 'inv-1',
        'currentStock': 3200,
        'baseUnit': 'گرم',
        'unitPrice': 0,
      },
      <String, dynamic>{
        'name': 'سس مارگاریتا',
        'qty': 2,
        'unit': 'عدد',
        'matched': false,
        'inventoryItemId': null,
        'currentStock': 0,
        'baseUnit': '',
        'unitPrice': 0,
      },
    ],
  };

  Map<String, dynamic> sampleAction() => <String, dynamic>{
    'tool': 'menu_item',
    'title': 'افزودن پیتزا مارگاریتا به منو',
    'description': 'آیتم تازه با دسترسی رستوران',
    'changes': <Map<String, dynamic>>[
      <String, dynamic>{'label': 'نام', 'from': '—', 'to': 'پیتزا مارگاریتا'},
      <String, dynamic>{'label': 'رسپی', 'to': 'ایجاد می‌شود'},
    ],
    'args': <String, dynamic>{
      'name': 'پیتزا مارگاریتا',
      'recipe': <String, dynamic>{
        'suggested': true,
        'reason': 'ساده است',
        'ingredients': <Map<String, dynamic>>[
          <String, dynamic>{'name': 'خمیر', 'qty': 500, 'unit': 'گرم'},
        ],
      },
    },
    'recipe': sampleRecipe(),
  };

  Map<String, dynamic> sampleTurnJson({
    Map<String, dynamic>? report,
    Map<String, dynamic>? action,
    String? actionStatus,
  }) => <String, dynamic>{
    'role': 'assistant',
    'text': 'فروش هفت روز گذشته ۲۴٪ رشد داشته است.',
    'createdAt': '2026-03-08T10:00:00.000Z',
    'report': ?report,
    'action': ?action,
    'actionStatus': ?actionStatus,
  };

  // ── نقش و رنگ‌مایه ───────────────────────────────────────────────────────────

  group('AssistantRole', () {
    test('نام‌های روی سیم را می‌شناسد و ناشناخته را «unknown» می‌گیرد', () {
      expect(AssistantRole.fromWire('user'), AssistantRole.user);
      expect(AssistantRole.fromWire('assistant'), AssistantRole.assistant);
      expect(AssistantRole.fromWire('system'), AssistantRole.unknown);
      expect(AssistantRole.fromWire(null), AssistantRole.unknown);
    });
  });

  group('AssistantReportTone', () {
    test('ناشناخته «بی‌رنگ» می‌ماند، نه اینکه حدس بزند', () {
      expect(AssistantReportTone.fromWire('up'), AssistantReportTone.up);
      expect(AssistantReportTone.fromWire('down'), AssistantReportTone.down);
      expect(AssistantReportTone.fromWire('flat'), AssistantReportTone.flat);
      expect(AssistantReportTone.fromWire('sideways'), isNull);
      expect(AssistantReportTone.fromWire(null), isNull);
    });
  });

  // ── نوبت گفتگو ──────────────────────────────────────────────────────────────

  group('AssistantTurn.fromJson', () {
    test('نوبت سالم را کامل می‌خواند، با گزارش و پیشنهاد', () {
      final turn = AssistantTurn.fromJson(
        sampleTurnJson(report: sampleReport(), action: sampleAction()),
      );

      expect(turn.role, AssistantRole.assistant);
      expect(turn.text, 'فروش هفت روز گذشته ۲۴٪ رشد داشته است.');
      expect(turn.createdAtDate, DateTime.parse('2026-03-08T10:00:00.000Z'));
      expect(turn.report, isNotNull);
      expect(turn.action, isNotNull);
      expect(turn.action!.tool, 'menu_item');
      expect(turn.isDecided, isFalse);
    });

    test('نوبت بدون گزارش و بدون پیشنهاد هم می‌خواند و throw نمی‌کند', () {
      final turn = AssistantTurn.fromJson(sampleTurnJson());

      expect(turn.report, isNull);
      expect(turn.action, isNull);
      expect(turn.actionStatus, isNull);
      expect(turn.text, isNotEmpty);
    });

    test('نقش ناشناخته متن را دور نمی‌ریزد', () {
      final turn = AssistantTurn.fromJson(<String, dynamic>{
        'role': 'tool',
        'text': 'متن دست‌نخورده',
        'createdAt': '2026-03-08T10:00:00.000Z',
      });

      expect(turn.role, AssistantRole.unknown);
      expect(turn.text, 'متن دست‌نخورده');
    });

    test('تاریخِ خراب `null` می‌شود، exception نه', () {
      final turn = AssistantTurn.fromJson(<String, dynamic>{
        'role': 'user',
        'text': 'سلام',
        'createdAt': 'دیروز',
      });

      expect(turn.createdAtDate, isNull);
      expect(turn.createdAt, 'دیروز');
    });
  });

  // ── کارت تأیید ──────────────────────────────────────────────────────────────

  group('AssistantActionDraft', () {
    test('پیشنهاد سالم با تغییرات و بلوک رسپی خوانده می‌شود', () {
      final action = AssistantActionDraft.fromJson(sampleAction());

      expect(action.tool, 'menu_item');
      expect(action.title, 'افزودن پیتزا مارگاریتا به منو');
      expect(action.changes, hasLength(2));
      expect(action.changes.first.from, '—');
      // سطر «رسپی» `from` ندارد؛ «قبل» برای رسپی وجود ندارد (بخش ۳ قرارداد).
      expect(action.changes.last.from, isNull);
      expect(action.changes.last.to, 'ایجاد می‌شود');
      expect(action.recipe, isNotNull);
      expect(action.recipe!.suggested, isTrue);
      expect(action.recipe!.ingredients, hasLength(2));
    });

    test('`args` عیناً می‌ماند — دستور نیست، فقط آرگومان propose', () {
      final action = AssistantActionDraft.fromJson(sampleAction());

      expect(action.args['name'], 'پیتزا مارگاریتا');
      expect(action.args.containsKey('recipe'), isTrue);
    });

    test('`actionId` سرور خوانده و نگه داشته می‌شود', () {
      // کلید idempotency تأیید؛ بدون آن اپ می‌تواند همان پیشنهاد را دو بار
      // اجرا کند.
      final action = AssistantActionDraft.fromJson(<String, dynamic>{
        'tool': 'price_update',
        'title': 'تغییر قیمت',
        'actionId': 'act-1',
      });

      expect(action.actionId, 'act-1');
    });

    test('پیشنهاد بدون `actionId` هم خوانده می‌شود', () {
      // پیشنهادهای ذخیره‌شده قبل از این تغییر کلید را ندارند و از مسیر قدیمی
      // یک بار اجرا می‌شوند.
      final action = AssistantActionDraft.fromJson(<String, dynamic>{
        'tool': 'price_update',
        'title': 'تغییر قیمت',
      });

      expect(action.actionId, isNull);
    });

    test('رشتهٔ خالی `actionId` یعنی «ندارد»', () {
      final action = AssistantActionDraft.fromJson(<String, dynamic>{
        'tool': 'price_update',
        'title': 'تغییر قیمت',
        'actionId': '',
      });

      expect(action.actionId, isNull);
    });

    test('بدون `tool` یا `title` پیشنهاد نیست و دور ریخته می‌شود', () {
      expect(
        AssistantActionDraft.tryFromJson(<String, dynamic>{'title': 'بدون ابزار'}),
        isNull,
      );
      expect(
        AssistantActionDraft.tryFromJson(<String, dynamic>{'tool': 'menu_item'}),
        isNull,
      );
      expect(
        AssistantActionDraft.tryFromJson(<String, dynamic>{'tool': '', 'title': ''}),
        isNull,
      );
    });

    test('بدون `changes` و بدون `args` هم قابل خواندن است', () {
      final action = AssistantActionDraft.fromJson(<String, dynamic>{
        'tool': 'price_update',
        'title': 'تغییر قیمت',
      });

      expect(action.changes, isEmpty);
      expect(action.args, isEmpty);
      expect(action.recipe, isNull);
    });
  });

  group('بلوک رسپی حل‌شده', () {
    test('سطر تطبیق‌یافته و نامتطابق را از هم جدا می‌کند', () {
      final block = AssistantRecipeBlock.tryFromJson(sampleRecipe())!;

      final matched = block.ingredients.first;
      expect(matched.name, 'خمیر پیتزا');
      expect(matched.matched, isTrue);
      expect(matched.inventoryItemId, 'inv-1');
      expect(matched.currentStock, 3200);
      expect(matched.baseUnit, 'گرم');

      final missing = block.ingredients.last;
      expect(missing.matched, isFalse);
      expect(block.missingNames, <String>{'سس مارگاریتا'});
    });

    test('`inventoryItemId: null` یعنی null، نه رشتهٔ خالی', () {
      final ingredient = AssistantRecipeIngredient.fromJson(<String, dynamic>{
        'name': 'سس مارگاریتا',
        'qty': 2,
        'unit': 'عدد',
        'matched': false,
        'inventoryItemId': null,
        'currentStock': 0,
        'baseUnit': '',
        'unitPrice': 0,
      });

      expect(ingredient.inventoryItemId, isNull);
      expect(ingredient.matched, isFalse);
    });

    test('رشتهٔ خالی هم مثل حذف‌شده خوانده می‌شود', () {
      final ingredient = AssistantRecipeIngredient.fromJson(<String, dynamic>{
        'name': 'سس',
        'inventoryItemId': '',
        'matched': true,
      });

      expect(ingredient.inventoryItemId, isNull);
    });

    test('«تطبیق داده شده» بدون id بی‌معنااست و نامتطابق می‌شود', () {
      // وگرنه دکمهٔ تأیید چیزی می‌ماند که سرور نمی‌تواند اجرا کند.
      final ingredient = AssistantRecipeIngredient.fromJson(<String, dynamic>{
        'name': 'سس',
        'matched': true,
      });

      expect(ingredient.matched, isFalse);
      expect(ingredient.inventoryItemId, isNull);
    });

    test('بلوک بی‌ماده قابل اجرا نیست و دور ریخته می‌شود', () {
      expect(
        AssistantRecipeBlock.tryFromJson(<String, dynamic>{
          'suggested': true,
          'reason': 'بی‌ماده',
          'ingredients': <Object?>[],
        }),
        isNull,
      );
      expect(
        AssistantRecipeBlock.tryFromJson(<String, dynamic>{
          'suggested': true,
          'reason': 'فقط سطر بی‌نام',
          'ingredients': <Map<String, dynamic>>[<String, dynamic>{'qty': 2}],
        }),
        isNull,
      );
      expect(
        AssistantRecipeBlock.tryFromJson(<String, dynamic>{
          'suggested': true,
          'reason': 'غیر‌شیء',
        }),
        isNull,
      );
    });
  });

  // ── تصمیم‌گرفته‌شده ──────────────────────────────────────────────────────────

  group('actionStatus (بخش ۶ قرارداد)', () {
    test('پیشنهادِ اجراشده بعد از بارگذاری گفتگو «تصمیم‌گرفته‌شده» می‌ماند', () {
      final json = sampleTurnJson(
        action: sampleAction(),
        actionStatus: 'applied',
      );

      final turn = AssistantTurn.fromJson(json);
      expect(turn.actionStatus, 'applied');
      expect(turn.isDecided, isTrue);

      // رفت‌وبرگشت: همان نوبت دوباره از شکلِ روی سیم خوانده می‌شود و هیچ‌چیز
      // (نه `action`، نه `actionStatus`، نه تطبیق ماده‌ها) در این راه گم نمی‌شود.
      final wire = <String, dynamic>{
        'role': turn.role.name,
        'text': turn.text,
        'createdAt': turn.createdAt,
        'actionStatus': turn.actionStatus,
        'action': <String, dynamic>{
          'tool': turn.action!.tool,
          'title': turn.action!.title,
          'recipe': <String, dynamic>{
            'suggested': turn.action!.recipe!.suggested,
            'reason': turn.action!.recipe!.reason,
            'ingredients': <Map<String, dynamic>>[
              for (final ingredient in turn.action!.recipe!.ingredients)
                <String, dynamic>{
                  'name': ingredient.name,
                  'qty': ingredient.qty,
                  'unit': ingredient.unit,
                  'matched': ingredient.matched,
                  'inventoryItemId': ingredient.inventoryItemId,
                  'currentStock': ingredient.currentStock,
                  'baseUnit': ingredient.baseUnit,
                },
            ],
          },
        },
      };

      final again = AssistantTurn.fromJson(wire);
      expect(again.isDecided, isTrue);
      expect(again.actionStatus, 'applied');
      expect(again.action!.recipe!.missingNames, <String>{'سس مارگاریتا'});
    });

    test('`dismissed` هم تصمیم‌گرفته‌شده است', () {
      final turn = AssistantTurn.fromJson(
        sampleTurnJson(action: sampleAction(), actionStatus: 'dismissed'),
      );

      expect(turn.isDecided, isTrue);
    });

    test('پیشنهادِ بی‌نتیجه «تصمیم‌گرفته‌شده» نیست', () {
      // غیبتِ کلید = بلاتکلیف؛ سرور عمداً هنوز `actionStatus` را نمی‌نویسد.
      final turn = AssistantTurn.fromJson(sampleTurnJson(action: sampleAction()));

      expect(turn.actionStatus, isNull);
      expect(turn.isDecided, isFalse);
    });

    test('رشتهٔ خالی یعنی «هنوز بی‌نتیجه»، نه «تصمیم گرفته شده»', () {
      final turn = AssistantTurn.fromJson(
        sampleTurnJson(action: sampleAction(), actionStatus: ''),
      );

      expect(turn.actionStatus, isNull);
      expect(turn.isDecided, isFalse);
    });
  });

  // ── کارت خراب ───────────────────────────────────────────────────────────────

  group('JSON خراب', () {
    test('`action` غیر‌شیء دور ریخته می‌شود ولی متن می‌ماند', () {
      final turn = AssistantTurn.fromJson(<String, dynamic>{
        'role': 'assistant',
        'text': 'متن باید بماند',
        'createdAt': '2026-03-08T10:00:00.000Z',
        'action': 'یک رشته به‌جای پیشنهاد',
      });

      expect(turn.action, isNull);
      expect(turn.text, 'متن باید بماند');
    });

    test('`report` غیر‌شیء یا بی‌عنوان کارت نیست', () {
      expect(
        AssistantTurn.fromJson(<String, dynamic>{
          'text': 'متن',
          'report': 42,
        }).report,
        isNull,
      );
      expect(
        AssistantTurn.fromJson(<String, dynamic>{
          'text': 'متن',
          'report': <String, dynamic>{'period': 'بدون عنوان'},
        }).report,
        isNull,
      );
      expect(
        AssistantTurn.fromJson(<String, dynamic>{
          'text': 'متن',
          'report': null,
        }).report,
        isNull,
      );
    });

    test('فیلدهای با نوع غلط مقدار پیش‌فرض می‌گیرند و throw نمی‌کنند', () {
      final turn = AssistantTurn.fromJson(<String, dynamic>{
        'role': 12,
        'text': <String>['نخستین'],
        'createdAt': 9,
        'report': <String, dynamic>{
          'title': 'گزارش',
          'metrics': 'نه آرایه',
          'rows': <Object?>['نخستین', 2],
        },
      });

      expect(turn.text, isEmpty);
      expect(turn.createdAtDate, isNull);
      expect(turn.report!.metrics, isEmpty);
      expect(turn.report!.rows, isEmpty);
      expect(turn.report!.isEmpty, isTrue);
    });
  });

  // ── کارت گزارش ──────────────────────────────────────────────────────────────

  group('AssistantReport', () {
    test('متریک‌ها، ردیف‌ها و پانوشت را می‌خواند', () {
      final report = AssistantReport.fromJson(sampleReport());

      expect(report.title, 'گزارش فروش هفت روز گذشته');
      expect(report.metrics, hasLength(2));
      expect(report.metrics.first.delta, '+۱۲٪');
      expect(report.metrics.first.tone, AssistantReportTone.up);
      expect(report.metrics.last.tone, isNull);
      expect(report.rows.single.share, 42.5);
      expect(report.rows.single.shareFraction, closeTo(0.425, 1e-9));
      expect(report.footer, 'منبع: سفارش‌های پرداخت‌شده');
      expect(report.isEmpty, isFalse);
    });

    test('گزارش با `rows` خالی ساخته می‌شود و رندر می‌شود', () {
      // کارت بدون ردیف هنوز عنوان و متریک دارد؛ نباید دور ریخته شود.
      final report = AssistantReport.tryFromJson(<String, dynamic>{
        'title': 'وضعیت انبار',
        'period': 'امروز',
        'metrics': <Map<String, dynamic>>[
          <String, dynamic>{'label': 'کم‌موجود', 'value': '۳'},
        ],
        'rows': <Object?>[],
      });

      expect(report, isNotNull);
      expect(report!.rows, isEmpty);
      expect(report.metrics, hasLength(1));
      expect(report.isEmpty, isFalse);
    });

    test('گزارش بی‌عنوان و بی‌عدد کارت نیست', () {
      expect(
        AssistantReport.tryFromJson(<String, dynamic>{
          'title': 'گزارش',
          'metrics': <Object?>[],
          'rows': <Object?>[],
        }),
        isNotNull,
      );
      expect(
        AssistantReport.tryFromJson(<String, dynamic>{'period': 'امروز'}),
        isNull,
      );
      expect(AssistantReport.tryFromJson('گزارش'), isNull);
    });

    test('سهم ردیف همیشه داخل ۰..۱۰۰ می‌ماند', () {
      final report = AssistantReport.fromJson(<String, dynamic>{
        'title': 'سهم‌ها',
        'period': '',
        'rows': <Map<String, dynamic>>[
          <String, dynamic>{'label': 'بیش از حد', 'share': 250},
          <String, dynamic>{'label': 'زیر صفر', 'share': -30},
        ],
      });

      expect(report.rows.first.share, 100);
      expect(report.rows.first.shareFraction, 1);
      expect(report.rows.last.share, 0);
    });
  });

  // ── گفتگو ───────────────────────────────────────────────────────────────────

  group('AssistantConversation', () {
    test('خلاصه و پیام‌ها را با هم می‌خواند و به خلاصه برمی‌گردد', () {
      final conversation = AssistantConversation.fromJson(<String, dynamic>{
        'id': 'conv-1',
        'title': 'فروش این هفته',
        'messageCount': 2,
        'createdAt': '2026-03-08T09:00:00.000Z',
        'updatedAt': '2026-03-08T10:00:00.000Z',
        'messages': <Object?>[
          <String, dynamic>{
            'role': 'user',
            'text': 'فروش این هفته چطور بود؟',
            'createdAt': '2026-03-08T09:59:00.000Z',
          },
          sampleTurnJson(report: sampleReport()),
        ],
      });

      expect(conversation.messages, hasLength(2));
      expect(conversation.messages.first.role, AssistantRole.user);
      expect(conversation.messages.last.report, isNotNull);
      expect(conversation.summary.id, 'conv-1');
      expect(conversation.summary.messageCount, 2);
      // `messageCount` تعداد **نوبت** است، نه رفت‌وبرگشت.
      expect(conversation.summary.messageCount, conversation.messages.length);
    });

    test('عضو غیر‌شیء در `messages` بی‌صدا حذف می‌شود', () {
      final conversation = AssistantConversation.fromJson(<String, dynamic>{
        'id': 'conv-2',
        'title': '',
        'messageCount': 0,
        'createdAt': '',
        'updatedAt': '',
        'messages': <Object?>['یک رشته', 7, null],
      });

      expect(conversation.messages, isEmpty);
      expect(conversation.summary.title, isEmpty);
    });
  });

  group('AssistantConversationSummary', () {
    test('`messageCount` غیرعدد صفر می‌شود، نه exception', () {
      final summary = AssistantConversationSummary.fromJson(<String, dynamic>{
        'id': 'conv-3',
        'messageCount': 'هشتاد و چهار',
      });

      expect(summary.messageCount, 0);
      expect(summary.title, isEmpty);
      expect(summary.createdAtDate, isNull);
    });
  });

  // ── پاسخ‌های مسیرها ─────────────────────────────────────────────────────────

  group('AssistantMessageReply', () {
    test('جواب `/assistant/message` را با گزارش، پیشنهاد و usage می‌خواند', () {
      final reply = AssistantMessageReply.fromJson(<String, dynamic>{
        'conversationId': 'conv-1',
        'text': 'این هم پاسخ',
        'model': 'claude',
        'usage': <String, dynamic>{
          'promptTokens': 120,
          'completionTokens': 45,
          'totalTokens': 165,
        },
      });

      expect(reply.conversationId, 'conv-1');
      expect(reply.model, 'claude');
      expect(reply.usage!.totalTokens, 165);
      expect(reply.report, isNull);
      expect(reply.action, isNull);
    });

    test('`conversationId` غلط‌نوع رشتهٔ خالی می‌شود، نه throw', () {
      // قرارداد آن را **الزامی** می‌کند؛ کلاینت باید نبودنش را ببیند.
      final reply = AssistantMessageReply.fromJson(<String, dynamic>{
        'conversationId': null,
        'text': 'پاسخ',
        'usage': 'نامعتبر',
      });

      expect(reply.conversationId, isEmpty);
      expect(reply.usage, isNull);
    });
  });

  group('AssistantExecuteReply', () {
    test('جواب `/assistant/execute` را می‌خواند', () {
      final reply = AssistantExecuteReply.fromJson(<String, dynamic>{
        'conversationId': 'conv-1',
        'ok': true,
        'message': 'پیشنهاد اجرا شد.',
      });

      expect(reply.ok, isTrue);
      expect(reply.conversationId, 'conv-1');
      expect(reply.message, 'پیشنهاد اجرا شد.');
    });

    test('`ok` غیر‌بولی یعنی شکست', () {
      final reply = AssistantExecuteReply.fromJson(<String, dynamic>{
        'conversationId': 'conv-1',
        'ok': 'true',
      });

      expect(reply.ok, isFalse);
      expect(reply.message, isEmpty);
    });
  });


  group('پیشنهاد موج ۰ — risk / expiresAt / confirmationText', () {
    const phrase = 'تأیید می\u200cکنم';

    test('risk, expiresAt و عبارت تأیید L3 خوانده میشوند', () {
      final action = AssistantActionDraft.fromJson(<String, dynamic>{
        'tool': 'stock_adjust',
        'title': 'کاهش موجودی',
        'risk': 3,
        'expiresAt': '2026-12-09T10:05:00.000Z',
        'confirmationText': phrase,
      });

      expect(action.risk, 3);
      expect(action.needsConfirmationText, isTrue);
      expect(action.expiresAt, '2026-12-09T10:05:00.000Z');
      expect(action.expiresAtDate, DateTime.parse('2026-12-09T10:05:00.000Z'));
      expect(action.confirmationText, phrase);
    });

    test('پیشنهاد قدیمی بدون فیلدهای موج ۰ مثل risk=1 رفتار میکند', () {
      final action = AssistantActionDraft.fromJson(<String, dynamic>{
        'tool': 'price_update',
        'title': 'تغییر قیمت',
      });

      expect(action.risk, 1);
      expect(action.needsConfirmationText, isFalse);
      expect(action.expiresAt, isNull);
      expect(action.expiresAtDate, isNull);
      expect(action.confirmationText, isNull);
    });

    test('risk بیرون بازه کلمپ و نوع غلط پیشفرض میگیرد', () {
      AssistantActionDraft draft(Object? risk) => AssistantActionDraft.fromJson(
        <String, dynamic>{'tool': 't', 'title': 't', 'risk': risk},
      );

      expect(draft(9).risk, 3);
      expect(draft(-2).risk, 1);
      expect(draft('3').risk, 1);
      expect(draft(null).risk, 1);
    });

    test('expiresAt خراب رشته میماند ولی تاریخ آن null است', () {
      final action = AssistantActionDraft.fromJson(<String, dynamic>{
        'tool': 'price_update',
        'title': 'تغییر قیمت',
        'expiresAt': 'دیروز',
        'confirmationText': '',
      });

      expect(action.expiresAt, 'دیروز');
      expect(action.expiresAtDate, isNull);
      expect(action.confirmationText, isNull);
    });
  });

  group('AssistantExecuteReply.replayed', () {
    test('replayed:true از جواب execute خوانده میشود', () {
      final reply = AssistantExecuteReply.fromJson(<String, dynamic>{
        'conversationId': 'conv-1',
        'ok': true,
        'message': 'پیشنهاد اجرا شد.',
        'replayed': true,
      });

      expect(reply.replayed, isTrue);
    });

    test('نبود replayed یعنی اجرای تازه', () {
      final reply = AssistantExecuteReply.fromJson(<String, dynamic>{
        'conversationId': 'conv-1',
        'ok': true,
        'message': 'پیشنهاد اجرا شد.',
      });

      expect(reply.replayed, isFalse);
    });

    test('replayed غیر بولی حقیقی نمیشود', () {
      final reply = AssistantExecuteReply.fromJson(<String, dynamic>{
        'conversationId': 'conv-1',
        'ok': true,
        'replayed': 'true',
      });

      expect(reply.replayed, isFalse);
    });
  });
}