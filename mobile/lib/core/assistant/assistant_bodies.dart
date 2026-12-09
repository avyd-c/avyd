import 'package:avyd_mobile/core/assistant/assistant_models.dart';

// ─────────────────────────────────────────────────────────────────────────────
// بدنهٔ دقیق دو درخواست نوشتنی دستیار — آینهٔ `docs/05-api/assistant-tools.md` §۳.۲
// و §۶. این فایل خالص است: نه ویجت، نه I/O و نه `BuildContext`، پس مجموعهٔ
// کلیدهایش را می‌شود در `test/core/assistant/` دقیقاً اندازه گرفت.
//
// قاعدهٔ `forbidNonWhitelisted` بکاند یعنی یک کلید اضافه = ۴۰۰. به همین دلیل
// کلیدها با `if` اضافه میشوند، نه با مقدار `null`: سرور `conversationId` و
// `actionId` اختیاری را «حذفشده» میخواهد، نه `null`.
// ─────────────────────────────────────────────────────────────────────────────

/// بدنهٔ `POST /assistant/message` — دقیقاً `{prompt, conversationId?}`.
///
/// متن اینجا trim میشود تا همان رشتهای فرستاده شود که کارتِ خوشبینانه نشان
/// میدهد. `history` عمداً نیست: از موج ۱ تاریخچه روی سرور است و یک فیلد اضافه
/// از سوی بکاند ۴۰۰ میگیرد (بخش ۶ قرارداد).
Map<String, dynamic> buildMessageBody(String prompt, String? conversationId) =>
    <String, dynamic>{
      'prompt': prompt.trim(),
      if (conversationId != null && conversationId.isNotEmpty)
        'conversationId': conversationId,
    };

/// بدنهٔ `POST /assistant/execute` — دقیقاً شش کلید مجاز قرارداد.
///
/// [args] همان نقشهای است که کنترلر از `draft.args` ساخته (چهرهٔ ۲b رسپی)؛
/// کپی نمیشود تا retry دقیقاً همان آرگومانها را بفرستد.
///
/// `confirmationText` فقط برای پیشنهاد `risk=3` و فقط وقتی کاربر عبارت دقیق را
/// وارد کرده اضافه میشود. برای risk پایینتر حتی اگر متنی پس داده شود، کلید
/// فرستاده نمیشود (سرور آن را در DTO نمیپذیرد).
Map<String, dynamic> buildExecuteBody(
  AssistantActionDraft draft,
  Map<String, dynamic> args,
  String? conversationId, [
  String? confirmationText,
]) => <String, dynamic>{
  'tool': draft.tool,
  'args': args,
  // `false` یک ۴۰۰ صریح است؛ پیشنهادی که فقط رندر شده خودش اجرا نمیشود.
  'confirmation': true,
  if (conversationId != null && conversationId.isNotEmpty)
    'conversationId': conversationId,
  // کلید idempotency همان نوبت؛ سرور تکرارش را بدون نوشتن ۲۰۰ میدهد.
  // پیشنهاد قدیمی این کلید را ندارد و از مسیر قدیمی اجرا میشود.
  if (draft.actionId != null && draft.actionId!.isNotEmpty)
    'actionId': draft.actionId,
  if (draft.needsConfirmationText &&
      confirmationText != null &&
      confirmationText.isNotEmpty)
    'confirmationText': confirmationText,
};
