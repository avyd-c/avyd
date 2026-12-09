import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/assistant/assistant_bodies.dart';
import 'package:avyd_mobile/core/assistant/assistant_models.dart';

void main() {
  // عبارت دقیق سرور (`ASSISTANT_CONFIRMATION_TEXT` در assistant-tools.ts):
  // «تأیید می\u200cکنم» — فاصلهٔ میان « می» و «کنم» ZWNJ است، نه فاصله.
  const phrase = 'تأیید می\u200cکنم';

  AssistantActionDraft draft({
    int risk = 2,
    String? actionId = 'act-1',
    String? confirmationText,
  }) => AssistantActionDraft(
    tool: 'stock_adjust',
    title: 'کاهش موجودی',
    description: '',
    changes: const <AssistantActionChange>[],
    args: <String, dynamic>{'delta': -2},
    actionId: actionId,
    risk: risk,
    confirmationText: confirmationText,
  );

  group('buildMessageBody', () {
    test('متن trim شده و conversationId وقتی هست فرستاده میشود', () {
      final body = buildMessageBody('  فروش این هفته چطور بود؟  ', 'conv-1');

      expect(body, <String, dynamic>{
        'prompt': 'فروش این هفته چطور بود؟',
        'conversationId': 'conv-1',
      });
      expect(body.keys.toSet(), <String>{'prompt', 'conversationId'});
    });

    test('نبود conversationId کلید آن را حذف میکند، نه اینکه null بفرستد', () {
      // سرور DTO را با forbidNonWhitelisted میخواند و conversationId: null هم
      // نوع غلط است. کلید باید اصلاً نباشد تا سرور گفتگوی تازه باز کند.
      expect(
        buildMessageBody('سلام', null).keys.toSet(),
        <String>{'prompt'},
      );
      expect(
        buildMessageBody('سلام', '').keys.toSet(),
        <String>{'prompt'},
      );
    });
  });

  group('buildExecuteBody', () {
    test('پیشنهاد risk=2 دقیقاً پنج کلید مجاز را میفرستد', () {
      final args = <String, dynamic>{'delta': -2};
      final body = buildExecuteBody(draft(), args, 'conv-1');

      expect(body.keys.toSet(), <String>{
        'tool',
        'args',
        'confirmation',
        'conversationId',
        'actionId',
      });
      expect(body['confirmation'], isTrue);
      expect(body['actionId'], 'act-1');
      expect(body['args'], same(args));
      expect(body.containsKey('confirmationText'), isFalse);
    });

    test('متن تأیید حتی اگر پس داده شود، برای risk!=3 فرستاده نمیشود', () {
      final body = buildExecuteBody(draft(risk: 2), const <String, dynamic>{}, 'conv-1', phrase);

      expect(body.containsKey('confirmationText'), isFalse);
    });

    test('risk=3 فقط با عبارت دقیق کاربر، confirmationText میفرستد', () {
      final body = buildExecuteBody(
        draft(risk: 3, confirmationText: phrase),
        <String, dynamic>{'delta': -2},
        'conv-1',
        phrase,
      );

      expect(body.keys.toSet(), <String>{
        'tool',
        'args',
        'confirmation',
        'conversationId',
        'actionId',
        'confirmationText',
      });
      expect(body['confirmationText'], phrase);
    });

    test('risk=3 بدون تایپ کاربر confirmationText ندارد', () {
      final body = buildExecuteBody(
        draft(risk: 3, confirmationText: phrase),
        const <String, dynamic>{},
        'conv-1',
      );

      expect(body.containsKey('confirmationText'), isFalse);
    });

    test('پیشنهاد قدیمی نه actionId دارد نه conversationId وقتی باز نشده', () {
      final body = buildExecuteBody(
        draft(actionId: null),
        const <String, dynamic>{},
        null,
      );

      expect(body.keys.toSet(), <String>{'tool', 'args', 'confirmation'});
    });

    test('retry همان actionId و همان args را عیناً پس میفرستد', () {
      final action = draft(risk: 3, confirmationText: phrase);
      final args = <String, dynamic>{'delta': -2};
      final first = buildExecuteBody(action, args, 'conv-1', phrase);
      final retry = buildExecuteBody(action, args, 'conv-1', phrase);

      expect(retry, equals(first));
      expect(retry['actionId'], first['actionId']);
      expect(retry['args'], same(first['args']));
    });
  });
}
