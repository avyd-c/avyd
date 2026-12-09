import 'package:equatable/equatable.dart';

import 'package:avyd_mobile/core/assistant/assistant_models.dart';
import 'package:avyd_mobile/core/format/persian_format.dart';

// ─────────────────────────────────────────────────────────────────────────────
// منطق خالص تاریخچهٔ گفتگو.
//
// آینهٔ `store/assistant/` در وب: همان‌جا هم «پیام» از «نوبتِ ذخیره‌شده» جدا
// می‌شود و همان تبدیلِ سمت کلاینت (تیک زدن → چهرهٔ execute) اینجا خالص است.
//
// چرا این فایل وجود دارد و داخل `build()` نیست: شرطِ پذیرشِ «نمایش درستی» این
// است که گفتگوی **بارگذاری‌شده** دقیقاً مثل همان لحظه‌ای که زنده ساخته شد دیده
// شود. آن یعنی کارت گزارش و کارت تأیید باید از `unknown` JSON سرور دوباره
// ساخته شوند — و این کار باید قابل تست باشد، نه فقط قابل مشاهده.
//
// ⚠️ هیچ متن نمایشی فارسی اینجا نیست (قاعدهٔ `mobile/AGENTS.md` §۶): جای خالی
// عنوان، `null` برمی‌گرداند و UI با `l10n.assistantUntitled` ترجمه‌اش می‌کند.
// تنها استثنا قالب عددی است، که آینهٔ `libs/price.ts` وب است.
// ─────────────────────────────────────────────────────────────────────────────

/// جداکنندهٔ اعشار فارسی (`٬` برای هزارگان، `٫` برای اعشار).
const String _persianDecimalSeparator = '٫';

/// حداکثر طول عنوانی که از متن یک نوبت ساخته می‌شود.
///
/// یک فهرست گفتگو جای «سلام، امروز فروش چطور بود و کدام آیتم کم‌فروش‌تر است
/// دیروز نسبت به هفتهٔ قبل چطور بود» ندارد؛ عنوان باید یک خط بماند.
const int assistantTitleMaxLength = 40;

/// یک پیامِ قابل رندر.
///
/// جدا از [AssistantTurn] است چون `id` دارد (کلید ویجت و وضعیت محلیِ چک‌باکس‌ها)
/// و چون نوبت‌های زندهٔ همین نشست هم به همان شکل به آن تبدیل می‌شوند.
class AssistantChatMessage extends Equatable {
  const AssistantChatMessage({
    required this.id,
    required this.role,
    required this.text,
    required this.createdAt,
    this.report,
    this.action,
    this.actionStatus,
  });

  factory AssistantChatMessage.fromTurn(
    AssistantTurn turn, {
    required String id,
  }) => AssistantChatMessage(
    id: id,
    role: turn.role,
    text: turn.text,
    createdAt: turn.createdAt,
    // کارت دوباره از همان JSON ذخیره‌شده ساخته می‌شود ⇒ گفتگوی بارگذاری‌شده
    // همان کارتی را دارد که موقع تولیدش دیده شد.
    report: turn.report,
    action: turn.action,
    actionStatus: turn.actionStatus,
  );

  final String id;
  final AssistantRole role;
  final String text;
  final String createdAt;

  /// کارت گزارش خواندنی؛ `null` یعنی این نوبت کارتی نداشته.
  final AssistantReport? report;

  /// کارت تأیید نوشتنی؛ `null` یعنی این نوبت پیشنهادی نداشته.
  final AssistantActionDraft? action;

  /// نتیجهٔ ثبت‌شدهٔ سرور برای همین پیشنهاد؛ `null` یعنی هنوز بی‌نتیجه است.
  ///
  /// این تنها راهِ «تصمیم گرفته‌شده» برای **گفتگوی بارگذاری‌شده** است؛
  /// `appliedActions`/`dismissedActions` فقط نشست جاری را می‌دانند.
  final String? actionStatus;

  bool get isDecided => actionStatus != null;

  DateTime? get createdAtDate => DateTime.tryParse(createdAt);

  @override
  List<Object?> get props => <Object?>[
    id,
    role,
    text,
    createdAt,
    report,
    action,
    actionStatus,
  ];
}

/// نوبت‌های ذخیره‌شده → پیام‌های قابل رندر.
///
/// [idPrefix] جدا از شمارهٔ ترتیب است تا دو نوبتِ **زندهٔ همین نشست** که به انتهای
/// فهرست اضافه می‌شوند با نوبت‌های بارگذاری‌شده قاطی نشوند؛ `id` باید در طول
/// عمر یک گفتگو ثابت بماند وگرنه چک‌باکس‌های هر کارت از نو ریست می‌شوند.
List<AssistantChatMessage> turnsToMessages(
  List<AssistantTurn> turns, {
  String idPrefix = 'turn',
}) => <AssistantChatMessage>[
  for (var index = 0; index < turns.length; index++)
    AssistantChatMessage.fromTurn(
      turns[index],
      // پیشوند ممکن است خودش با `-` تمام شده باشد (کنترلر برای نوبت‌های زنده
      // پیشوندِ تازه با `-` می‌سازد). دوباره `-` نگذاریم.
      id: '$idPrefix${idPrefix.endsWith('-') ? '' : '-'}$index',
    ),
];

/// چهرهٔ **execute** رسپی (بخش ۲b قرارداد) از روی بلوک حل‌شده و تیک‌های مالک.
///
/// قاعده‌ها، خط‌به‌خط از همان جدول بخش ۲b:
///
/// - سطر **تطبیق‌یافته** `inventoryItemId` می‌فرستد و **هیچ** `createIfMissing`
///   ندارد (داشتن هر دو ۴۰۰ است).
/// - سطر **نامتطابق** `createIfMissing` می‌فرستد و `inventoryItemId` ندارد
///   (نبودنش ۴۰۰ است).
/// - ترتیب آرایه **همان ترتیب مدل** می‌ماند، چون `upsertRecipe` هم با همین
///   ترتیب صدور می‌کند.
///
/// [create] کلید `create` است: اگر مالک رسپی را رد کرده باشد، نتیجه `null` است
/// و فراخوان باید کلید `recipe` را از `args` **حذف** کند — نه اینکه `create:
/// false` بفرستد. دلیل: `create: false` هنوز آرایه را اعتبارسنجی می‌کند و شکل
/// ۲a (که `suggested` دارد) را نمی‌پذیرد؛ در حالی که «بدون recipe» دقیقاً همان
/// مسیری است که بخش ۵ بند ۱ برایش تعریف کرده: فقط خود آیتم ساخته می‌شود.
Map<String, dynamic>? toExecuteRecipe(
  AssistantRecipeBlock block, {
  required bool create,
  required Set<String> createMissingNames,
}) {
  if (!create || block.ingredients.isEmpty) {
    return null;
  }

  return <String, dynamic>{
    'create': true,
    'ingredients': <Map<String, dynamic>>[
      for (final ingredient in block.ingredients)
        if (ingredient.inventoryItemId case final String id)
          // تطبیق‌یافته: فقط id. سرور خودش مالکیتش را دوباره چک می‌کند.
          <String, dynamic>{
            'name': ingredient.name,
            'qty': ingredient.qty,
            'unit': ingredient.unit,
            'inventoryItemId': id,
          }
        else
          // نامتطابق: فقط createIfMissing، و دقیقاً همان چیزی که مالک تیک زده.
          <String, dynamic>{
            'name': ingredient.name,
            'qty': ingredient.qty,
            'unit': ingredient.unit,
            'createIfMissing': createMissingNames.contains(ingredient.name),
          },
    ],
  };
}

/// آیا این پیشنهاد همین حالا قابل تأیید یا رد است؟
///
/// یک درخواست در جریان ([busy]) یعنی دکمه‌ها باید خاموش بمانند: بدون این گارد،
/// دوبار تپِ سریع دو `POST /assistant/execute` می‌فرستاد و قیمت/موجودی دو بار
/// تغییر می‌کرد. تصمیم‌گرفته‌شده‌بودن هم همین‌جا بسته می‌شود تا کارتِ
/// بارگذاری‌شدهٔ اجراشده دوباره تأییدشدنی نباشد.
bool canConfirmAction({
  required bool busy,
  required bool applied,
  required bool dismissed,
  required String? actionStatus,
  int risk = 1,
  String? expiresAt,
  String? confirmationText,
  String? typedConfirmation,
  DateTime? now,
}) {
  if (busy || applied || dismissed || actionStatus != null) {
    return false;
  }
  if (expiresAt != null) {
    final expiry = DateTime.tryParse(expiresAt);
    if (expiry != null && (now ?? DateTime.now()).isAfter(expiry)) {
      return false;
    }
  }
  // L3: عبارت سرور باید دقیقاً تایپ شود. نبودن متن در draft (دادهٔ قدیمی/خراب)
  // هم کارت را میبندد — ارسال بدون آن ۴۰۰ است.
  if (risk == 3) {
    if (confirmationText == null ||
        confirmationText.isEmpty ||
        typedConfirmation != confirmationText) {
      return false;
    }
  }
  return true;
}

/// آیا پیشنهاد منقضی شده است؟ ISO خراب مثل «پیشنهاد قدیمی» بیانقضاء میماند —
/// یک سطر ناقص نباید کارت را برای همیشه ببندد (قاعدهٔ خواندنِ total مدلها).
bool isActionExpired(AssistantActionDraft action, DateTime now) {
  final expiry = action.expiresAtDate;
  return expiry != null && now.isAfter(expiry);
}

/// آیا دکمهٔ «تلاش دوباره» مجاز است؟ فقط پیشنهادِ failed و درحالیکه همان
/// گاردهای تأیید برقرارند. retry همان draft (و همان `actionId`/args) را پس
/// میفرستد — این تابع فقط اجازهاش را میدهد.
bool canRetryAction({
  required bool failed,
  required bool busy,
  required bool applied,
  required bool dismissed,
  required String? actionStatus,
  int risk = 1,
  String? expiresAt,
  String? confirmationText,
  String? typedConfirmation,
  DateTime? now,
}) =>
    failed &&
    canConfirmAction(
      busy: busy,
      applied: applied,
      dismissed: dismissed,
      actionStatus: actionStatus,
      risk: risk,
      expiresAt: expiresAt,
      confirmationText: confirmationText,
      typedConfirmation: typedConfirmation,
      now: now,
    );

/// شکستِ گذرا پیشنهاد را **failed** میکند، نه dismissed. کارت میماند و همان
/// `actionId` دوباره قابل ارسال است.
Set<String> markActionFailed(Set<String> failedActions, String messageId) =>
    <String>{...failedActions, messageId};

/// پاک کردن نشان failed بعد از موفقیت یا رد — مجموعهٔ ورودی دستکاری نمیشود.
Set<String> clearActionFailed(Set<String> failedActions, String messageId) {
  final next = <String>{...failedActions};
  next.remove(messageId);
  return next;
}

/// عنوان یک گفتگو، وقتی سرور عنوانی نداده باشد.
///
/// از **اولین نوبت خودِ مالک** ساخته می‌شود (نه از پاسخ دستیار، که جملهٔ
/// توضیحی است) و در یک خط و زیر [assistantTitleMaxLength] بریده می‌شود.
///
/// `null` یعنی «گفتگو هیچ نوبت قابل عنوانی ندارد» — و این توکن است، نه متن:
/// UI آن را با `l10n.assistantUntitled` ترجمه می‌کند.
String? conversationTitleFor(List<AssistantTurn> turns) {
  for (final turn in turns) {
    if (turn.role != AssistantRole.user) {
      continue;
    }
    final text = turn.text.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (text.isEmpty) {
      continue;
    }
    return text.length <= assistantTitleMaxLength
        ? text
        : '${text.substring(0, assistantTitleMaxLength)}…';
  }
  return null;
}

/// کلید ترکیبی برای وضعیت سوییچ‌ها/چک‌باکس‌های یک کارت دستیار.
///
/// `messageId` در هر گفتگو از `turn-0` شروع می‌شود، پس کلید صرف `messageId`
/// بین گفتگوها تصادم می‌کند. این تابع `conversationId` و `messageId` را به
/// یک کلید واحد و پایدار تبدیل می‌کند. اگر گفتگویی هنوز id نداشته باشد
/// (null یا خالی)، فقط `messageId` برگردانده می‌شود.
String assistantSwitchKey(String? conversationId, String messageId) {
  if (conversationId == null || conversationId.isEmpty) {
    return messageId;
  }
  return '$conversationId::$messageId';
}

/// نام‌هایی که چک‌باکس‌هایشان از ابتدا **تیک خورده** است.
///
/// پیش‌فرض عمداً «بله» است: یک رسپی که نیمی از ماده‌هایش ساخته نمی‌شود هم
/// رسپی نیست، و مالک هر کدام را می‌تواند خاموش کند.
Set<String> defaultCreateMissingNames(AssistantRecipeBlock block) =>
    block.missingNames;

/// `qty` مدل را برای نمایش می‌خواند: `2.0` می‌شود «۲» و `0.5` می‌ماند «۰٫۵».
///
/// `Intl.NumberFormat` را اینجا عمداً به کار نمی‌بریم چون خروجی‌اش به locale
/// وابسته است و تست باید بتواند دقیقاً همان رشته را انتظار دارد — همان دلیلی که
/// `persian_format.dart` هم دستی گروه‌بندی می‌کند.
String quantityText(double qty) {
  if (qty == qty.roundToDouble()) {
    return toPersianDigits(qty.toStringAsFixed(0));
  }
  final trimmed = qty
      .toStringAsFixed(3)
      .replaceFirst(RegExp(r'0+$'), '')
      .replaceFirst(RegExp(r'\.$'), '');
  return toPersianDigits(trimmed).replaceAll(
    '.',
    _persianDecimalSeparator,
  );
}
