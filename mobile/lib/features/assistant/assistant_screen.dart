import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/app/l10n_ext.dart';
import 'package:avyd_mobile/app/theme_controller.dart';
import 'package:avyd_mobile/core/assistant/assistant_history.dart';
import 'package:avyd_mobile/core/assistant/assistant_models.dart';
import 'package:avyd_mobile/core/auth/session_controller.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';
import 'package:avyd_mobile/core/theme/app_theme.dart';
import 'package:avyd_mobile/features/assistant/assistant_controller.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

// ─────────────────────────────────────────────────────────────────────────────
// صفحهٔ گفتگوی دستیار.
//
// این صفحه **هیچ state سروری** ندارد: تنها منبع حقیقت `assistantControllerProvider`
// است و هر خطا از `state.failure` می‌آید و با `localizeFailure` ترجمه می‌شود. هیچ
// `try/catch` و هیچ فراخوانی شبکه‌ای در این فایل نیست — دقیقاً مثل صفحهٔ ورود.
//
// تنها چیزی که **محلی** می‌ماند، وضعیت فرم است: باز/بسته بودن نوار گفتگوها، متنِ
// کادر نوشتن (آینهٔ `state.draft`) و وضعیت چک‌باکس‌های هر کارت تأیید. چک‌باکس‌ها با
// کلید `id` پیام نگه داشته می‌شوند، وگرنه با هر rebuild از نو ریست می‌شدند.
// ─────────────────────────────────────────────────────────────────────────────

/// کمترین فاصله‌ای که از انتهای فهرست، اسکول خودکار را انجام می‌دهد.
///
/// یعنی اگر مالک کمی بالاتر رفته باشد، پیام تازه زیر انگشتش جا نمی‌شود؛ ولی اسکول
/// هم بی‌اجازه او را پایین نمی‌کشد.
const double _autoScrollSlack = 48;

/// سقف ارتفاع فهرست گفتگوها، وقتی صفحه به‌اندازهٔ کافی بلند است.
///
/// ارتفاع واقعی از `LayoutBuilder` می‌آید و این فقط سقف است.
const double _pickerListMaxHeight = 240;

typedef _OnToggleCreate = void Function(String messageId, bool value);
typedef _OnToggleMissing =
    void Function(String messageId, String name, bool value);
typedef _OnConfirmAction =
    void Function(
      AssistantChatMessage message,
      bool create,
      Set<String> createMissing,
    );

class AssistantScreen extends ConsumerStatefulWidget {
  const AssistantScreen({super.key});

  @override
  ConsumerState<AssistantScreen> createState() => _AssistantScreenState();
}

class _AssistantScreenState extends ConsumerState<AssistantScreen> {
  final ScrollController _messages = ScrollController();
  final TextEditingController _composer = TextEditingController();

  /// عبارت تأیید L3 که مالک تایپ کرده — با کلید ترکیبی گفتگو/پیام، تا رفتن به
  /// گفتگوی دیگریمتنِ تأیید پیشنهاد دیگری را به جای نیاورد.
  final Map<String, String> _confirmationPhrases = <String, String>{};

  /// کنترلرهای کادر عبارت تأیید؛ یک بار ساخته میشوند تا با هر rebuild متنِ در
  /// حال تایپ کاربر پاک نشود.
  final Map<String, TextEditingController> _phraseControllers =
      <String, TextEditingController>{};

  TextEditingController _phraseController(String key) =>
      _phraseControllers.putIfAbsent(key, () => TextEditingController());

  /// باز بودن نوار فهرست گفتگوها.
  bool _pickerOpen = false;

  /// کلید `id` پیام → آیا «ساخت رسپی» روشن است. پیش‌فرض از خود پیشنهاد دستیار
  /// (`recipe.suggested`) می‌آید و تا وقتی مالک دستش نزده همان می‌ماند.
  final Map<String, bool> _createRecipe = <String, bool>{};

  /// کلید `id` پیام → نام ماده‌هایی که چک‌باکسشان تیک دارد.
  ///
  /// پیش‌فرض «تیک خورده» است (`defaultCreateMissingNames`): رسپی‌ای که نیمی از
  /// ماده‌هایش ساخته نمی‌شود، رسپی نیست.
  final Map<String, Set<String>> _createMissing = <String, Set<String>>{};

  AssistantController get _controller =>
      ref.read(assistantControllerProvider.notifier);

  @override
  void dispose() {
    _messages.dispose();
    _composer.dispose();
    for (final controller in _phraseControllers.values) {
      controller.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final providerState = ref.watch(assistantControllerProvider);
    final state = providerState.asData?.value ?? const AssistantState();
    // «در جریان» یعنی یا خودِ build اولیه، یا یکی از متدهای نوتیفایکر.
    final busy = providerState.isLoading || state.busy;

    // دو چیز از بیرون می‌آیند و باید به ویجت برسند: متنی که سرور برگردانده (پیام خطا
    // و پیام موفقیت) و تعداد پیام‌ها (اسکول خودکار).
    ref.listen(assistantControllerProvider, (previous, next) {
      final previousState = previous?.asData?.value;
      final nextState = next.asData?.value;

      // متنِ از دست رفتهٔ یک ارسال ناموفق به کادر برمی‌گردد — ولی فقط وقتی کاربر
      // چیزی تایپ نکرده، تا نوشتهٔ در جریان او پاک نشود.
      final draft = nextState?.draft ?? '';
      if (draft.isNotEmpty && _composer.text.isEmpty) {
        _composer.value = TextEditingValue(
          text: draft,
          selection: TextSelection.collapsed(offset: draft.length),
        );
      }

      if (previousState?.messages.length != nextState?.messages.length) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToEnd());
      }
    });

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.assistantTitle),
        actions: <Widget>[
          IconButton(
            tooltip: l10n.assistantTooltipConversations,
            onPressed: busy
                ? null
                : () => setState(() => _pickerOpen = !_pickerOpen),
            icon: Icon(_pickerOpen ? Icons.close : Icons.forum_outlined),
          ),
          IconButton(
            tooltip: l10n.actionSwitchTheme,
            onPressed: () => ref.read(themeModeProvider.notifier).toggle(),
            icon: Icon(
              ref.watch(themeModeProvider) == ThemeMode.dark
                  ? Icons.light_mode
                  : Icons.dark_mode,
            ),
          ),
          IconButton(
            tooltip: l10n.actionLogout,
            onPressed: () async {
              final confirmed = await showDialog<bool>(
                context: context,
                builder: (dialogContext) => AlertDialog(
                  title: Text(l10n.actionLogout),
                  actions: <Widget>[
                    TextButton(
                      onPressed: () =>
                          Navigator.of(dialogContext).pop(false),
                      child: Text(l10n.actionCancel),
                    ),
                    FilledButton(
                      onPressed: () =>
                          Navigator.of(dialogContext).pop(true),
                      child: Text(l10n.actionLogout),
                    ),
                  ],
                ),
              );
              if (!mounted || confirmed != true) {
                return;
              }
              await ref.read(sessionControllerProvider.notifier).logout();
            },
            icon: const Icon(Icons.logout, size: 20),
          ),
        ],
      ),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            // نوارِ گفتگوها سهمی از ارتفاع **واقعی** بدنه می‌گیرد، نه عددی ثابت:
            // صفحه‌کلید که بالا بیاید و ارتفاع کم شود، فهرست کوتاه می‌شود وگرنه کل
            // صفحه به overflow می‌افتد.
            // `clamp` روی `num` برمی‌گردد، پس `toDouble` لازم است.
            final pickerListMax = (constraints.maxHeight * 0.4).clamp(
              0.0,
              _pickerListMaxHeight,
            ).toDouble();
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (state.failure != null)
                  _Banner(
                    message: localizeFailure(l10n, state.failure!),
                    icon: Icons.error_outline,
                    color: AppColors.danger,
                    closeLabel: l10n.actionDismissNotice,
                    onClose: _controller.clearFailure,
                  ),
                if (state.notice != null)
                  _Banner(
                    message: state.notice!,
                    icon: Icons.check_circle_outline,
                    color: AppColors.successFor(theme.brightness),
                    closeLabel: l10n.actionDismissNotice,
                    onClose: _controller.clearNotice,
                  ),
                if (_pickerOpen)
                  _ConversationPicker(
                    conversations: state.conversations,
                    activeId: state.activeId,
                    enabled: !busy,
                    listMaxHeight: pickerListMax,
                    onNew: _newConversation,
                    onRefresh: _refreshConversations,
                    onSelect: _openConversation,
                    onDelete: _confirmDelete,
                  ),
                Expanded(
                  // در حین باز کردن گفتگوی تازه، پیام‌های گفتگوی قبلی از state
                  // پاک شده‌اند؛ پیام‌خالیِ «هنوز پیامی ندارد» را نشان ندهیم.
                  child: providerState.isLoading ||
                          (busy && state.messages.isEmpty)
                      ? const Center(child: CircularProgressIndicator())
                      : _buildMessages(l10n, theme, state, busy),
                ),
                _Composer(
                  controller: _composer,
                  enabled: !busy && state.draft.trim().isNotEmpty,
                  hint: l10n.assistantComposerHint,
                  busy: busy,
                  sendLabel: l10n.actionSend,
                  onChanged: _controller.setDraft,
                  onSend: _send,
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  // ── پیام‌ها ─────────────────────────────────────────────────────────────────

  Widget _buildMessages(
    AppLocalizations l10n,
    ThemeData theme,
    AssistantState state,
    bool busy,
  ) {
    if (state.messages.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                Icons.auto_awesome_outlined,
                color: AppColors.textMutedFor(theme.brightness),
                size: 32,
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                l10n.assistantNoMessages,
                style: theme.textTheme.titleMedium,
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                l10n.assistantIntro,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: AppColors.textMutedFor(theme.brightness),
                ),
                textAlign: TextAlign.center,
              ),
            ],
          ),
        ),
      );
    }

    return ListView.builder(
      controller: _messages,
      padding: const EdgeInsets.all(AppSpacing.lg),
      itemCount: state.messages.length,
      itemBuilder: (context, index) {
        final message = state.messages[index];
        final recipe = message.action?.recipe;
        final switchKey = assistantSwitchKey(state.activeId, message.id);
        return _MessageBubble(
          message: message,
          authorLabel: l10n.assistantReplyAuthor,
          busy: busy,
          applied: state.appliedActions.contains(message.id),
          dismissed: state.dismissedActions.contains(message.id),
          failed: state.failedActions.contains(message.id),
          replayed: state.replayedActions.contains(message.id),
          typedConfirmation: _confirmationPhrases[switchKey] ?? '',
          phraseController: _phraseController(switchKey),
          onPhraseChanged: (value) => setState(() {
            _confirmationPhrases[switchKey] = value;
          }),
          createRecipe:
              _createRecipe[switchKey] ?? recipe?.suggested ?? false,
          createMissing:
              _createMissing[switchKey] ??
              (recipe == null
                  ? const <String>{}
                  : defaultCreateMissingNames(recipe)),
          onToggleCreate: _toggleCreate,
          onToggleMissing: _toggleMissing,
          onConfirm: _confirmAction,
          onDismiss: _dismissAction,
        );
      },
    );
  }

  void _scrollToEnd() {
    if (!mounted || !_messages.hasClients) {
      return;
    }
    final position = _messages.position;
    if (position.pixels < position.maxScrollExtent - _autoScrollSlack) {
      // مالک خودش بالا رفته؛ جابه‌جا کردنش یعنی خواندن چیزی که نمی‌خواست.
      return;
    }
    unawaited(
      _messages.animateTo(
        position.maxScrollExtent,
        duration: const Duration(milliseconds: 240),
        curve: Curves.easeOut,
      ),
    );
  }

  // ── گفتگوها ────────────────────────────────────────────────────────────────

  Future<void> _newConversation() async {
    setState(() => _pickerOpen = false);
    await _controller.startConversation();
  }

  Future<void> _openConversation(String id) async {
    setState(() => _pickerOpen = false);
    await _controller.selectConversation(id);
  }

  /// تازه‌کردن فهرست بدون دست زدن به پیام‌های گفتگوی باز.
  ///
  /// نوار باز می‌ماند: مالبر معمولاً دنبال گفتگوی تازه‌ای می‌گردد که لیست قدیمی
  /// نشان نمی‌دهد.
  Future<void> _refreshConversations() =>
      _controller.loadConversations();

  Future<void> _confirmDelete(AssistantConversationSummary summary) async {
    final l10n = AppLocalizations.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(l10n.assistantDeleteTitle),
        content: Text(l10n.assistantDeleteBody),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l10n.actionCancel),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l10n.actionDelete),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true) {
      return;
    }
    await _controller.deleteConversation(summary.id);
  }

  // ── کارت تأیید ─────────────────────────────────────────────────────────────

  void _toggleCreate(String messageId, bool value) {
    final activeId = ref
        .read(assistantControllerProvider)
        .asData
        ?.value
        .activeId;
    setState(
      () => _createRecipe[assistantSwitchKey(activeId, messageId)] = value,
    );
  }

  void _toggleMissing(String messageId, String name, bool value) {
    final activeId = ref
        .read(assistantControllerProvider)
        .asData
        ?.value
        .activeId;
    final key = assistantSwitchKey(activeId, messageId);
    setState(() {
      // عمداً کپی: مجموعهٔ پیش‌فرض از مدل می‌آید و نباید در ویجت دستکاری شود.
      final next = <String>{...?_createMissing[key]};
      if (value) {
        next.add(name);
      } else {
        next.remove(name);
      }
      _createMissing[key] = next;
    });
  }

  Future<void> _confirmAction(
    AssistantChatMessage message,
    bool create,
    Set<String> createMissing,
  ) async {
    final action = message.action;
    if (action == null) {
      return;
    }
    final activeId = ref
        .read(assistantControllerProvider)
        .asData
        ?.value
        .activeId;
    await _controller.confirmAction(
      action,
      create: create,
      createMissingNames: createMissing,
      messageId: message.id,
      // همان متنی که کادر L3 گرفته؛ سرور دقیقاً همان عبارت draft را میخواهد.
      confirmationText:
          _confirmationPhrases[assistantSwitchKey(activeId, message.id)],
    );
  }

  void _dismissAction(String messageId) {
    _controller.dismissAction(messageId);
  }

  // ── ارسال ──────────────────────────────────────────────────────────────────

  Future<void> _send() async {
    final text = _composer.text;
    if (text.trim().isEmpty) {
      return;
    }
    // کادر همین حالا خالی می‌شود؛ اگر سرور خطا داد، `state.draft` متن را برمی‌گرداند
    // و شنوندهٔ بالا دوباره می‌نویسدش.
    _composer.clear();
    await _controller.send(text);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// نوار فهرست گفتگوها
// ─────────────────────────────────────────────────────────────────────────────

class _ConversationPicker extends StatelessWidget {
  const _ConversationPicker({
    required this.conversations,
    required this.activeId,
    required this.enabled,
    required this.listMaxHeight,
    required this.onNew,
    required this.onRefresh,
    required this.onSelect,
    required this.onDelete,
  });

  final List<AssistantConversationSummary> conversations;
  final String? activeId;
  final bool enabled;

  /// سقف ارتفاع خودِ فهرست — از ارتفاع واقعی بدنه حساب شده تا صفحه‌کلید نوار را له
  /// نکند و کل صفحه به overflow نیفتد.
  final double listMaxHeight;

  final VoidCallback onNew;
  final VoidCallback onRefresh;
  final ValueChanged<String> onSelect;
  final ValueChanged<AssistantConversationSummary> onDelete;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);

    return Container(
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        border: Border(
          bottom: BorderSide(color: theme.colorScheme.outlineVariant),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.lg,
              AppSpacing.sm,
              AppSpacing.sm,
              AppSpacing.sm,
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    l10n.assistantConversations,
                    style: theme.textTheme.titleSmall,
                  ),
                ),
                TextButton.icon(
                  onPressed: enabled ? onNew : null,
                  icon: const Icon(Icons.add, size: 18),
                  label: Text(l10n.actionNewChat),
                ),
                IconButton(
                  tooltip: l10n.actionRefresh,
                  onPressed: enabled ? onRefresh : null,
                  icon: const Icon(Icons.refresh, size: 20),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          if (conversations.isEmpty)
            Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Text(
                l10n.assistantEmptyConversations,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: AppColors.textMutedFor(theme.brightness),
                ),
              ),
            )
          else
            ConstrainedBox(
              constraints: BoxConstraints(maxHeight: listMaxHeight),
              child: ListView.builder(
                shrinkWrap: true,
                padding: EdgeInsets.zero,
                itemCount: conversations.length,
                itemBuilder: (context, index) {
                  final summary = conversations[index];
                  final when = summary.updatedAtDate;
                  return ListTile(
                    dense: true,
                    selected: summary.id == activeId,
                    leading: const Icon(Icons.chat_bubble_outline, size: 20),
                    title: Text(
                      summary.title.isEmpty
                          ? l10n.assistantUntitled
                          : summary.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    subtitle: Text(
                      <String>[
                        when == null
                            ? summary.updatedAt
                            : formatRelativeTime(DateTime.now(), when),
                        l10n.assistantMessageCount(summary.messageCount),
                      ].join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    onTap: enabled ? () => onSelect(summary.id) : null,
                    trailing: IconButton(
                      tooltip: l10n.actionDelete,
                      onPressed: enabled ? () => onDelete(summary) : null,
                      icon: const Icon(Icons.delete_outline, size: 20),
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// یک نوبت گفتگو + کارت‌هایش
// ─────────────────────────────────────────────────────────────────────────────

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    required this.message,
    required this.authorLabel,
    required this.busy,
    required this.applied,
    required this.dismissed,
    required this.failed,
    required this.replayed,
    required this.typedConfirmation,
    required this.phraseController,
    required this.onPhraseChanged,
    required this.createRecipe,
    required this.createMissing,
    required this.onToggleCreate,
    required this.onToggleMissing,
    required this.onConfirm,
    required this.onDismiss,
  });

  final AssistantChatMessage message;
  final String authorLabel;

  /// درخواستی در جریان است؛ دکمه‌ها تا پایانش خاموش می‌مانند.
  final bool busy;

  /// نتیجهٔ **همین نشست** — گفتگوی بارگذاری‌شده از `actionStatus` می‌فهمد.
  final bool applied;
  final bool dismissed;
  final bool failed;
  final bool replayed;
  final String typedConfirmation;
  final TextEditingController phraseController;
  final ValueChanged<String> onPhraseChanged;

  final bool createRecipe;
  final Set<String> createMissing;
  final _OnToggleCreate onToggleCreate;
  final _OnToggleMissing onToggleMissing;
  final _OnConfirmAction onConfirm;
  final ValueChanged<String> onDismiss;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    // `unknown` مثل دستیار رندر می‌شود: حالت محتاطانه‌تر (پیام خودِ مالک نباید
    // به حساب سرور نوشته شود).
    final isOwner = message.role == AssistantRole.user;
    final hasCards = message.report != null || message.action != null;

    return Align(
      alignment: isOwner
          ? AlignmentDirectional.centerEnd
          : AlignmentDirectional.centerStart,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.9,
        ),
        child: Padding(
          padding: const EdgeInsets.only(bottom: AppSpacing.lg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              if (!isOwner)
                Padding(
                  padding: const EdgeInsets.only(bottom: AppSpacing.xs),
                  child: Text(
                    authorLabel,
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: AppColors.textMutedFor(theme.brightness),
                    ),
                  ),
                ),
              Container(
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: isOwner
                      ? theme.colorScheme.primary.withValues(alpha: 0.12)
                      : theme.colorScheme.surface,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(
                    color: isOwner
                        ? theme.colorScheme.primary.withValues(alpha: 0.35)
                        : theme.colorScheme.outlineVariant,
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    if (message.text.isNotEmpty)
                      Text(message.text, style: theme.textTheme.bodyMedium),
                    if (message.text.isNotEmpty && hasCards)
                      const SizedBox(height: AppSpacing.md),
                    // کارت‌ها باید تمام عرض حباب را بگیرند، وگرنه روی گوشی باریک
                    // سه‌ستونه می‌شوند.
                    if (message.report != null)
                      _ReportCard(report: message.report!),
                    if (message.report != null && message.action != null)
                      const SizedBox(height: AppSpacing.md),
                    if (message.action != null)
                      _ActionCard(
                        message: message,
                        busy: busy,
                        applied: applied,
                        dismissed: dismissed,
                        failed: failed,
                        replayed: replayed,
                        typedConfirmation: typedConfirmation,
                        phraseController: phraseController,
                        onPhraseChanged: onPhraseChanged,
                        createRecipe: createRecipe,
                        createMissing: createMissing,
                        onToggleCreate: (value) =>
                            onToggleCreate(message.id, value),
                        onToggleMissing: (name, value) =>
                            onToggleMissing(message.id, name, value),
                        onConfirm: (create, names) =>
                            onConfirm(message, create, names),
                        onDismiss: () => onDismiss(message.id),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// کارت گزارش خواندنی
// ─────────────────────────────────────────────────────────────────────────────

class _ReportCard extends StatelessWidget {
  const _ReportCard({required this.report});

  final AssistantReport report;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: theme.colorScheme.outlineVariant),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(report.title, style: theme.textTheme.titleSmall),
          if (report.period.isNotEmpty)
            Text(
              report.period,
              style: theme.textTheme.labelSmall?.copyWith(
                color: AppColors.textMutedFor(theme.brightness),
              ),
            ),
          if (report.metrics.isNotEmpty) ...<Widget>[
            const SizedBox(height: AppSpacing.md),
            LayoutBuilder(
              builder: (context, constraints) {
                // دو ستون روی گوشی باریک جا نمی‌شود؛ تعداد ستون از عرض واقعی
                // می‌آید، نه از حدس ما.
                final columns = constraints.maxWidth >= 240 ? 2 : 1;
                final tile =
                    (constraints.maxWidth - AppSpacing.sm * (columns - 1)) /
                    columns;
                return Wrap(
                  spacing: AppSpacing.sm,
                  runSpacing: AppSpacing.sm,
                  children: <Widget>[
                    for (final metric in report.metrics)
                      SizedBox(width: tile, child: _MetricTile(metric: metric)),
                  ],
                );
              },
            ),
          ],
          for (final row in report.rows) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            _ReportRowLine(row: row),
          ],
          if (report.footer != null) ...<Widget>[
            const SizedBox(height: AppSpacing.md),
            Text(
              report.footer!,
              style: theme.textTheme.labelSmall?.copyWith(
                color: AppColors.textMutedFor(theme.brightness),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _MetricTile extends StatelessWidget {
  const _MetricTile({required this.metric});

  final AssistantReportMetric metric;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    // `tone` ناشناخته (`null`) بی‌رنگ خنثی می‌ماند — رنگ جای حدس.
    final muted = AppColors.textMutedFor(theme.brightness);
    final tone = switch (metric.tone) {
      AssistantReportTone.up => AppColors.successFor(theme.brightness),
      AssistantReportTone.down => AppColors.dangerFor(theme.brightness),
      AssistantReportTone.flat || null => muted,
    };

    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.sm),
        color: tone.withValues(alpha: 0.12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            metric.label,
            style: theme.textTheme.labelSmall?.copyWith(color: tone),
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
          Text(
            metric.value,
            style: theme.textTheme.titleMedium,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          if (metric.delta != null)
            Text(
              metric.delta!,
              style: theme.textTheme.labelSmall?.copyWith(color: tone),
            ),
        ],
      ),
    );
  }
}

class _ReportRowLine extends StatelessWidget {
  const _ReportRowLine({required this.row});

  final AssistantReportRow row;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                row.label,
                style: theme.textTheme.labelMedium,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Text(row.value, style: theme.textTheme.labelMedium),
          ],
        ),
        const SizedBox(height: AppSpacing.xs),
        ClipRRect(
          borderRadius: BorderRadius.circular(AppRadius.pill),
          // `share` همیشه داخل ۰..۱۰۰ است (در مدل کلمپ می‌شود)، پس این مقدار هرگز
          // از بازهٔ نوار بیرون نمی‌رود.
          child: LinearProgressIndicator(
            value: row.shareFraction,
            minHeight: 6,
            backgroundColor: theme.colorScheme.outlineVariant,
          ),
        ),
      ],
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// کارت تأیید پیشنهاد نوشتنی + بلوک رسپی
// ─────────────────────────────────────────────────────────────────────────────

class _ActionCard extends StatelessWidget {
  const _ActionCard({
    required this.message,
    required this.busy,
    required this.applied,
    required this.dismissed,
    required this.failed,
    required this.replayed,
    required this.typedConfirmation,
    required this.phraseController,
    required this.onPhraseChanged,
    required this.createRecipe,
    required this.createMissing,
    required this.onToggleCreate,
    required this.onToggleMissing,
    required this.onConfirm,
    required this.onDismiss,
  });

  final AssistantChatMessage message;
  final bool busy;
  final bool applied;
  final bool dismissed;
  final bool failed;
  final bool replayed;
  final String typedConfirmation;
  final TextEditingController phraseController;
  final ValueChanged<String> onPhraseChanged;

  /// مقدار کلید «ساخت رسپی»؛ پیش‌فرض `recipe.suggested` است.
  final bool createRecipe;

  /// نام ماده‌هایی که چک‌باکسشان تیک دارد؛ پیش‌فرض همهٔ نامتطابق‌ها.
  final Set<String> createMissing;

  final ValueChanged<bool> onToggleCreate;
  final void Function(String name, bool value) onToggleMissing;
  final void Function(bool create, Set<String> names) onConfirm;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final action = message.action!;
    final recipe = action.recipe;

    // سه راهِ «تصمیم گرفته شده»: نتیجهٔ ثبت‌شدهٔ سرور روی گفتگوی بارگذاری‌شده، یا
    // نتیجهٔ همین نشست. بدون این سه‌گانه، کارتِ پیشنهادِ اجراشده دوباره دکمهٔ تأیید
    // نشان می‌داد و مالک دو بار قیمت آیتمش را عوض می‌کرد.
    final decided = applied || dismissed || replayed || message.isDecided;

    // «انجام شد» فقط نتیجهٔ همین نشست نیست: پیشنهادِ اجراشده‌ای که از سرور
    // بارگذاری می‌شود فقط `actionStatus` را دارد، و بدون این خط نشانِ «رد شد»
    // می‌گرفت.
    final approved = applied || message.actionStatus == 'applied';

    // همان گارد خالصی که کنترلر هم میخواند: UI و کنترلر هر دو «نه» میگویند اگر
    // پیشنهاد منقضی شده یا عبارت L3 دقیقاً وارد نشده باشد. failed مانع retry
    // نیست — فقط شکل دکمه را «تلاش دوباره» میکند.
    final now = DateTime.now();
    final expired = isActionExpired(action, now);
    final needsPhrase = action.needsConfirmationText;
    final canProceed = failed
        ? canRetryAction(
            failed: failed,
            busy: busy,
            applied: applied || replayed,
            dismissed: dismissed,
            actionStatus: message.actionStatus,
            risk: action.risk,
            expiresAt: action.expiresAt,
            confirmationText: action.confirmationText,
            typedConfirmation: typedConfirmation,
            now: now,
          )
        : canConfirmAction(
            busy: busy,
            applied: applied || replayed,
            dismissed: dismissed,
            actionStatus: message.actionStatus,
            risk: action.risk,
            expiresAt: action.expiresAt,
            confirmationText: action.confirmationText,
            typedConfirmation: typedConfirmation,
            now: now,
          );

    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: theme.colorScheme.outline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              const Icon(Icons.build_outlined, size: 18),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(action.title, style: theme.textTheme.titleSmall),
              ),
            ],
          ),
          if (action.description.isNotEmpty) ...<Widget>[
            const SizedBox(height: AppSpacing.xs),
            Text(action.description, style: theme.textTheme.bodySmall),
          ],
          if (action.changes.isNotEmpty) ...<Widget>[
            const SizedBox(height: AppSpacing.md),
            Text(
              l10n.assistantChanges,
              style: theme.textTheme.labelMedium?.copyWith(
                color: AppColors.textMutedFor(theme.brightness),
              ),
            ),
            for (final change in action.changes)
              Padding(
                padding: const EdgeInsets.only(top: AppSpacing.xs),
                child: Text.rich(
                  TextSpan(
                    children: <InlineSpan>[
                      TextSpan(text: '${change.label}: '),
                      if (change.from != null)
                        TextSpan(
                          text: '${change.from} ← ',
                          style: TextStyle(
                            color: AppColors.textMutedFor(theme.brightness),
                            decoration: TextDecoration.lineThrough,
                          ),
                        ),
                      TextSpan(text: change.to),
                    ],
                  ),
                  style: theme.textTheme.bodySmall,
                ),
              ),
          ],
          if (recipe != null) ...<Widget>[
            const SizedBox(height: AppSpacing.md),
            _RecipeBlock(
              recipe: recipe,
              create: createRecipe,
              createMissing: createMissing,
              enabled: !decided && !busy,
              onToggleCreate: onToggleCreate,
              onToggleMissing: onToggleMissing,
            ),
          ],
          const SizedBox(height: AppSpacing.md),
          // Replay: کارت بسته میشود ولی هیچ نشان «انجام شد» تازهای نمیگیرد.
          if (decided && !replayed)
            _DecisionChip(applied: approved)
          else if (!decided) ...<Widget>[
            if (failed) ...<Widget>[
              Row(
                children: <Widget>[
                  Icon(
                    Icons.error_outline,
                    color: AppColors.danger,
                    size: 18,
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      l10n.assistantActionFailed,
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: AppColors.dangerFor(theme.brightness),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
            ],
            Text(
              l10n.assistantConfirmHint,
              style: theme.textTheme.labelSmall?.copyWith(
                color: AppColors.textMutedFor(theme.brightness),
              ),
            ),
            if (needsPhrase) ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              TextField(
                controller: phraseController,
                onChanged: onPhraseChanged,
                minLines: 1,
                maxLines: 2,
                decoration: InputDecoration(
                  hintText: l10n.assistantConfirmationPhraseHint,
                  helperText: l10n.assistantConfirmationPhraseHelp(
                    action.confirmationText ?? '',
                  ),
                  helperMaxLines: 2,
                  isDense: true,
                ),
              ),
            ],
            if (action.expiresAt != null) ...<Widget>[
              const SizedBox(height: AppSpacing.xs),
              Text(
                expired
                    ? l10n.assistantActionExpired
                    : l10n.assistantActionExpires(
                        formatIsoDateTime(action.expiresAt!),
                      ),
                style: theme.textTheme.labelSmall?.copyWith(
                  color: expired
                      ? AppColors.dangerFor(theme.brightness)
                      : AppColors.textMutedFor(theme.brightness),
                ),
              ),
            ],
            const SizedBox(height: AppSpacing.sm),
            Row(
              children: <Widget>[
                Expanded(
                  child: FilledButton.icon(
                    onPressed: canProceed
                        ? () => onConfirm(createRecipe, createMissing)
                        : null,
                    icon: Icon(failed ? Icons.replay : Icons.check, size: 18),
                    label: Text(
                      failed ? l10n.actionRetry : l10n.actionConfirm,
                    ),
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: OutlinedButton(
                    onPressed: busy ? null : onDismiss,
                    child: Text(l10n.actionCancel),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// نشان «تصمیم گرفته شد» — جای دکمه‌ها، تا کارت هنوز خوانا بماند ولی دیگر اجرایی
/// نباشد.
///
/// عمداً دو حالت است نه سه: «رد شده» و «سرور گفته تصمیمی گرفته شده ولی
/// نمی‌گوید کدام» برای مالک یکی‌اند — پیشنهاد دیگر قابل اجرا نیست.
class _DecisionChip extends StatelessWidget {
  const _DecisionChip({required this.applied});

  final bool applied;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final color = applied
        ? AppColors.successFor(theme.brightness)
        : AppColors.textMutedFor(theme.brightness);

    return Row(
      children: <Widget>[
        Icon(
          applied ? Icons.check_circle : Icons.cancel_outlined,
          color: color,
          size: 18,
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            applied ? l10n.assistantActionApproved : l10n.assistantActionRejected,
            style: theme.textTheme.labelLarge?.copyWith(color: color),
          ),
        ),
      ],
    );
  }
}

/// بلوک رسپیِ حل‌شده — بخش ۳ `docs/05-api/assistant-tools.md`.
class _RecipeBlock extends StatelessWidget {
  const _RecipeBlock({
    required this.recipe,
    required this.create,
    required this.createMissing,
    required this.enabled,
    required this.onToggleCreate,
    required this.onToggleMissing,
  });

  final AssistantRecipeBlock recipe;
  final bool create;
  final Set<String> createMissing;
  final bool enabled;
  final ValueChanged<bool> onToggleCreate;
  final void Function(String name, bool value) onToggleMissing;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        // کلید رسپی گیتِ کل بلوک است: با خاموش شدنش، سطرهای ماده هم غیرفعال
        // می‌شوند (نه فقط چک‌باکس‌ها).
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          dense: true,
          value: create,
          onChanged: enabled ? onToggleCreate : null,
          title: Text(
            create
                ? l10n.assistantRecipeSuggested
                : l10n.assistantRecipeNotSuggested,
            style: theme.textTheme.titleSmall,
          ),
          subtitle: Text(
            l10n.assistantRecipeBuild,
            style: theme.textTheme.labelSmall?.copyWith(
              color: AppColors.textMutedFor(theme.brightness),
            ),
          ),
        ),
        if (recipe.reason.isNotEmpty) ...<Widget>[
          const SizedBox(height: AppSpacing.xs),
          Text(
            '${l10n.assistantRecipeReason}: ${recipe.reason}',
            style: theme.textTheme.bodySmall,
          ),
        ],
        const SizedBox(height: AppSpacing.sm),
        AnimatedOpacity(
          opacity: create ? 1 : 0.45,
          duration: const Duration(milliseconds: 150),
          child: IgnorePointer(
            ignoring: !create || !enabled,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                for (final ingredient in recipe.ingredients)
                  _IngredientRow(
                    ingredient: ingredient,
                    checked: createMissing.contains(ingredient.name),
                    onChanged: (value) => onToggleMissing(ingredient.name, value),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _IngredientRow extends StatelessWidget {
  const _IngredientRow({
    required this.ingredient,
    required this.checked,
    required this.onChanged,
  });

  final AssistantRecipeIngredient ingredient;
  final bool checked;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    // معیار «تطبیق» یکی‌بودنِ `inventoryItemId` است؛ `baseUnit` خالی هم یعنی
    // نامتطابق، پس واحد نمایشی از خود سطر می‌آید.
    final matched = ingredient.inventoryItemId != null;
    final unit = ingredient.baseUnit.isEmpty
        ? ingredient.unit
        : ingredient.baseUnit;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          // چک‌باکس فقط برای مادهٔ **نامتطابق** است؛ تطبیق‌یافته که دکمهٔ تأیید دارد
          // و سرور خودش مالکیت و موجودی‌اش را دوباره چک می‌کند.
          if (!matched)
            Checkbox(
              value: checked,
              onChanged: (value) => onChanged(value ?? false),
            ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(ingredient.name, style: theme.textTheme.bodyMedium),
                Text(
                  '${quantityText(ingredient.qty)} $unit',
                  style: theme.textTheme.labelMedium,
                ),
                if (matched)
                  Text(
                    l10n.assistantRecipeInStock(
                      '${quantityText(ingredient.currentStock)} $unit',
                    ),
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: AppColors.textMutedFor(theme.brightness),
                    ),
                  )
                else
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.center,
                    children: <Widget>[
                      Icon(
                        Icons.warning_amber_rounded,
                        size: 14,
                        color: AppColors.danger,
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      Expanded(
                        child: Text(
                          l10n.assistantRecipeMissing,
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: AppColors.dangerFor(theme.brightness),
                          ),
                        ),
                      ),
                      if (checked)
                        Flexible(
                          child: Text(
                            l10n.assistantRecipeAddToInventory,
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: AppColors.textMutedFor(theme.brightness),
                            ),
                          ),
                        ),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// نوار پیام و کادر نوشتن
// ─────────────────────────────────────────────────────────────────────────────

class _Banner extends StatelessWidget {
  const _Banner({
    required this.message,
    required this.icon,
    required this.color,
    required this.closeLabel,
    required this.onClose,
  });

  final String message;
  final IconData icon;
  final Color color;
  final String closeLabel;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Container(
      margin: const EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.sm,
        AppSpacing.lg,
        0,
      ),
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: color.withValues(alpha: 0.4)),
      ),
      child: Row(
        children: <Widget>[
          Icon(icon, color: color, size: 18),
          const SizedBox(width: AppSpacing.sm),
          Expanded(child: Text(message, style: theme.textTheme.bodySmall)),
          IconButton(
            tooltip: closeLabel,
            onPressed: onClose,
            icon: const Icon(Icons.close, size: 16),
          ),
        ],
      ),
    );
  }
}

class _Composer extends StatelessWidget {
  const _Composer({
    required this.controller,
    required this.enabled,
    required this.hint,
    required this.busy,
    required this.sendLabel,
    required this.onChanged,
    required this.onSend,
  });

  final TextEditingController controller;

  /// آیا دکمهٔ ارسال فعال است (متن خالی نباشد و درخواستی در جریان نباشد).
  final bool enabled;
  final String hint;
  final bool busy;
  final String sendLabel;
  final ValueChanged<String> onChanged;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        border: Border(
          top: BorderSide(color: Theme.of(context).colorScheme.outlineVariant),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: <Widget>[
          Expanded(
            child: TextField(
              controller: controller,
              enabled: !busy,
              minLines: 1,
              maxLines: 4,
              onChanged: onChanged,
              onSubmitted: enabled ? (_) => onSend() : null,
              decoration: InputDecoration(hintText: hint, isDense: true),
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          IconButton.filled(
            tooltip: sendLabel,
            onPressed: enabled ? onSend : null,
            icon: busy
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.send, size: 18),
          ),
        ],
      ),
    );
  }
}