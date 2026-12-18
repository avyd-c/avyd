import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/core/assistant/assistant_bodies.dart';
import 'package:avyd_mobile/core/assistant/assistant_history.dart';
import 'package:avyd_mobile/core/assistant/assistant_models.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';

/// تعداد گفتگو در هر بار بارگذاری فهرست.
///
/// سقف سرور ۱۰۰ است؛ فهرست گفتگوی یک رستوران به بیشتر از این نمی‌رسد و صفحه‌بندی
/// در اپ هنوز معنا ندارد (اسکرول تا ته فهرست).
const int _conversationPageSize = 20;

/// پیشوند `id` نوبت‌هایی که در **همین نشست** زنده اضافه می‌شوند.
///
/// جدا از `turn-` بارگذاری‌شده‌ها تا `id` در طول عمر یک گفتگو ثابت بماند؛ وگرنه
/// وضعیت محلیِ چک‌باکس‌های هر کارت از نو ریست می‌شود.
const String _liveTurnIdPrefix = 'live';

final assistantControllerProvider =
    AsyncNotifierProvider<AssistantController, AssistantState>(
      AssistantController.new,
    );

/// کل state دستیار — وضعیت سرور، هیچ‌چیزش روی دیسک نمی‌رود.
///
/// عمداً **`copyWith` ندارد**: هر انتقال state از نو ساخته می‌شود تا فراموش کردنِ
/// پاک کردن یک خطای کهنه ممکن نباشد (همان قاعدهٔ `SessionState`).
class AssistantState extends Equatable {
  const AssistantState({
    this.conversations = const <AssistantConversationSummary>[],
    this.activeId,
    this.messages = const <AssistantChatMessage>[],
    this.draft = '',
    this.appliedActions = const <String>{},
    this.dismissedActions = const <String>{},
    this.failedActions = const <String>{},
    this.replayedActions = const <String>{},
    this.notice,
    this.busy = false,
    this.failure,
  });

  /// فهرست گفتگوهای مالک، تازه‌ترین اول (همان ترتیب سرور).
  final List<AssistantConversationSummary> conversations;

  /// گفتگویی که باز است. تا وقتی سرور id ندهد `null` می‌ماند — و همان لحظه است
  /// که نوبت بعدی یک گفتگوی تازه روی سرور باز می‌کند.
  final String? activeId;

  /// پیام‌های گفتگوی باز، قدیمیم‌ترین اول.
  final List<AssistantChatMessage> messages;

  /// متن در حال نوشتن — داخل state است تا با عوض شدن گفتگو یا باز شدن کشوی
  /// فهرست از بین نرود.
  final String draft;

  /// `id` پیام‌هایی که تأییدشان اجرا شده.
  final Set<String> appliedActions;

  /// `id` پیام‌هایی که مالک پیشنهادشان را رد کرده.
  final Set<String> dismissedActions;

  /// `id` پیامهایی که تأییدشان با خطای گذرا روبرو شد.
  ///
  /// **رد نشده**: پیشنهاد روی کارت میماند و همان `actionId` دوباره فرستاده
  /// میشود. فقط نشان failed و دکمهٔ «تلاش دوباره» به مالک نشان داده میشود.
  final Set<String> failedActions;

  /// `id` پیامهایی که سرور جوابِ `replayed:true` به آنها داد.
  ///
  /// یعنی تغییر پیشتر اعمال شده؛ کارت بسته میشود ولی **هیچ** پیام موفقیت یا
  /// نشان «انجام شد» تازهای ساخته نمیشود.
  final Set<String> replayedActions;

  /// پیام موفقیت از خود سرور (مثل `assistant.action_executed`) — آمادهٔ نمایش.
  final String? notice;

  /// درخواستی در جریان است.
  final bool busy;

  /// آخرین خطا. UI هرگز `try/catch` نمی‌بیند؛ فقط همین را می‌خواند.
  final ApiFailure? failure;

  @override
  List<Object?> get props => <Object?>[
    conversations,
    activeId,
    messages,
    draft,
    appliedActions,
    dismissedActions,
    failedActions,
    replayedActions,
    notice,
    busy,
    failure,
  ];
}

/// دستیار صاحب کسب‌وکار — تنها منبع حقیقت صفحهٔ گفتگو.
///
/// قرارداد همهٔ متدها، عیناً `SessionController`: **`null`/`false` یعنی شکست** و
/// علتش در `state.failure` است. UI فقط `localizeFailure` می‌خواند.
///
/// هیچ state سروری ذخیره نمی‌شود (`mobile/AGENTS.md` §۳): تاریخچه هر بار از
/// `/assistant/conversations` می‌آید و تنها چیزی که در `shared_preferences`
/// می‌نشیند، تم است.
class AssistantController extends AsyncNotifier<AssistantState> {
  /// بارگذاری اولیه: فهرست گفتگوها و بعد گفتگوی تازه‌ترین.
  ///
  /// انجامش در `build()` عمدی است — `AsyncValue.loading` را رایگان می‌دهد و صفحه
  /// لازم نیست در `initState` دستی شبکه را مدیریت کند. خطا هم catch می‌شود و
  /// داخل خود state می‌نشیند، پس provider هیچ‌وقت `AsyncError` نمی‌دهد.
  @override
  Future<AssistantState> build() async {
    final client = ref.read(apiClientProvider);
    try {
      final conversations = await _fetchSummaries(client);
      final latest = conversations.isEmpty ? null : conversations.first;
      return AssistantState(
        conversations: conversations,
        activeId: latest?.id,
        messages: latest == null
            ? const <AssistantChatMessage>[]
            : turnsToMessages(await _fetchTurns(client, latest.id)),
      );
    } on ApiFailure catch (failure) {
      return AssistantState(failure: failure);
    } on Object catch (error) {
      // provider هرگز AsyncError ندهد؛ خطای غیر HTTP هم در state می‌نشیند.
      return AssistantState(failure: ApiFailure.fromUnexpected(error));
    }
  }

  // ── گفتگوها ────────────────────────────────────────────────────────────────

  /// تازه‌کردن فهرست، بدون دست زدن به پیام‌های گفتگوی باز.
  Future<bool> loadConversations() async {
    state = AsyncData<AssistantState>(_with(busy: true));
    try {
      final conversations = await _fetchSummaries(ref.read(apiClientProvider));
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        _with(conversations: conversations, busy: false),
      );
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(_with(failure: failure, busy: false));
      return false;
    } on Object catch (error) {
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        _with(failure: ApiFailure.fromUnexpected(error), busy: false),
      );
      return false;
    }
  }

  /// `POST /assistant/conversations` — گفتگوی تازه، **بدون بدنه**.
  Future<String?> startConversation() async {
    state = AsyncData<AssistantState>(_with(busy: true));
    try {
      final response = await ref
          .read(apiClientProvider)
          .post<AssistantConversation>(
            Endpoints.assistantConversations,
            decode: (raw) => AssistantConversation.fromJson(asJsonMap(raw)),
          );
      if (!ref.mounted) {
        return null;
      }
      final conversation = response.requireData();
      state = AsyncData<AssistantState>(
        _with(
          conversations: <AssistantConversationSummary>[
            conversation.summary,
            ..._current.conversations,
          ],
          activeId: conversation.id,
          messages: const <AssistantChatMessage>[],
          // کارت‌های گفتگوی قبلی به این گفتگو تعلق ندارند.
          appliedActions: const <String>{},
          dismissedActions: const <String>{},
          failedActions: const <String>{},
          replayedActions: const <String>{},
          busy: false,
        ),
      );
      return conversation.id;
    } on ApiFailure catch (failure) {
      if (!ref.mounted) {
        return null;
      }
      state = AsyncData<AssistantState>(_with(failure: failure, busy: false));
      return null;
    } on Object catch (error) {
      if (!ref.mounted) {
        return null;
      }
      state = AsyncData<AssistantState>(
        _with(failure: ApiFailure.fromUnexpected(error), busy: false),
      );
      return null;
    }
  }

  /// `GET /assistant/conversations/:id` — باز کردن یک گفتگوی موجود.
  ///
  /// در حین لود، پیام‌های گفتگوی قبلی پاک می‌شوند: ماندنشان زیر spinner یعنی مالک
  /// ممکن است گزارش/کارت گفتگوی قبلی را به گفتگوی تازه نسبت دهد. اگر درخواست
  /// شکست بخورد، همان گفتگوی قبلی (پیام‌ها، id و مجموعه‌های تصمیم) برمی‌گردد تا
  /// صفحه در وضعیت امن و قابل بازگشت بماند.
  Future<bool> selectConversation(String id) async {
    final previous = _current;
    state = AsyncData<AssistantState>(
      AssistantState(
        conversations: previous.conversations,
        activeId: id,
        draft: previous.draft,
        busy: true,
      ),
    );
    try {
      final conversation = await _fetchConversation(
        ref.read(apiClientProvider),
        id,
      );
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        _with(
          conversations: _mergeSummary(_current.conversations, conversation.summary),
          activeId: conversation.id,
          messages: turnsToMessages(conversation.messages),
          appliedActions: const <String>{},
          dismissedActions: const <String>{},
          failedActions: const <String>{},
          replayedActions: const <String>{},
          busy: false,
        ),
      );
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        AssistantState(
          conversations: previous.conversations,
          activeId: previous.activeId,
          messages: previous.messages,
          // متنِ در حال تایپ مالک در طول درخواست از بین نمی‌رود.
          draft: _current.draft,
          appliedActions: previous.appliedActions,
          dismissedActions: previous.dismissedActions,
          failedActions: previous.failedActions,
          replayedActions: previous.replayedActions,
          failure: failure,
        ),
      );
      return false;
    } on Object catch (error) {
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        AssistantState(
          conversations: previous.conversations,
          activeId: previous.activeId,
          messages: previous.messages,
          draft: _current.draft,
          appliedActions: previous.appliedActions,
          dismissedActions: previous.dismissedActions,
          failedActions: previous.failedActions,
          replayedActions: previous.replayedActions,
          failure: ApiFailure.fromUnexpected(error),
        ),
      );
      return false;
    }
  }

  /// `DELETE /assistant/conversations/:id`.
  ///
  /// اگر گفتگوی باز بود، بعد از حذف اولین گفتگوی باقی‌مانده باز می‌شود؛ وگرنه صفحه
  /// روی گفتگویی می‌ماند که دیگر وجود ندارد.
  Future<bool> deleteConversation(String id) async {
    state = AsyncData<AssistantState>(_with(busy: true));
    final wasActive = _current.activeId == id;
    try {
      await ref.read(apiClientProvider).delete<Object?>(
        Endpoints.conversationOf(id),
        decode: (raw) => raw,
      );
      if (!ref.mounted) {
        return false;
      }
      final remaining = _current.conversations
          .where((summary) => summary.id != id)
          .toList(growable: false);
      state = AsyncData<AssistantState>(
        _with(
          conversations: remaining,
          clearActiveId: wasActive,
          messages: wasActive ? const <AssistantChatMessage>[] : null,
          appliedActions: wasActive ? const <String>{} : null,
          dismissedActions: wasActive ? const <String>{} : null,
          failedActions: wasActive ? const <String>{} : null,
          replayedActions: wasActive ? const <String>{} : null,
          busy: false,
        ),
      );
      if (wasActive && remaining.isNotEmpty) {
        return await selectConversation(remaining.first.id);
      }
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(_with(failure: failure, busy: false));
      return false;
    } on Object catch (error) {
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        _with(failure: ApiFailure.fromUnexpected(error), busy: false),
      );
      return false;
    }
  }

  // ── گفتگو ──────────────────────────────────────────────────────────────────

  /// متن کادر نوشتن.
  void setDraft(String value) => state = AsyncData<AssistantState>(_with(draft: value));

  /// `POST /assistant/message` — یک سؤال، یک جواب.
  ///
  /// `conversationId` فقط وقتی داریم فرستاده می‌شود؛ وگرنه سرور گفتگو باز می‌کند و
  /// id تازه را روی جواب برمی‌گرداند — که **همیشه** ذخیره می‌شود، وگرنه نوبت بعدی
  /// یک گفتگوی تازه باز می‌کند و تاریخچهٔ همین گفتگو گم می‌شود.
  ///
  /// `history` عمداً فرستاده نمی‌شود: از این به بعد تاریخچه روی سرور است و
  /// `forbidNonWhitelisted` هر فیلد اضافه را ۴۰۰ می‌کند.
  Future<bool> send(String prompt) async {
    if (_current.busy) {
      // درخواست قبلی هنوز تمام نشده: ارسال دوم هیچ کاری نمی‌کند.
      return false;
    }
    final text = prompt.trim();
    if (text.isEmpty) {
      // خالی یعنی «کاری نکن»، نه خطا: دکمهٔ ارسال از قبل غیرفعال است.
      return false;
    }
    final now = DateTime.now().toUtc().toIso8601String();
    // نوبت کاربر قبل از درخواست، خوش‌بینانه اضافه می‌شود تا سؤال بلافاصله دیده شود.
    final optimisticId = '$_liveTurnIdPrefix-${_current.messages.length}-user';
    final optimistic = AssistantChatMessage(
      id: optimisticId,
      role: AssistantRole.user,
      text: text,
      createdAt: now,
    );
    state = AsyncData<AssistantState>(
      _with(busy: true, draft: '', messages: <AssistantChatMessage>[
        ..._current.messages,
        optimistic,
      ]),
    );
    try {
      final activeId = _current.activeId;
      final response = await ref
          .read(apiClientProvider)
          .post<AssistantMessageReply>(
            Endpoints.assistantMessage,
            body: buildMessageBody(text, activeId),
            decode: (raw) => AssistantMessageReply.fromJson(asJsonMap(raw)),
            receiveTimeout: const Duration(seconds: 60),
          );
      if (!ref.mounted) {
        return false;
      }
      final reply = response.requireData();

      // قرارداد بخش ۶ `conversationId` را **الزامی** می‌کند؛ نبودنش یعنی سرور
      // قراردادش را نقض کرده و ادامهٔ گفتگو ممکن نیست.
      final conversationId = reply.conversationId.isNotEmpty
          ? reply.conversationId
          : (activeId ?? '');
      if (conversationId.isEmpty) {
        // rollback: نوبت خوش‌بینانه برداشته می‌شود.
        state = AsyncData<AssistantState>(
          _with(
            failure: const ApiFailure(kind: FailureKind.server),
            messages: _current.messages
                .where((message) => message.id != optimisticId)
                .toList(growable: false),
            draft: text,
            busy: false,
          ),
        );
        return false;
      }

      final turns = <AssistantTurn>[
        AssistantTurn(role: AssistantRole.user, text: text, createdAt: now),
        AssistantTurn(
          role: AssistantRole.assistant,
          text: reply.text,
          createdAt: now,
          report: reply.report,
          action: reply.action,
        ),
      ];

      final assistantMessage = AssistantChatMessage(
        id: '$_liveTurnIdPrefix-${_current.messages.length}-assistant',
        role: AssistantRole.assistant,
        text: reply.text,
        createdAt: now,
        report: reply.report,
        action: reply.action,
      );

      state = AsyncData<AssistantState>(
        _with(
          conversations: _withTurns(
            _current.conversations,
            conversationId: conversationId,
            turns: turns,
          ),
          activeId: conversationId,
          messages: <AssistantChatMessage>[..._current.messages, assistantMessage],
          draft: '',
          busy: false,
        ),
      );
      return true;
    } on ApiFailure catch (failure) {
      // متن از دست رفته به کادر برمی‌گردد: مالک نباید دوباره تایپ کند.
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        _with(
          failure: failure,
          messages: _current.messages
              .where((message) => message.id != optimisticId)
              .toList(growable: false),
          draft: text,
          busy: false,
        ),
      );
      return false;
    } on Object catch (error) {
      // همان rollback مسیر ApiFailure: متن و پرچم busy از دست نروند.
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        _with(
          failure: ApiFailure.fromUnexpected(error),
          messages: _current.messages
              .where((message) => message.id != optimisticId)
              .toList(growable: false),
          draft: text,
          busy: false,
        ),
      );
      return false;
    }
  }

  /// `POST /assistant/execute` — اجرای یک پیشنهادِ تأییدشده.
  ///
  /// [draft.args] آرگومان‌های propose است و **دستور نیست**: اینجا به چهرهٔ execute
  /// تبدیل می‌شود (بخش ۲b). رد کردن رسپی یعنی **حذف** کلید `recipe` — دلیلش در
  /// `toExecuteRecipe` نوشته شده.
  ///
  /// [messageId] فقط برای این است که کارت تأییدِ همان پیام علامت «انجام شد» بگیرد؛
  /// به بدنهٔ درخواست هیچ چیزی اضافه نمی‌کند.
  Future<bool> confirmAction(
    AssistantActionDraft draft, {
    required bool create,
    required Set<String> createMissingNames,
    required String messageId,
    String? confirmationText,
  }) async {
    final message = _messageById(messageId);
    if (!canConfirmAction(
      busy: _current.busy,
      applied: _current.appliedActions.contains(messageId) ||
          _current.replayedActions.contains(messageId),
      dismissed: _current.dismissedActions.contains(messageId),
      actionStatus: message?.actionStatus,
      risk: draft.risk,
      expiresAt: draft.expiresAt,
      confirmationText: draft.confirmationText,
      typedConfirmation: confirmationText,
      now: DateTime.now(),
    )) {
      // دوبار تپ یا کارتِ تصمیم‌گرفته‌شده: هیچ درخواستی نمی‌رود.
      return false;
    }

    final args = Map<String, dynamic>.from(draft.args);
    final block = draft.recipe;
    if (block != null) {
      final recipe = toExecuteRecipe(
        block,
        create: create,
        createMissingNames: createMissingNames,
      );
      if (recipe == null) {
        args.remove('recipe');
      } else {
        args['recipe'] = recipe;
      }
    }

    state = AsyncData<AssistantState>(_with(busy: true));
    try {
      final activeId = _current.activeId;
      final response = await ref
          .read(apiClientProvider)
          .post<AssistantExecuteReply>(
            Endpoints.assistantExecute,
            body: buildExecuteBody(draft, args, activeId, confirmationText),
            decode: (raw) => AssistantExecuteReply.fromJson(asJsonMap(raw)),
            receiveTimeout: const Duration(seconds: 60),
          );
      if (!ref.mounted) {
        return false;
      }
      final reply = response.requireData();
      // Replay: سرور نوبت اجراشده را دوباره دید و چیزی ننوشت. نه پیام موفقیت
      // تازه، نه نشان «انجام شد» و نه نوبت تازهای در state.
      final replayed = reply.replayed;
      state = AsyncData<AssistantState>(
        _with(
          failedActions: clearActionFailed(_current.failedActions, messageId),
          replayedActions: replayed
              ? <String>{..._current.replayedActions, messageId}
              : _current.replayedActions,
          appliedActions: replayed
              ? _current.appliedActions
              : <String>{..._current.appliedActions, messageId},
          notice: replayed
              ? null
              : (reply.message.isNotEmpty ? reply.message : response.message),
          busy: false,
        ),
      );
      return true;
    } on ApiFailure catch (failure) {
      // خطای شبکه/گیتوی: پیشنهاد failed میشود، نه ردشده. همان draft (و همان
      // actionId/args) برای retry نزد مالک میماند.
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        _with(
          failedActions: markActionFailed(_current.failedActions, messageId),
          failure: failure,
          busy: false,
        ),
      );
      return false;
    } on Object catch (error) {
      if (!ref.mounted) {
        return false;
      }
      state = AsyncData<AssistantState>(
        _with(
          failedActions: markActionFailed(_current.failedActions, messageId),
          failure: ApiFailure.fromUnexpected(error),
          busy: false,
        ),
      );
      return false;
    }
  }

  /// مالک پیشنهاد را رد کرد؛ کارت می‌ماند ولی دیگر دکمهٔ تأیید ندارد.
  void dismissAction(String messageId) {
    final message = _messageById(messageId);
    if (!canConfirmAction(
      busy: _current.busy,
      applied: _current.appliedActions.contains(messageId) ||
          _current.replayedActions.contains(messageId),
      dismissed: _current.dismissedActions.contains(messageId),
      actionStatus: message?.actionStatus,
    )) {
      return;
    }
    state = AsyncData<AssistantState>(
      _with(
        dismissedActions: <String>{..._current.dismissedActions, messageId},
        failedActions: clearActionFailed(_current.failedActions, messageId),
      ),
    );
  }

  void clearFailure() => state = AsyncData<AssistantState>(_with(failure: null));

  void clearNotice() => state = AsyncData<AssistantState>(_with(notice: null));

  // ── شبکه ───────────────────────────────────────────────────────────────────

  /// `GET /assistant/conversations?page=&limit=` — `results.paginated` آرایهٔ
  /// خلاصه‌ها را در `data` می‌گذارد.
  Future<List<AssistantConversationSummary>> _fetchSummaries(
    ApiClient client,
  ) async {
    final response = await client.get<List<Object?>>(
      Endpoints.assistantConversations,
      query: <String, String>{
        'page': '1',
        'limit': '$_conversationPageSize',
      },
      decode: (raw) => raw is List ? raw : const <Object?>[],
    );
    final rows = response.data ?? const <Object?>[];
    return rows
        .whereType<Map<String, dynamic>>()
        .map(AssistantConversationSummary.fromJson)
        .toList(growable: false);
  }

  Future<AssistantConversation> _fetchConversation(
    ApiClient client,
    String id,
  ) async => (await client.get<AssistantConversation>(
    Endpoints.conversationOf(id),
    decode: (raw) => AssistantConversation.fromJson(asJsonMap(raw)),
  )).requireData();

  Future<List<AssistantTurn>> _fetchTurns(ApiClient client, String id) async =>
      (await _fetchConversation(client, id)).messages;

  // ── کمکی ───────────────────────────────────────────────────────────────────

  /// پیامِ همین گفتگو با `id` داده‌شده، یا `null`.
  ///
  /// گارد تأیید/رد به `actionStatus` همان پیام هم نگاه می‌کند؛ نوبت‌های زندهٔ
  /// همین نشست آن را ندارند و `null` می‌دهند.
  AssistantChatMessage? _messageById(String id) {
    for (final message in _current.messages) {
      if (message.id == id) {
        return message;
      }
    }
    return null;
  }

  /// state فعلی، یا خالی اگر هنوز بارگذاری نشده.
  ///
  /// `asData?.value` به‌جای `state.value` است چون دومی در حالت loading خطا
  /// می‌دهد، و `build()` در همان حالت اجرا می‌شود.
  AssistantState get _current => state.asData?.value ?? const AssistantState();

  /// حفظ وضعیت فعلی و تغییر فقط چیزهای گفته‌شده.
  ///
  /// [failure] و [notice] پیش‌فرضشان `null` است، پس هر انتقال state خطای کهنه را
  /// پاک می‌کند مگر آنکه عمداً دوباره بدهد — همان چیزی که نبودن `copyWith`
  /// تضمین می‌کند. `null` برای فهرست‌ها یعنی «نگه دار»، نه «خالی کن»؛ [busy] هم
  /// همین‌طور است تا تایپ در کادر، پرچم درخواستِ در جریان را پاک نکند.
  AssistantState _with({
    List<AssistantConversationSummary>? conversations,
    String? activeId,
    bool clearActiveId = false,
    List<AssistantChatMessage>? messages,
    String? draft,
    Set<String>? appliedActions,
    Set<String>? dismissedActions,
    Set<String>? failedActions,
    Set<String>? replayedActions,
    String? notice,
    bool? busy,
    ApiFailure? failure,
  }) {
    final current = _current;
    return AssistantState(
      conversations: conversations ?? current.conversations,
      activeId: clearActiveId ? null : (activeId ?? current.activeId),
      messages: messages ?? current.messages,
      draft: draft ?? current.draft,
      appliedActions: appliedActions ?? current.appliedActions,
      dismissedActions: dismissedActions ?? current.dismissedActions,
      failedActions: failedActions ?? current.failedActions,
      replayedActions: replayedActions ?? current.replayedActions,
      notice: notice,
      busy: busy ?? current.busy,
      failure: failure,
    );
  }
}

/// جایگزینی خلاصهٔ یک گفتگو در فهرست با نسخهٔ تازه‌اش (یا افزودنش).
List<AssistantConversationSummary> _mergeSummary(
  List<AssistantConversationSummary> conversations,
  AssistantConversationSummary summary,
) => <AssistantConversationSummary>[
  summary,
  ...conversations.where((row) => row.id != summary.id),
];

/// به‌روزرسانی خلاصهٔ گفتگوی باز بعد از دو نوبت تازه.
///
/// `messageCount` **تعداد نوبت** است، نه رفت‌وبرگشت — پس دقیقاً دو تا اضافه
/// می‌شود، نه یکی. اگر گفتگو در فهرست نبود (اولین نوبتِ یک گفتگوی تازه) یک خلاصهٔ
/// تازه از خودِ نوبت‌ها ساخته می‌شود تا فهرست آن را نشان دهد.
List<AssistantConversationSummary> _withTurns(
  List<AssistantConversationSummary> conversations, {
  required String conversationId,
  required List<AssistantTurn> turns,
}) {
  final now = DateTime.now().toUtc().toIso8601String();
  final title = conversationTitleFor(turns) ?? '';
  final index = conversations.indexWhere(
    (summary) => summary.id == conversationId,
  );
  if (index < 0) {
    return <AssistantConversationSummary>[
      AssistantConversationSummary(
        id: conversationId,
        title: title,
        messageCount: turns.length,
        createdAt: now,
        updatedAt: now,
      ),
      ...conversations,
    ];
  }
  return <AssistantConversationSummary>[
    for (var i = 0; i < conversations.length; i++)
      if (i == index)
        AssistantConversationSummary(
          id: conversations[i].id,
          // عنوان خالی را از روی همین نوبت‌ها پر می‌کنیم، وگرنه فهرست یک سطر
          // بی‌نام نشان می‌دهد.
          title: conversations[i].title.isNotEmpty
              ? conversations[i].title
              : title,
          messageCount: conversations[i].messageCount + turns.length,
          createdAt: conversations[i].createdAt,
          updatedAt: now,
        )
      else
        conversations[i],
  ];
}
