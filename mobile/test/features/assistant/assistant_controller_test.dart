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

  group('busy flag (#381)', () {
    const phrase = 'تأیید می‌کنم';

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

    /// سرور جعلی: فهرست گفتگوها خالی است و هر `POST /assistant/message` به
    /// [onMessage] می‌رسد تا تست بتواند یک درخواست را عمداً معلق نگه دارد.
    Future<ProviderContainer> seed({
      required Future<ResponseBody> Function(RequestOptions options, int call)
      onMessage,
      Future<ResponseBody> Function(RequestOptions options)? onExecute,
    }) async {
      var messages = 0;
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter((options) async {
          if (options.path == Endpoints.assistantConversations &&
              options.method == 'GET') {
            return _json(_envelope(<Object?>[]), 200);
          }
          if (options.path == Endpoints.assistantMessage &&
              options.method == 'POST') {
            messages++;
            return onMessage(options, messages);
          }
          if (options.path == Endpoints.assistantExecute &&
              options.method == 'POST') {
            return onExecute?.call(options) ??
                _json(
                  _envelope(<String, dynamic>{
                    'conversationId': 'conv-1',
                    'ok': true,
                    'message': 'انجام شد.',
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
      return container;
    }

    test('typing while a request is in flight keeps busy true', () async {
      final pending = Completer<ResponseBody>();
      final container = await seed(
        onMessage: (options, call) => pending.future,
      );
      final controller = container.read(assistantControllerProvider.notifier);

      final sending = controller.send('سؤال؟');
      expect(container.read(assistantControllerProvider).value!.busy, isTrue);

      controller.setDraft('متن در حال تایپ');
      final typing = container.read(assistantControllerProvider).value!;
      expect(typing.busy, isTrue);
      expect(typing.draft, 'متن در حال تایپ');

      pending.complete(
        _json(
          _envelope(<String, dynamic>{
            'conversationId': 'conv-1',
            'text': 'پاسخ',
          }),
          200,
        ),
      );
      expect(await sending, isTrue);
      expect(container.read(assistantControllerProvider).value!.busy, isFalse);
    });

    test('a second send while busy is a no-op', () async {
      final pending = Completer<ResponseBody>();
      var posts = 0;
      final container = await seed(
        onMessage: (options, call) {
          posts++;
          return pending.future;
        },
      );
      final controller = container.read(assistantControllerProvider.notifier);

      final first = controller.send('اول');
      final second = await controller.send('دوم');

      expect(second, isFalse);
      final during = container.read(assistantControllerProvider).value!;
      expect(during.messages, hasLength(1));
      expect(during.messages.single.text, 'اول');

      pending.complete(
        _json(
          _envelope(<String, dynamic>{
            'conversationId': 'conv-1',
            'text': 'پاسخ',
          }),
          200,
        ),
      );
      expect(await first, isTrue);
      expect(posts, 1);
      expect(container.read(assistantControllerProvider).value!.busy, isFalse);
    });

    test('confirmAction while busy is a no-op', () async {
      final pending = Completer<ResponseBody>();
      var executes = 0;
      final container = await seed(
        onMessage: (options, call) async {
          if (call == 1) {
            return _json(
              _envelope(<String, dynamic>{
                'conversationId': 'conv-1',
                'text': 'پیشنهاد',
                'action': actionDraftJson(),
              }),
              200,
            );
          }
          return pending.future;
        },
        onExecute: (options) async {
          executes++;
          return _json(
            _envelope(<String, dynamic>{
              'conversationId': 'conv-1',
              'ok': true,
              'message': 'انجام شد.',
            }),
            200,
          );
        },
      );
      final controller = container.read(assistantControllerProvider.notifier);

      expect(await controller.send('کاهش موجودی'), isTrue);
      final card = container
          .read(assistantControllerProvider)
          .value!
          .messages
          .last;
      expect(card.action, isNotNull);

      final pendingSend = controller.send('سؤال دوم');
      expect(container.read(assistantControllerProvider).value!.busy, isTrue);

      final blocked = await controller.confirmAction(
        card.action!,
        create: false,
        createMissingNames: const <String>{},
        messageId: card.id,
        confirmationText: phrase,
      );
      expect(blocked, isFalse);
      expect(executes, 0);

      pending.complete(
        _json(
          _envelope(<String, dynamic>{
            'conversationId': 'conv-1',
            'text': 'پاسخ دوم',
          }),
          200,
        ),
      );
      expect(await pendingSend, isTrue);
      expect(container.read(assistantControllerProvider).value!.busy, isFalse);

      final confirmed = await controller.confirmAction(
        card.action!,
        create: false,
        createMissingNames: const <String>{},
        messageId: card.id,
        confirmationText: phrase,
      );
      expect(confirmed, isTrue);
      expect(executes, 1);
      expect(container.read(assistantControllerProvider).value!.busy, isFalse);
    });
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

  group('disposed mid-request (#382)', () {
    const phrase = 'تأیید می‌کنم';

    Map<String, dynamic> summaryJson(String id) => <String, dynamic>{
      'id': id,
      'title': id,
      'messageCount': 1,
      'createdAt': '2026-01-01T00:00:00Z',
      'updatedAt': '2026-01-02T00:00:00Z',
    };

    Map<String, dynamic> conversationJson(String id) => <String, dynamic>{
      ...summaryJson(id),
      'messages': <Map<String, dynamic>>[
        <String, dynamic>{
          'role': 'user',
          'text': 'پیام $id',
          'createdAt': '2026-01-01T00:00:00Z',
        },
      ],
    };

    Map<String, dynamic> actionJson() => <String, dynamic>{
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

    /// پاسخ ۵۰۰ سرور: همان چیزی که در مسیر عادی به `ApiFailure` تبدیل می‌شود.
    ResponseBody serverError() => _json(
      <String, dynamic>{'success': false, 'message': 'boom', 'data': null},
      500,
    );

    /// ظرف آماده با [handler] و build اولیهٔ کامل.
    Future<ProviderContainer> seed(
      Future<ResponseBody> Function(RequestOptions options) handler,
    ) async {
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter(handler);
      final client = ApiClient.forTest(dio);
      final container = ProviderContainer.test(
        overrides: [apiClientProvider.overrideWithValue(client)],
      );
      addTearDown(container.dispose);
      await container.read(assistantControllerProvider.future);
      return container;
    }

    test(
      'send returns false instead of throwing when disposed mid-request',
      () async {
        for (final reply in <ResponseBody Function()>[
          () => _json(
            _envelope(<String, dynamic>{
              'conversationId': 'conv-1',
              'text': 'پاسخ',
            }),
            200,
          ),
          serverError,
        ]) {
          final pending = Completer<ResponseBody>();
          final container = await seed((options) {
            if (options.path == Endpoints.assistantMessage &&
                options.method == 'POST') {
              return pending.future;
            }
            return Future<ResponseBody>.value(_json(_envelope(<Object?>[]), 200));
          });
          final controller = container.read(
            assistantControllerProvider.notifier,
          );

          final future = controller.send('سؤال؟');
          container.dispose();
          pending.complete(reply());

          expect(await future, isFalse);
        }
      },
    );

    test(
      'loadConversations returns false instead of throwing when disposed mid-request',
      () async {
        for (final reply in <ResponseBody Function()>[
          () => _json(_envelope(<Object?>[]), 200),
          serverError,
        ]) {
          final pending = Completer<ResponseBody>();
          var listCalls = 0;
          final container = await seed((options) {
            if (options.path == Endpoints.assistantConversations &&
                options.method == 'GET') {
              listCalls++;
              if (listCalls > 1) {
                return pending.future;
              }
            }
            return Future<ResponseBody>.value(_json(_envelope(<Object?>[]), 200));
          });
          final controller = container.read(
            assistantControllerProvider.notifier,
          );

          final future = controller.loadConversations();
          container.dispose();
          pending.complete(reply());

          expect(await future, isFalse);
        }
      },
    );

    test(
      'startConversation returns null instead of throwing when disposed mid-request',
      () async {
        for (final reply in <ResponseBody Function()>[
          () => _json(_envelope(summaryJson('conv-9')), 200),
          serverError,
        ]) {
          final pending = Completer<ResponseBody>();
          final container = await seed((options) {
            if (options.path == Endpoints.assistantConversations &&
                options.method == 'POST') {
              return pending.future;
            }
            return Future<ResponseBody>.value(_json(_envelope(<Object?>[]), 200));
          });
          final controller = container.read(
            assistantControllerProvider.notifier,
          );

          final future = controller.startConversation();
          container.dispose();
          pending.complete(reply());

          expect(await future, isNull);
        }
      },
    );

    test(
      'selectConversation returns false instead of throwing when disposed mid-request',
      () async {
        for (final reply in <ResponseBody Function()>[
          () => _json(_envelope(conversationJson('conv-2')), 200),
          serverError,
        ]) {
          final pending = Completer<ResponseBody>();
          final container = await seed((options) {
            if (options.path == Endpoints.assistantConversations &&
                options.method == 'GET') {
              return Future<ResponseBody>.value(
                _json(_envelope(<Object?>[summaryJson('conv-1')]), 200),
              );
            }
            if (options.path == Endpoints.conversationOf('conv-1') &&
                options.method == 'GET') {
              return Future<ResponseBody>.value(
                _json(_envelope(conversationJson('conv-1')), 200),
              );
            }
            if (options.path == Endpoints.conversationOf('conv-2') &&
                options.method == 'GET') {
              return pending.future;
            }
            return Future<ResponseBody>.value(_json(_envelope(null), 200));
          });
          final controller = container.read(
            assistantControllerProvider.notifier,
          );

          final future = controller.selectConversation('conv-2');
          container.dispose();
          pending.complete(reply());

          expect(await future, isFalse);
        }
      },
    );

    test(
      'deleteConversation returns false instead of throwing when disposed mid-request',
      () async {
        for (final reply in <ResponseBody Function()>[
          () => _json(_envelope(null), 200),
          serverError,
        ]) {
          final pending = Completer<ResponseBody>();
          final container = await seed((options) {
            if (options.path == Endpoints.assistantConversations &&
                options.method == 'GET') {
              return Future<ResponseBody>.value(
                _json(_envelope(<Object?>[summaryJson('conv-1')]), 200),
              );
            }
            if (options.path == Endpoints.conversationOf('conv-1') &&
                options.method == 'GET') {
              return Future<ResponseBody>.value(
                _json(_envelope(conversationJson('conv-1')), 200),
              );
            }
            if (options.path == Endpoints.conversationOf('conv-1') &&
                options.method == 'DELETE') {
              return pending.future;
            }
            return Future<ResponseBody>.value(_json(_envelope(null), 200));
          });
          final controller = container.read(
            assistantControllerProvider.notifier,
          );

          final future = controller.deleteConversation('conv-1');
          container.dispose();
          pending.complete(reply());

          expect(await future, isFalse);
        }
      },
    );

    test(
      'confirmAction returns false instead of throwing when disposed mid-request',
      () async {
        for (final reply in <ResponseBody Function()>[
          () => _json(
            _envelope(<String, dynamic>{
              'conversationId': 'conv-1',
              'ok': true,
              'message': 'انجام شد.',
            }),
            200,
          ),
          serverError,
        ]) {
          final pending = Completer<ResponseBody>();
          final container = await seed((options) {
            if (options.path == Endpoints.assistantMessage &&
                options.method == 'POST') {
              return Future<ResponseBody>.value(
                _json(
                  _envelope(<String, dynamic>{
                    'conversationId': 'conv-1',
                    'text': 'پیشنهاد',
                    'action': actionJson(),
                  }),
                  200,
                ),
              );
            }
            if (options.path == Endpoints.assistantExecute &&
                options.method == 'POST') {
              return pending.future;
            }
            return Future<ResponseBody>.value(_json(_envelope(<Object?>[]), 200));
          });
          final controller = container.read(
            assistantControllerProvider.notifier,
          );

          expect(await controller.send('کاهش موجودی'), isTrue);
          final card = container
              .read(assistantControllerProvider)
              .value!
              .messages
              .last;
          final future = controller.confirmAction(
            card.action!,
            create: false,
            createMissingNames: const <String>{},
            messageId: card.id,
            confirmationText: phrase,
          );
          container.dispose();
          pending.complete(reply());

          expect(await future, isFalse);
        }
      },
    );
  });

  group('خطای غیر ApiFailure پرچم busy را رها می‌کند (#386)', () {
    ApiClient clientWith(
      Future<ResponseBody> Function(RequestOptions) handler,
    ) {
      final dio = Dio(BaseOptions(baseUrl: 'http://test.local'))
        ..httpClientAdapter = _FakeAdapter(handler);
      return ApiClient.forTest(dio);
    }

    ProviderContainer containerFor(ApiClient client) {
      final container = ProviderContainer.test(
        overrides: [apiClientProvider.overrideWithValue(client)],
      );
      addTearDown(container.dispose);
      return container;
    }

    test(
      'send: پاسخ ۲xx بدون data، busy را خاموش می‌کند و نوبت را برمی‌گرداند',
      () async {
        final client = clientWith((options) async {
          if (options.path == Endpoints.assistantConversations &&
              options.method == 'GET') {
            return _json(_envelope(<Object?>[]), 200);
          }
          if (options.path == Endpoints.assistantMessage &&
              options.method == 'POST') {
            return _json(_envelope(null), 200);
          }
          return _json(_envelope(null), 200);
        });
        final container = containerFor(client);
        await container.read(assistantControllerProvider.future);
        final controller = container.read(assistantControllerProvider.notifier);

        expect(await controller.send('سؤال؟'), isFalse);

        final state = container.read(assistantControllerProvider).value!;
        expect(state.busy, isFalse);
        expect(state.failure?.kind, FailureKind.unknown);
        expect(state.messages, isEmpty);
        expect(state.draft, 'سؤال؟');
      },
    );

    test(
      'selectConversation: پاسخ ۲xx بدون data، busy را خاموش و گفتگوی قبلی را برمی‌گرداند',
      () async {
        final client = clientWith((options) async {
          if (options.path == Endpoints.assistantConversations &&
              options.method == 'GET') {
            return _json(_envelope(<Object?>[]), 200);
          }
          return _json(_envelope(null), 200);
        });
        final container = containerFor(client);
        await container.read(assistantControllerProvider.future);
        final controller = container.read(assistantControllerProvider.notifier);

        expect(await controller.selectConversation('conv-1'), isFalse);

        final state = container.read(assistantControllerProvider).value!;
        expect(state.busy, isFalse);
        expect(state.failure?.kind, FailureKind.unknown);
        expect(state.activeId, isNull);
      },
    );

    test(
      'build: خطای requireData در بارگذاری اولیه AsyncError نمی‌سازد',
      () async {
        final client = clientWith((options) async {
          if (options.path == Endpoints.assistantConversations &&
              options.method == 'GET') {
            return _json(
              _envelope(<Object?>[
                <String, dynamic>{'id': 'c1', 'title': 't'},
              ]),
              200,
            );
          }
          // GET /assistant/conversations/c1 بدون data
          return _json(_envelope(null), 200);
        });
        final container = containerFor(client);

        final state = await container.read(assistantControllerProvider.future);

        expect(state.failure?.kind, FailureKind.unknown);
        expect(container.read(assistantControllerProvider).hasError, isFalse);
      },
    );
  });
}
