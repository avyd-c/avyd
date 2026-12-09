import 'package:equatable/equatable.dart';

// ─────────────────────────────────────────────────────────────────────────────
// مدل‌های دستیار — آینهٔ `docs/05-api/assistant-tools.md`.
//
// این فایل **هیچ I/O، هیچ ویجتی و هیچ `BuildContext` ندارد**؛ همین است که اجازه
// می‌دهد `test/core/assistant/` بدون شبکه و بدون شبیه‌ساز UI اجرا شود.
//
// ⚠️ قاعدهٔ اصلی این فایل: `report` و `action` روی سرور **JSON ناشناخته** ذخیره
// می‌شوند (`conversation-assistant.dto.ts` — هر دو `unknown` روی DTO هستند).
// یعنی هیچ‌وقت نمی‌توانیم به شکل قطعی‌شان تکیه کنیم. پس هر مدل طوری نوشته شده
// که **کارت خراب را دور بریزد و متن را نگه دارد**، نه اینکه exception بدهد: یک
// سند قدیمی یا خراب نباید گفتگوی ذخیره‌شدهٔ صاحب کسب‌وکار را از کار بیندازد.
//
// به همین دلیل همهٔ خواندن‌ها از `_asText`/`_asNumber`/`_asBool` رد می‌شوند که
// هر ورودی ناشناخته‌ای را بی‌صدا به مقدار پیش‌فرض می‌برند، و `tryFromJson`ها فقط
// **شکل بیرونی** را چک می‌کنند (Map بودن + داشتن عنوان). هیچ‌جا `as` پرتاب‌کننده
// وجود ندارد، پس هیچ مسیری نمی‌تواند throw کند.
// ─────────────────────────────────────────────────────────────────────────────

/// نقش یک نوبت — `user | assistant`.
///
/// `unknown` را نگه می‌داریم چون مقدار روی سیم یک رشتهٔ آزاد است و نسخهٔ
/// ناشناخته‌ای از سرور نباید پیام خودِ صاحب کسب‌وکار را جعل کند؛ ناشناخته مثل
/// پاسخ دستیار رندر می‌شود، چون آن محتاط‌ترین حالت است.
enum AssistantRole {
  user,
  assistant,
  unknown;

  /// نام نقش روی سیم — `ASSISTANT_ROLES` در `message-assistant.dto.ts`.
  static AssistantRole fromWire(Object? raw) => switch (raw) {
    'user' => AssistantRole.user,
    'assistant' => AssistantRole.assistant,
    _ => AssistantRole.unknown,
  };
}

/// رنگ‌مایهٔ تغییر یک عدد در کارت گزارش.
enum AssistantReportTone {
  up,
  down,
  flat;

  /// نقشهٔ `tone` روی سیم؛ ورودی ناشناخته `null` می‌دهد (بی‌رنگ خنثی).
  static AssistantReportTone? fromWire(Object? raw) => switch (raw) {
    'up' => AssistantReportTone.up,
    'down' => AssistantReportTone.down,
    'flat' => AssistantReportTone.flat,
    _ => null,
  };
}

/// یک گفتگو در فهرست — `AssistantConversationSummaryResponse`.
///
/// `messageCount` **تعداد نوبت‌های ذخیره‌شده** است، نه تعداد رفت‌وبرگشت
/// (`conversation-assistant.dto.ts`). یعنی برای یک گفتگوی سالم همیشه زوج است و
/// هیچ کلاینتی حق ندارد بر دو تقسیمش کند.
class AssistantConversationSummary extends Equatable {
  const AssistantConversationSummary({
    required this.id,
    required this.title,
    required this.messageCount,
    required this.createdAt,
    required this.updatedAt,
  });

  factory AssistantConversationSummary.fromJson(Map<String, dynamic> json) =>
      AssistantConversationSummary(
        id: _asText(json['id']),
        title: _asText(json['title']),
        messageCount: _asInt(json['messageCount']),
        createdAt: _asText(json['createdAt']),
        updatedAt: _asText(json['updatedAt']),
      );

  final String id;
  final String title;
  final int messageCount;

  /// ISO-8601. هرگز `Date` و هرگز epoch میلی‌ثانیه.
  final String createdAt;
  final String updatedAt;

  DateTime? get createdAtDate => DateTime.tryParse(createdAt);

  DateTime? get updatedAtDate => DateTime.tryParse(updatedAt);

  @override
  List<Object?> get props => <Object?>[
    id,
    title,
    messageCount,
    createdAt,
    updatedAt,
  ];
}

/// یک نوبت ذخیره‌شده — `AssistantTurnResponse`.
///
/// ترتیب آرایهٔ `messages` **قدیمیم‌ترین اول** است: همان ترتیبی که درخواست
/// بعدی `/assistant/message` آن را بازپخش می‌کند.
class AssistantTurn extends Equatable {
  const AssistantTurn({
    required this.role,
    required this.text,
    required this.createdAt,
    this.report,
    this.action,
    this.actionStatus,
  });

  /// کارت ناقص را دور می‌ریزد (`report`/`action` روی `null` می‌نشینند) ولی
  /// `text` — که قطعی است — را نگه می‌دارد.
  factory AssistantTurn.fromJson(Map<String, dynamic> json) => AssistantTurn(
    role: AssistantRole.fromWire(json['role']),
    text: _asText(json['text']),
    createdAt: _asText(json['createdAt']),
    report: AssistantReport.tryFromJson(json['report']),
    action: AssistantActionDraft.tryFromJson(json['action']),
    actionStatus: _asTextOrNull(json['actionStatus']),
  );

  final AssistantRole role;
  final String text;
  final String createdAt;

  /// فقط روی نوبتی که دستیار کارت گزارش چسباند.
  final AssistantReport? report;

  /// فقط روی نوبتی که دستیار پیشنهادِ نوشتن داد.
  final AssistantActionDraft? action;

  /// `'applied'` یا `'dismissed'`، و **کنار** `action` نه داخلش (بخش ۶ قرارداد).
  ///
  /// `null` یعنی «هنوز تصمیمی گرفته نشده» — و این با «حذف‌شده» فرق دارد، پس
  /// رشتهٔ خالی هم `null` می‌شود. بدون این فیلد، گفتگوی بارگذاری‌شده دوباره
  /// «تأیید و اجرا» را برای تغییری پیشنهاد می‌دهد که قبلاً اجرا شده.
  final String? actionStatus;

  /// آیا سرور نتیجهٔ این پیشنهاد را ثبت کرده است؟
  bool get isDecided => actionStatus != null;

  DateTime? get createdAtDate => DateTime.tryParse(createdAt);

  @override
  List<Object?> get props => <Object?>[
    role,
    text,
    createdAt,
    report,
    action,
    actionStatus,
  ];
}

/// یک گفتگو با همهٔ نوبت‌هایش — `AssistantConversationResponse`.
///
/// خلاصهٔ فهرست + `messages`؛ جدا نگه داشتنشان از خلاصه باعث می‌شود فهرست
/// گفتگوها سبک بماند و فقط گفتگوی باز کل پیام‌هایش را بگیرد.
class AssistantConversation extends Equatable {
  const AssistantConversation({
    required this.id,
    required this.title,
    required this.messageCount,
    required this.createdAt,
    required this.updatedAt,
    this.messages = const <AssistantTurn>[],
  });

  factory AssistantConversation.fromJson(Map<String, dynamic> json) =>
      AssistantConversation(
        id: _asText(json['id']),
        title: _asText(json['title']),
        messageCount: _asInt(json['messageCount']),
        createdAt: _asText(json['createdAt']),
        updatedAt: _asText(json['updatedAt']),
        messages: _asObjectList(
          json['messages'],
        ).map(AssistantTurn.fromJson).toList(growable: false),
      );

  final String id;
  final String title;
  final int messageCount;
  final String createdAt;
  final String updatedAt;

  /// قدیمیم‌ترین نوبت اول.
  final List<AssistantTurn> messages;

  /// همان گفتگو، برای نشاندن در فهرست بدون دور ریختن پیام‌ها.
  AssistantConversationSummary get summary => AssistantConversationSummary(
    id: id,
    title: title,
    messageCount: messageCount,
    createdAt: createdAt,
    updatedAt: updatedAt,
  );

  @override
  List<Object?> get props => <Object?>[
    id,
    title,
    messageCount,
    createdAt,
    updatedAt,
    messages,
  ];
}

/// یک عدد در کارت گزارش — `ReportMetric` وب.
class AssistantReportMetric extends Equatable {
  const AssistantReportMetric({
    required this.label,
    required this.value,
    this.delta,
    this.tone,
  });

  factory AssistantReportMetric.fromJson(Map<String, dynamic> json) =>
      AssistantReportMetric(
        label: _asText(json['label']),
        value: _asText(json['value']),
        delta: _asTextOrNull(json['delta']),
        tone: AssistantReportTone.fromWire(json['tone']),
      );

  /// برچسب آمادهٔ فارسی از سرور (`assistant-tools.ts` می‌سازد).
  final String label;

  /// مقدار آمادهٔ نمایش؛ رشته است نه عدد، چون سرور خودش قالب‌بندی کرده.
  final String value;

  /// تغییر نسبت به دورهٔ قبل، مثل «+۱۲٪»؛ `null` یعنی ندارد.
  final String? delta;

  final AssistantReportTone? tone;

  @override
  List<Object?> get props => <Object?>[label, value, delta, tone];
}

/// یک ردیف نواری داخل کارت گزارش — `ReportRow` وب.
///
/// `share` عرض نوار است (۰ تا ۱۰۰) و **نسبت به بزرگ‌ترین ردیف همان فهرست**
/// محاسبه می‌شود؛ پس ردیف‌های یک کارت باید واحد مشترک داشته باشند تا نوارها
/// معنی‌دار بمانند.
class AssistantReportRow extends Equatable {
  const AssistantReportRow({
    required this.label,
    required this.value,
    required this.share,
  });

  factory AssistantReportRow.fromJson(Map<String, dynamic> json) =>
      AssistantReportRow(
        label: _asText(json['label']),
        value: _asText(json['value']),
        // نوار هرگز بیرون از ۰..۱۰۰ نمی‌رود، حتی اگر سرور عدد دیگری داده باشد.
        share: _asDouble(json['share']).clamp(0, 100).toDouble(),
      );

  final String label;
  final String value;
  final double share;

  /// عرض نوار به‌صورت کسری ۰ تا ۱ — چیزی که `LinearProgressIndicator` می‌خواهد.
  double get shareFraction => share / 100;

  @override
  List<Object?> get props => <Object?>[label, value, share];
}

/// کارت گزارش خواندنی — `AssistantReport` وب.
class AssistantReport extends Equatable {
  const AssistantReport({
    required this.title,
    required this.period,
    this.metrics = const <AssistantReportMetric>[],
    this.rows = const <AssistantReportRow>[],
    this.footer,
  });

  factory AssistantReport.fromJson(Map<String, dynamic> json) =>
      AssistantReport(
        title: _asText(json['title']),
        period: _asText(json['period']),
        metrics: _asObjectList(
          json['metrics'],
        ).map(AssistantReportMetric.fromJson).toList(growable: false),
        rows: _asObjectList(
          json['rows'],
        ).map(AssistantReportRow.fromJson).toList(growable: false),
        footer: _asTextOrNull(json['footer']),
      );

  /// کارت خراب (`null`، رشته، یا بی‌عنوان) را دور می‌ریزد.
  ///
  /// عنوان شرطِ کافی است چون سرور روی هر سه ابزار خواندنی آن را پر می‌کند؛
  /// نبودنش یعنی این JSON آن چیزی نیست که ما می‌شناسیم، نه یک گزارش خالی.
  static AssistantReport? tryFromJson(Object? raw) {
    if (raw is! Map<String, dynamic>) {
      return null;
    }
    if (_asText(raw['title']).isEmpty) {
      return null;
    }
    return AssistantReport.fromJson(raw);
  }

  final String title;
  final String period;
  final List<AssistantReportMetric> metrics;
  final List<AssistantReportRow> rows;

  /// یادداشت انتهای کارت؛ روی هر ابزاری نیست.
  final String? footer;

  /// کارت بدون هیچ عددی چیزی برای گفتن ندارد.
  bool get isEmpty => metrics.isEmpty && rows.isEmpty;

  @override
  List<Object?> get props => <Object?>[
    title,
    period,
    metrics,
    rows,
    footer,
  ];
}

/// یک سطر «از چی به چی» در کارت تأیید — `AssistantActionChange` وب.
///
/// `from` روی سطر «رسپی» **غایب** است: برای رسپی «قبل» وجود ندارد
/// (بخش ۳ قرارداد).
class AssistantActionChange extends Equatable {
  const AssistantActionChange({
    required this.label,
    required this.to,
    this.from,
  });

  factory AssistantActionChange.fromJson(Map<String, dynamic> json) =>
      AssistantActionChange(
        label: _asText(json['label']),
        from: _asTextOrNull(json['from']),
        to: _asText(json['to']),
      );

  final String label;
  final String? from;
  final String to;

  @override
  List<Object?> get props => <Object?>[label, from, to];
}

/// بلوک رسپیِ **حل‌شده** روی پیشنهاد — بخش ۳ `assistant-tools.md`.
///
/// این با شکل سمت مدل (§۲a) فرق دارد: سرور در لحظهٔ پیشنهاد، هر مادهٔ اولیه را
/// با انبار مالک تطبیق داده و نتیجهٔ تطبیق را اینجا می‌گذارد تا مالک بدون یک
/// درخواست اضافه تصمیم بگیرد.
class AssistantRecipeBlock extends Equatable {
  const AssistantRecipeBlock({
    required this.suggested,
    required this.reason,
    this.ingredients = const <AssistantRecipeIngredient>[],
  });

  /// فقط روی شکلی که واقعاً قابل اجراست پذیرفته می‌شود: `ingredients` باید دست‌کم
  /// یک سطر **با نام** داشته باشد. سرور `minItems: 1` و `name` الزامی می‌خواهد،
  /// پس بلوکی که نتواند اجرا شود چیزی جز نویز نیست و دور ریخته می‌شود.
  static AssistantRecipeBlock? tryFromJson(Object? raw) {
    if (raw is! Map<String, dynamic>) {
      return null;
    }
    final ingredients = _asObjectList(
      raw['ingredients'],
    ).map(AssistantRecipeIngredient.fromJson).where(
      (ingredient) => ingredient.name.isNotEmpty,
    );
    if (ingredients.isEmpty) {
      return null;
    }
    return AssistantRecipeBlock(
      suggested: _asBool(raw['suggested']),
      reason: _asText(raw['reason']),
      ingredients: ingredients.toList(growable: false),
    );
  }

  /// رأی خود دستیار: «می‌ارزد رسپی ساخته شود یا نه».
  final bool suggested;

  /// یک جملهٔ فارسی از همان چیزی که مدل نوشته — دست‌نخورده رد می‌شود.
  final String reason;

  /// به همان ترتیبی که مدل نوشته، و همان ترتیبی که سرور اجرا می‌کند.
  final List<AssistantRecipeIngredient> ingredients;

  /// نام‌های ماده‌ای که در انبار پیدا نشد.
  Set<String> get missingNames => <String>{
    for (final ingredient in ingredients)
      if (ingredient.inventoryItemId == null) ingredient.name,
  };

  @override
  List<Object?> get props => <Object?>[suggested, reason, ingredients];
}

/// یک مادهٔ اولیهٔ حل‌شده — بخش ۳، `ingredients[]`.
class AssistantRecipeIngredient extends Equatable {
  const AssistantRecipeIngredient({
    required this.name,
    required this.qty,
    required this.unit,
    required this.matched,
    required this.currentStock,
    required this.baseUnit,
    required this.unitPrice,
    this.inventoryItemId,
  });

  factory AssistantRecipeIngredient.fromJson(Map<String, dynamic> json) {
    final rawId = _asText(json['inventoryItemId']);
    // قرارداد می‌گوید وقتی تطبیق نیست، `inventoryItemId` صریحاً `null` است —
    // نه حذف‌شده، نه رشتهٔ خالی. هر سه حالت را یکی می‌کنیم.
    final inventoryItemId = rawId.isEmpty ? null : rawId;

    return AssistantRecipeIngredient(
      name: _asText(json['name']),
      qty: _asDouble(json['qty']),
      unit: _asText(json['unit']),
      // «تطبیق داده شده» بدون id هیچ معنایی ندارد: سطری که id ندارد باید مثل
      // نامتطابق رفتار شود تا دکمهٔ تأیید چیزی نماند که سرور نتواند اجرا کند.
      matched: inventoryItemId != null && _asBool(json['matched']),
      inventoryItemId: inventoryItemId,
      currentStock: _asDouble(json['currentStock']),
      baseUnit: _asText(json['baseUnit']),
      unitPrice: _asDouble(json['unitPrice']),
    );
  }

  final String name;
  final double qty;

  /// واحد آزاد متنی است (`kg`، `g`، `عدد`)؛ اپ هیچ‌وقت حدسش نمی‌زند.
  final String unit;

  final bool matched;

  /// وقتی نامتطابق است **همیشه** `null` است.
  final String? inventoryItemId;

  final double currentStock;
  final String baseUnit;
  final double unitPrice;

  @override
  List<Object?> get props => <Object?>[
    name,
    qty,
    unit,
    matched,
    inventoryItemId,
    currentStock,
    baseUnit,
    unitPrice,
  ];
}

/// پیشنهادِ نوشتنی دستیار — `AssistantActionDraft` + بخش ۳ قرارداد.
///
/// `args` عیناً همان چیزی است که دستیار فرستاده و **دستور تلقی نمی‌شود**:
/// سرور موقع تأیید از نو اعتبارسنجی‌اش می‌کند.
class AssistantActionDraft extends Equatable {
  const AssistantActionDraft({
    required this.tool,
    required this.title,
    required this.description,
    required this.changes,
    required this.args,
    this.actionId,
    this.risk = 1,
    this.expiresAt,
    this.confirmationText,
    this.recipe,
  });

  factory AssistantActionDraft.fromJson(Map<String, dynamic> json) =>
      AssistantActionDraft(
        tool: _asText(json['tool']),
        title: _asText(json['title']),
        description: _asText(json['description']),
        changes: _asObjectList(
          json['changes'],
        ).map(AssistantActionChange.fromJson).toList(growable: false),
        args: _asObject(json['args']),
        actionId: _asTextOrNull(json['actionId']),
        risk: _asRisk(json['risk']),
        expiresAt: _asTextOrNull(json['expiresAt']),
        confirmationText: _asTextOrNull(json['confirmationText']),
        recipe: AssistantRecipeBlock.tryFromJson(json['recipe']),
      );

  /// یا `tool` ندارد یا `title` ندارد ⇒ این JSON پیشنهاد نیست، دورش بریز.
  static AssistantActionDraft? tryFromJson(Object? raw) {
    if (raw is! Map<String, dynamic>) {
      return null;
    }
    if (_asText(raw['tool']).isEmpty || _asText(raw['title']).isEmpty) {
      return null;
    }
    return AssistantActionDraft.fromJson(raw);
  }

  /// یکی از چهارده ابزار؛ برای اپ فقط «چه ابزاری» است، نه اجرایش.
  final String tool;

  final String title;
  final String description;

  /// پیش/پس؛ مالک پیش از تأیید دقیقاً می‌بیند چه چیزی عوض می‌شود.
  final List<AssistantActionChange> changes;

  /// آرگومان‌های propose، عیناً — تا کلاینت بعد از تیک زدن چهرهٔ execute را
  /// بسازد (بخش ۲b قرارداد).
  final Map<String, dynamic> args;

  /// کلید idempotency سرور برای همین پیشنهاد (بخش ۳ قرارداد).
  ///
  /// موقع تأیید در بدنهٔ `POST /assistant/execute` پس فرستاده می‌شود تا سرور
  /// همان نوبت را اتمیک claim کند و تأیید دوبارهٔ همان پیشنهاد چیزی ننویسد.
  /// پیشنهادهای قدیمی این کلید را ندارند و فقط یک بار از مسیر قدیمی اجرا می‌شوند.
  final String? actionId;

  /// سطح خطرِ سرور (`1|2|3`) — یا `1` برای پیشنهاد قدیمی که فیلد نداشته.
  ///
  /// مقدار بیرون از بازه کلمپ میشود: یک سرور آینده که `4` بفرستد نباید پیشنهاد
  /// را از «قابل تأیید» به «غیرقابل تأیید» یا برعکس تبدیل کند.
  final int risk;

  /// انقضای پیشنهاد، ISO-8601 (propose + ۵ دقیقه). پیشنهاد قدیمی آن را ندارد
  /// و پس قاعدهای نمیشود — همان برخوردی که با نبود `actionId` میشود.
  final String? expiresAt;

  DateTime? get expiresAtDate => DateTime.tryParse(expiresAt ?? '');

  /// عبارت دقیقِ لازم برای تأیید L3 — فقط سرور آن را در draft میگذارد.
  final String? confirmationText;

  /// آیا کاربر باید عبارت تأیید را دقیقاً تایپ کند؟ فقط `risk=3`.
  bool get needsConfirmationText => risk == 3;

  /// فقط وقتی پیشنهاد بلوک `recipe` داشته باشد.
  final AssistantRecipeBlock? recipe;

  @override
  List<Object?> get props => <Object?>[
    tool,
    title,
    description,
    changes,
    args,
    actionId,
    risk,
    expiresAt,
    confirmationText,
    recipe,
  ];
}

/// جواب `POST /assistant/message`.
///
/// `conversationId` روی سیم **الزامی** است (بخش ۶ قرارداد): وقتی درخواست
/// `conversationId` نداشته باشد، سرور یک گفتگو باز می‌کند و id تازه را همین‌جا
/// برمی‌گرداند. پس اپ باید همیشه این مقدار را نگه دارد و در نوبت بعد بفرستد.
class AssistantMessageReply extends Equatable {
  const AssistantMessageReply({
    required this.conversationId,
    required this.text,
    this.report,
    this.action,
    this.model,
    this.usage,
  });

  factory AssistantMessageReply.fromJson(Map<String, dynamic> json) {
    final usage = json['usage'];
    return AssistantMessageReply(
      conversationId: _asText(json['conversationId']),
      text: _asText(json['text']),
      report: AssistantReport.tryFromJson(json['report']),
      action: AssistantActionDraft.tryFromJson(json['action']),
      model: _asTextOrNull(json['model']),
      usage: usage is Map<String, dynamic>
          ? AssistantUsage.fromJson(usage)
          : null,
    );
  }

  final String conversationId;
  final String text;
  final AssistantReport? report;
  final AssistantActionDraft? action;

  /// شناسهٔ مدل بالادستی؛ فقط فراداده است.
  final String? model;

  final AssistantUsage? usage;

  @override
  List<Object?> get props => <Object?>[
    conversationId,
    text,
    report,
    action,
    model,
    usage,
  ];
}

/// جواب `POST /assistant/execute` — `{ conversationId, ok, message, replayed? }`.
class AssistantExecuteReply extends Equatable {
  const AssistantExecuteReply({
    required this.conversationId,
    required this.ok,
    required this.message,
    this.replayed = false,
  });

  factory AssistantExecuteReply.fromJson(Map<String, dynamic> json) =>
      AssistantExecuteReply(
        conversationId: _asText(json['conversationId']),
        ok: _asBool(json['ok']),
        message: _asText(json['message']),
        replayed: _asBool(json['replayed']),
      );

  final String conversationId;
  final bool ok;

  /// پیام i18n آمادهٔ نمایش (`assistant.action_executed`).
  final String message;

  /// `true` یعنی سرور نوبتِ اجراشده را دوباره دید و **چیزی ننوشت**.
  ///
  /// در این حالت چهار فیلدِ `auditId` / `requestId` / `result` / `partial` هم
  /// روی سیم نیستند. کلاینت نباید دوباره پیام موفقیت یا نشان «انجام شد» بسازد.
  final bool replayed;

  @override
  List<Object?> get props => <Object?>[conversationId, ok, message, replayed];
}

/// شمارش توکن بالادستی — `AssistantUsage`.
class AssistantUsage extends Equatable {
  const AssistantUsage({
    required this.promptTokens,
    required this.completionTokens,
    required this.totalTokens,
  });

  factory AssistantUsage.fromJson(Map<String, dynamic> json) =>
      AssistantUsage(
        promptTokens: _asInt(json['promptTokens']),
        completionTokens: _asInt(json['completionTokens']),
        totalTokens: _asInt(json['totalTokens']),
      );

  final int promptTokens;
  final int completionTokens;
  final int totalTokens;

  @override
  List<Object?> get props => <Object?>[
    promptTokens,
    completionTokens,
    totalTokens,
  ];
}

// ── خواندنِ کامل JSON ─────────────────────────────────────────────────────────
// همهٔ این‌ها **total** هستند: هیچ ورودی ناشناخته‌ای exception نمی‌دهد. این تنها
// دلیلی است که هیچ‌جای این فایل `try/catch` ندارد.

String _asText(Object? raw) => raw is String ? raw : '';

/// رشتهٔ خالی یعنی «نیست» — `delta` و `footer` هر دو اختیاری‌اند و سرور ممکن
/// است به‌جای حذف، رشتهٔ خالی بفرستد.
String? _asTextOrNull(Object? raw) {
  final text = _asText(raw);
  return text.isEmpty ? null : text;
}

double _asDouble(Object? raw) => raw is num ? raw.toDouble() : 0;

int _asInt(Object? raw) => raw is num ? raw.toInt() : 0;

/// `risk` سرور `1|2|3` است؛ ناشناخته و پیشنهاد قدیمی به `1` میمانند و مقدار
/// بیرونِ بازه کلمپ میشود. هیچ مسیری throw نمیکند (قاعدهٔ خواندنِ total بالا).
int _asRisk(Object? raw) {
  if (raw is! num) {
    return 1;
  }
  final value = raw.round();
  if (value < 1) {
    return 1;
  }
  if (value > 3) {
    return 3;
  }
  return value;
}

bool _asBool(Object? raw) => raw is bool && raw;

/// `Map` خالی به‌جای `null`: مدل‌ها می‌خواهند `args` همیشه قابل پیمایش باشد.
Map<String, dynamic> _asObject(Object? raw) =>
    raw is Map<String, dynamic> ? raw : const <String, dynamic>{};

/// فهرستی از اشیاء JSON؛ هر عضو غیر‌شیء بی‌صدا حذف می‌شود.
List<Map<String, dynamic>> _asObjectList(Object? raw) {
  if (raw is! List) {
    return const <Map<String, dynamic>>[];
  }
  return raw.whereType<Map<String, dynamic>>().toList(growable: false);
}
