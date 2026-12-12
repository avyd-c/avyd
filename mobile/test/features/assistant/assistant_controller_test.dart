import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/assistant/assistant_models.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:avyd_mobile/features/assistant/assistant_controller.dart';

class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      handler(options);

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(Object? body, int statusCode) => ResponseBody.fromString(
      jsonEncode(body),
      statusCode,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );

Map<String, dynamic> _envelope(Object? data) => <String, dynamic>{
      'success': true,
      'message': 'ok',
      'data': data,
    };

void main() {
  test('send appends an optimistic user turn then the assistant reply', () async {
    final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
      ..httpClientAdapter = _FakeAdapter((options) async {
        if (options.path == Endpoints.assistantConversations &&
            options.method == 'GET') {
          return _json(_envelope(<Object?>[]), 200);
        }
        if (options.path == Endpoints.assistantMessage &&
            options.method == 'POST') {
          return _json(
            _envelope(<String, dynamic>{
              'conversationId': 'conv-1',
              'text': 'پاسخ',
            }),
            200,
          );
        }
        return _json(_envelope(null), 200);
      });
    final client = ApiClient.forTest(dio);
    final container = ProviderContainer.test(
      overrides: [apiClientProvider.overrideWithValue(client)],
    );
    addTearDown(container.dispose);

    await container.read(assistantControllerProvider.future);
    final controller = container.read(assistantControllerProvider.notifier);

    final ok = await controller.send('سؤال؟');

    expect(ok, isTrue);
    final state = container.read(assistantControllerProvider).value!;
    expect(state.messages, hasLength(2));
    expect(state.messages.first.role, AssistantRole.user);
    expect(state.messages.first.text, 'سؤال؟');
    expect(state.messages.last.role, AssistantRole.assistant);
    expect(state.messages.last.text, 'پاسخ');
    expect(state.draft, '');
    expect(state.busy, isFalse);
    expect(state.failure, isNull);
  });

  test('send rolls back the optimistic turn on a receive timeout', () async {
    final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
      ..httpClientAdapter = _FakeAdapter((options) async {
        if (options.path == Endpoints.assistantConversations &&
            options.method == 'GET') {
          return _json(_envelope(<Object?>[]), 200);
        }
        if (options.path == Endpoints.assistantMessage &&
            options.method == 'POST') {
          throw DioException(
            requestOptions: options,
            type: DioExceptionType.receiveTimeout,
          );
        }
        return _json(_envelope(null), 200);
      });
    final client = ApiClient.forTest(dio);
    final container = ProviderContainer.test(
      overrides: [apiClientProvider.overrideWithValue(client)],
    );
    addTearDown(container.dispose);

    await container.read(assistantControllerProvider.future);
    final controller = container.read(assistantControllerProvider.notifier);

    final ok = await controller.send('سؤال؟');

    expect(ok, isFalse);
    final state = container.read(assistantControllerProvider).value!;
    expect(state.messages, isEmpty);
    expect(state.draft, 'سؤال؟');
    expect(state.busy, isFalse);
    expect(state.failure, isNotNull);
    expect(state.failure!.kind, FailureKind.timeout);
  });


  group('assistant execute — parity موج ۰', () {
    const phrase = 'تأیید می\u200cکنم';

    Map<String, dynamic> actionDraftJson() => <String, dynamic>{
      'tool': 'stock_adjust',
      'title': 'کاهش موجودی',
      'risk': 3,
      'actionId': 'act-1',
      'expiresAt': DateTime.now()
          .toUtc()
          .add(const Duration(minutes: 5))
          .toIso8601String(),
      'confirmationText': phrase,
      'args': <String, dynamic>{'delta': -2},
    };

    Future<ProviderContainer> seedContainer({
      required Future<ResponseBody> Function(
        RequestOptions options,
        Map<String, dynamic>? body,
      )
      onExecute,
    }) async {
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter((options) async {
          if (options.path == Endpoints.assistantConversations &&
              options.method == 'GET') {
            return _json(_envelope(<Object?>[]), 200);
          }
          if (options.path == Endpoints.assistantMessage &&
              options.method == 'POST') {
            return _json(_envelope(<String, dynamic>{
              'conversationId': 'conv-1',
              'text': 'پیشنهاد',
              'action': actionDraftJson(),
            }), 200);
          }
          if (options.path == Endpoints.assistantExecute &&
              options.method == 'POST') {
            return onExecute(options, options.data as Map<String, dynamic>?);
          }
          return _json(_envelope(null), 200);
        });
      final client = ApiClient.forTest(dio);
      final container = ProviderContainer.test(
        overrides: [apiClientProvider.overrideWithValue(client)],
      );
      addTearDown(container.dispose);
      await container.read(assistantControllerProvider.future);
      final controller = container.read(assistantControllerProvider.notifier);
      if (!await controller.send('کاهش موجودی')) {
        fail('seeding failed');
      }
      return container;
    }

    test('risk=3 عبارت تأیید را دقیقاً در بدنه میفرستد', () async {
      Map<String, dynamic>? sent;
      final container = await seedContainer(onExecute: (options, body) async {
        sent = body;
        return _json(_envelope(<String, dynamic>{
          'conversationId': 'conv-1',
          'ok': true,
          'message': 'پیشنهاد اجرا شد.',
        }), 200);
      });

      final message = container.read(assistantControllerProvider).value!.messages.last;
      final controller = container.read(assistantControllerProvider.notifier);
      final ok = await controller.confirmAction(
        message.action!,
        create: false,
        createMissingNames: const <String>{},
        messageId: message.id,
        confirmationText: phrase,
      );

      expect(ok, isTrue);
      expect(sent, isNotNull);
      expect(sent!['tool'], 'stock_adjust');
      expect(sent!['confirmation'], isTrue);
      expect(sent!['actionId'], 'act-1');
      expect(sent!['confirmationText'], phrase);
      final state = container.read(assistantControllerProvider).value!;
      expect(state.notice, 'پیشنهاد اجرا شد.');
      expect(state.appliedActions, <String>{message.id});
    });

    test('replayed:true پیام موفقیت و نشان «انجام شد» تازهای نمسازد', () async {
      final container = await seedContainer(onExecute: (options, body) async {
        return _json(_envelope(<String, dynamic>{
          'conversationId': 'conv-1',
          'ok': true,
          'message': 'پیشنهاد اجرا شد.',
          'replayed': true,
        }), 200);
      });

      final message = container.read(assistantControllerProvider).value!.messages.last;
      final controller = container.read(assistantControllerProvider.notifier);
      final ok = await controller.confirmAction(
        message.action!,
        create: false,
        createMissingNames: const <String>{},
        messageId: message.id,
        confirmationText: phrase,
      );

      expect(ok, isTrue);
      final state = container.read(assistantControllerProvider).value!;
      expect(state.notice, isNull);
      expect(state.appliedActions, isEmpty);
      expect(state.replayedActions, <String>{message.id});
      expect(state.failedActions, isEmpty);
      expect(state.messages, hasLength(2));
    });

    test('شکست گذرا failed میکند و retry همان actionId/args را میفرستد', () async {
      final bodies = <Map<String, dynamic>>[];
      var call = 0;
      final container = await seedContainer(onExecute: (options, body) async {
        bodies.add(body!);
        call++;
        if (call == 1) {
          throw DioException(
            requestOptions: options,
            type: DioExceptionType.connectionTimeout,
          );
        }
        return _json(_envelope(<String, dynamic>{
          'conversationId': 'conv-1',
          'ok': true,
          'message': 'پیشنهاد اجرا شد.',
        }), 200);
      });

      final message = container.read(assistantControllerProvider).value!.messages.last;
      final controller = container.read(assistantControllerProvider.notifier);
      final first = await controller.confirmAction(
        message.action!,
        create: false,
        createMissingNames: const <String>{},
        messageId: message.id,
        confirmationText: phrase,
      );

      expect(first, isFalse);
      final afterFailure = container.read(assistantControllerProvider).value!;
      expect(afterFailure.failedActions, <String>{message.id});
      expect(afterFailure.dismissedActions, isEmpty);
      expect(afterFailure.messages, hasLength(2));

      final retry = await controller.confirmAction(
        message.action!,
        create: false,
        createMissingNames: const <String>{},
        messageId: message.id,
        confirmationText: phrase,
      );

      expect(retry, isTrue);
      expect(bodies, hasLength(2));
      expect(bodies.last['actionId'], bodies.first['actionId']);
      expect(bodies.last['args'], equals(bodies.first['args']));
      final afterRetry = container.read(assistantControllerProvider).value!;
      expect(afterRetry.failedActions, isEmpty);
      expect(afterRetry.appliedActions, <String>{message.id});
    });
  });

  group('conversation switching', () {
    Map<String, dynamic> summary(String id, String title, int count) =>
        <String, dynamic>{
          'id': id,
          'title': title,
          'messageCount': count,
          'createdAt': '2026-01-01T00:00:00Z',
          'updatedAt': '2026-01-02T00:00:00Z',
        };

    Map<String, dynamic> conversation(String id, String title, String text) =>
        <String, dynamic>{
          ...summary(id, title, 1),
          'messages': <Map<String, dynamic>>[
            <String, dynamic>{
              'role': 'user',
              'text': text,
              'createdAt': '2026-01-01T00:00:00Z',
            },
          ],
        };

    Future<ProviderContainer> seed(
      Future<ResponseBody> Function(RequestOptions options) onDetail,
    ) async {
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter((options) async {
          if (options.path == Endpoints.assistantConversations &&
              options.method == 'GET') {
            return _json(
              _envelope(<Object?>[
                summary('conv-1', 'اول', 1),
                summary('conv-2', 'دوم', 1),
              ]),
              200,
            );
          }
          if (options.path == Endpoints.conversationOf('conv-1') &&
              options.method == 'GET') {
            return _json(
              _envelope(conversation('conv-1', 'اول', 'پیام قدیمی')),
              200,
            );
          }
          if (options.path == Endpoints.conversationOf('conv-2') &&
              options.method == 'GET') {
            return onDetail(options);
          }
          return _json(_envelope(null), 200);
        });
      final client = ApiClient.forTest(dio);
      final container = ProviderContainer.test(
        overrides: [apiClientProvider.overrideWithValue(client)],
      );
      addTearDown(container.dispose);
      await container.read(assistantControllerProvider.future);
      return container;
    }

    test(
      'during a switch the previous messages are gone and the target is active',
      () async {
        final pending = Completer<ResponseBody>();
        final container = await seed((options) => pending.future);
        final controller = container.read(
          assistantControllerProvider.notifier,
        );

        final future = controller.selectConversation('conv-2');
        final loading = container.read(assistantControllerProvider).value!;
        expect(loading.busy, isTrue);
        expect(loading.activeId, 'conv-2');
        expect(loading.messages, isEmpty);

        pending.complete(
          _json(_envelope(conversation('conv-2', 'دوم', 'پیام تازه')), 200),
        );
        expect(await future, isTrue);
        final done = container.read(assistantControllerProvider).value!;
        expect(done.busy, isFalse);
        expect(done.activeId, 'conv-2');
        expect(done.messages.single.text, 'پیام تازه');
      },
    );

    test(
      'a failed switch restores the previous conversation and reports the error',
      () async {
        final container = await seed(
          (options) async => throw DioException(
            requestOptions: options,
            type: DioExceptionType.connectionTimeout,
          ),
        );
        final controller = container.read(
          assistantControllerProvider.notifier,
        );

        final ok = await controller.selectConversation('conv-2');

        expect(ok, isFalse);
        final state = container.read(assistantControllerProvider).value!;
        expect(state.busy, isFalse);
        expect(state.activeId, 'conv-1');
        expect(state.messages.single.text, 'پیام قدیمی');
        expect(state.failure, isNotNull);
        expect(state.failure!.kind, FailureKind.timeout);
      },
    );
  });
}
