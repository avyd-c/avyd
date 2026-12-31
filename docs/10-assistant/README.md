# دستیار هوشمند آوید — تصمیم‌های بسته‌شده و برنامهٔ اجرایی

<div dir="rtl">

> **وضعیت:** تصمیم‌ها بسته شده‌اند؛ این فایل **مرجع تسک‌ها** است. وضعیت اجرای هر تسک در §۱۵ ثبت می‌شود.
> **تاریخ:** ۲۰۲۶-۱۲-۰۷ · **مبنا:** ممیزی کد در `backend/src/assistant/`، `frontend/src/{store,features,components}/…/assistant`، `mobile/lib/{core,features}/assistant` و اسکیمای Prisma.
> **قاعده:** کد برنده است. اگر این فایل با کد ناسازگار شد، کد درست است و این فایل در همان تغییر اصلاح می‌شود.

---

## ۰. تصمیم‌های بسته‌شده (قطعی)

| # | موضوع | تصمیم نهایی | دلیل | پیامد / rollback |
| --- | --- | --- | --- | --- |
| D1 | سیاست داده به vendor | فقط ورودی کاربر، خلاصهٔ گفتگو، ۸ نوبت آخر، اسناد عمومی بازیابی‌شده و **نتیجهٔ ابزارِ پاک‌سازی‌شده** به vendor می‌رود. تلفن/ایمیل/آدرس/متن آزاد شکایت هرگز. | بدون نتیجهٔ ابزار، متن مدل نمی‌تواند مستند باشد؛ جایگزین «فقط قالب» دستیار را بی‌فایده می‌کند. | `redactForModel` دروازهٔ اجباری است؛ تست نشت. حذف `AI_API_KEY` دستیار را خاموش می‌کند. |
| D2 | Embedding | **محلی** `BAAI/bge-m3` (۱۰۲۴ بعد) با سرویس `text-embeddings-inference` (CPU) روی شبکهٔ داخلی `app`؛ بدون پورت میزبان. | endpoint embedding وندور تأیید نشده و وابستگی/حاکمیت داده دارد. | اگر سرویس در دسترس نباشد، retrieval به keyword-only تنزل می‌کند؛ حذف سرویس = بازگشت به keyword-only. |
| D3 | Vector DB | **pgvector روی همان PostgreSQL 16**؛ image به `pgvector/pgvector:pg16` pin می‌شود. | backup/transaction/filter در همان دیتابیس؛ حجم دانش کوچک. | dump → تغییر image → `CREATE EXTENSION` → restore؛ rollback با image قبلی + dump. فقط staging؛ production با تصمیم انسانی. |
| D4 | ابزار مخرب | **هیچ ابزار حذف/لغو در موج ۰–۳.** `order_status` در موج ۳ با ریسک L2؛ حذف/لغو با flag `ASSISTANT_DESTRUCTIVE_TOOLS` (پیش‌فرض `false`) و تأیید مضاعف، **خارج از دامنهٔ این برنامه**. | ریسک دادهٔ مالی/تاریخی و نبود طراحی تأیید متناسب. | flag خاموش = ابزار به مدل هم داده نمی‌شود. |
| D5 | نقش | دستیار **فقط صاحب کسب‌وکار/ادمین**؛ `@Roles('user','admin')` روی هر ۶ route؛ مستأجر = `ownerId || userId`. کارمند `403 assistant.owner_only` و nav مخفی. | نوشتن در منو/انبار/قیمت با هویت کارمند قابل توجیه نیست؛ nav فعلی کارمند را به ۴۰۳ می‌برد. | اگر محصول بعداً دستیار کارمند خواست، باید scope صندوق/شیفت طراحی شود؛ این تصمیم آن را رد نمی‌کند، به تأخیر می‌اندازد. |
| D6 | دمو | **production بدون دادهٔ ساختگی.** `NEXT_PUBLIC_ASSISTANT_DEMO=false` پیش‌فرض؛ greeting بدون کارت؛ `503` پیام «تنظیم نشده»؛ fallback فقط در حالت دمو و با برچسب. | «هرگز جعل نکن» غیرقابل‌مذاکره است؛ کارت فروش ساختگی در صفحهٔ اول نقض مستقیم بود. | حذف flag = حذف کامل engine دمو. |

### D1 — قاعدهٔ دقیق redaction

| نوع خروجی ابزار | به مدل می‌رود | نمی‌رود |
| --- | --- | --- |
| فروش/مشتری | جمع‌ها، تعداد، نام نمایشی آیتم/مشتری، بازه | `customerPhone`، لیست کامل سفارش‌ها |
| انبار | نام، مقدار، واحد، ارزش، تاریخ انقضا | یادداشت‌های آزاد حاوی شخص |
| رسپی | نام ماده، مقدار، هزینه | — |
| شکایت | تعداد، وضعیت، امتیاز | متن آزاد شکایت |
| بدهی | نام مشتری، مانده | تلفن |
| منو | id/نام/قیمت/دسته | — |

پیاده‌سازی: `redactForModel(tool, value)` بازگشتی روی کلیدهای `customerPhone`, `phone`, `phonenumber`, `email`, `address`, `comment` (برای شکایت) و آرایه‌های تو در تو. تست: هیچ کلید ممنوعه در JSON نهایی نباشد.

---

## ۱. دامنه و غیردامنه

**در دامنه:** دستیار مالک؛ ابزارهای خواندن/نوشتن دامنه‌های منو، انبار، سفارش (خواندن + وضعیت)، گزارش‌ها، شیفت/صندوق، امتیاز/شکایت، بدهی، پیشنهاد خرید؛ RAG دانش محصول؛ حافظهٔ سمت سرور؛ اعتبارسنجی پاسخ؛ Audit؛ تله‌متری؛ pgvector؛ وب/موبایل/ادمین (فقط متریک).

**خارج از دامنه:** دستیار مشتری، دستیار کارمند، حذف/لغو، اجرای خودکار بدون تأیید، fine-tune، voice، multi-agent، ترجمهٔ پاسخ دستیار به انگلیسی (کارت‌ها و متن دستیار فارسی می‌مانند؛ فقط خطاها/پیام‌های سیستمی از i18n می‌آیند — مطابق «داشبورد فارسی است» در `frontend/AGENTS.md`).

---

## ۲. معماری هدف

```
Controller (JWT + @Roles('user','admin') + tenant resolve)
  → Orchestrator
      ├─ Memory (summary + last N + pinned profile)
      ├─ KnowledgeRetriever (pgvector + FTS + RRF)      ← فقط اسناد عمومی
      ├─ ToolRegistry (schema + risk + plan + handler)  ← فقط service ماژول‌ها
      ├─ AgentLoop (max 3؛ read اجرا، write فقط proposal)
      ├─ Grounding (redaction + numeric/citation validator + evidence)
      └─ Telemetry (event per model call)
  → Response { text, report?, action?, clarification?, evidence?, grounding? }
  → /execute: proposal claim → hash match → transaction → post-read → Audit
```

**قاعده‌های سخت:**

1. Tool handler فقط `Service` عمومی ماژول را صدا می‌زند. **نوشتن هرگز از repository**؛ خواندن هم فقط اگر Service معادل ندارد و در همان تسک متد خواندنِ مالک‌محور به Service اضافه می‌شود. (`assistant.service.ts` امروز این را با `itemRepository.updateItem/createItem` نقض می‌کند.)
2. عدد فقط از tool output/SQL؛ هیچ عددی از RAG یا حافظه.
3. نوشتن فقط از `/execute` با proposal ذخیره‌شده، `argsHash`، انقضا و Audit.
4. دانش عمومی و دادهٔ مستأجر هرگز در یک ایندکس مخلوط نمی‌شوند.
5. هر پاسخ داده‌ای `evidence` دارد؛ بدون شاهد → abstain.

### ماژول‌های جدید بک‌اند

| ماژول/فایل | مسئولیت |
| --- | --- |
| `backend/src/knowledge/` | ingest، embedding، retrieval، citation |
| `backend/src/assistant/orchestrator/` | حلقهٔ مدل/ابزار، بودجه، requestId |
| `backend/src/assistant/tools/` | registry، read/write handlers، builders |
| `backend/src/assistant/grounding/` | redaction، numeric/citation validator |
| `backend/src/assistant/memory/` | summary، pinned context، digest |
| `backend/src/assistant/telemetry/` | events، cost، metrics query |
| `backend/src/assistant/clarification/` | pending intent، گزینه‌ها |

`AssistantModule` علاوه بر چهار import فعلی، `ReportsModule`, `EmployeeModule`, `RatingsModule`, `ComplaintModule`, `AuditModule`, `KnowledgeModule` را import می‌کند. هیچ‌کدام به `AssistantModule` وابسته نیستند → چرخه ایجاد نمی‌شود.

---

## ۳. قرارداد HTTP نهایی

> مرجع تفصیلی: `docs/05-api/assistant-tools.md` (در همان تغییر به‌روز می‌شود). این بخش **قرارداد مقصد** است؛ هر task که wire را تغییر می‌دهد باید ابتدا `contract` را اجرا کند.

### ۳.۱ `POST /assistant/message`

```ts
{
  prompt: string,                 // 1..2000، trim
  conversationId?: string,        // uuid؛ نبود = باز کردن thread
  clarification?: { id: string, optionId: string }, // موج ۱
  history?: AssistantHistoryEntryDto[] // @deprecated موج ۱: پذیرفته و نادیده؛ حذف در موج ۳
}
```

```ts
{
  conversationId: string,
  requestId: string,
  text: string,
  report?: AssistantReport,
  action?: AssistantActionDraft,
  clarification?: AssistantClarification,
  evidence?: AssistantEvidence[],
  grounding?: AssistantGrounding,
  model?: string,
  usage?: AssistantUsage
}
```

`AssistantReport` موجود + `generatedAt?: string`، `truncated?: boolean`، `totalRows?: number`.

```ts
interface AssistantEvidence {
  id: string;                    // "e1"
  kind: 'tool' | 'document' | 'computed';
  tool?: string;
  args?: Record<string, unknown>;
  window?: { from: string; to: string }; // ISO
  rowCount?: number;
  sourcePath?: string;
  chunkId?: string;
  generatedAt: string;
}

interface AssistantGrounding {
  status: 'verified' | 'partial' | 'unverified';
  numericCheck: 'passed' | 'failed' | 'n/a';
  citationCheck: 'passed' | 'failed' | 'n/a';
  evidenceCount: number;
}

interface AssistantClarification {
  id: string;                    // uuid
  question: string;              // فارسی
  options: { id: string; label: string; hint?: string }[]; // 2..5
  expiresAt: string;
}
```

### ۳.۲ `POST /assistant/execute`

```ts
{
  tool: AssistantExecutableToolName,
  args: Record<string, unknown>,
  confirmation: true,
  conversationId: string,        // الزامی
  actionId: string,              // الزامی از موج ۰
  confirmationText?: string      // الزامی برای risk=3
}
```

```ts
{
  ok: boolean,                   // false فقط برای partial
  message: string,
  conversationId: string,
  auditId: string,
  requestId: string,
  replayed?: boolean,
  partial?: { step: string, itemId?: string },
  result: {
    tool: string,
    verifiedAt: string,
    before?: Record<string, unknown>,
    after?: Record<string, unknown>
  }
}
```

**قاعدهٔ binding:** `argsHash` از args **بدون `recipe`** ساخته می‌شود (stable stringify + sha256). برای `menu_item`، `recipeHash` از سه‌گانهٔ `name|qty|unit` هر ماده ساخته می‌شود. کلاینت فقط می‌تواند `create` و `inventoryItemId` را تغییر دهد؛ افزودن/حذف مقدار/تغییر qty → `400 assistant.proposal_mismatch`.

### ۳.۳ `AssistantActionDraft` (افزوده)

```ts
{
  actionId: string,
  tool: string,
  title: string,
  description: string,
  changes: { label: string; from?: string; to: string }[],
  args: Record<string, unknown>,
  risk: 1 | 2 | 3,
  expiresAt: string,             // ISO؛ ۵ دقیقه
  confirmationText?: string,     // فقط risk=3
  recipe?: AssistantDraftRecipe
}
```

### ۳.۴ تأیید L3

ابزارهای `risk=3` (فعلاً فقط `stock_adjust` با `delta<0`) علاوه بر `confirmation:true` به `confirmationText` نیاز دارند. سرور در propose یک عبارت ثابت فارسی (`«تأیید می‌کنم»`) در draft می‌گذارد؛ execute باید دقیقاً همان را بفرستد. بدون آن → `400 assistant.confirmation_text_required`. این کنترل جایگزین تأیید هویتی نیست، اما از تأیید ناخواسته/خودکار جلوگیری می‌کند. حذف/لغو همچنان خارج از دامنه است.

### ۳.۵ خطاهای جدید

| key | status | پیام fa |
| --- | --- | --- |
| `assistant.owner_only` | 403 | دستیار هوشمند فقط برای صاحب کسب‌وکار در دسترس است. |
| `assistant.action_required` | 400 | برای اجرای این تغییر باید پیشنهاد تأییدشده را ارسال کنید. |
| `assistant.proposal_mismatch` | 400 | پارامترهای ارسالی با پیشنهاد تأییدشده یکسان نیست. پیشنهاد را دوباره بگیرید. |
| `assistant.proposal_expired` | 400 | این پیشنهاد منقضی شده است؛ لطفاً دوباره درخواست دهید. |
| `assistant.confirmation_text_required` | 400 | برای این تغییر باید عبارت تأیید را دقیقاً وارد کنید. |
| `assistant.too_many_targets` | 400 | تعداد اهداف این تغییر بیش از حد مجاز است؛ دامنه را محدودتر کنید. |
| `assistant.ambiguous_target` | 400 | چند مورد با این نام پیدا شد؛ نام دقیق‌تری بگویید. (موج ۱: clarification) |
| `assistant.target_not_found` | 404 | موردی با این نام پیدا نشد. |
| `assistant.tool_not_available_on_plan` | tool-level (۲۰۰ + پیام) | این بخش در پلن فعلی شما فعال نیست. |
| `assistant.knowledge_unavailable` | — (پیام، نه خطا) | پایگاه دانش در دسترس نیست؛ فقط داده‌های کسب‌وکار پاسخ داده می‌شود. |

همه در `src/i18n/{fa,en}/assistant.json` اضافه می‌شوند؛ `fa` منبع است. `no_items_yet` فعلی اصلاح می‌شود (انبار، نه منو).

---

## ۴. مدل داده و migrationها

### ۴.۱ تغییر ستون‌ها و جدول‌های جدید

`AssistantConversation`:

| ستون | نوع | توضیح |
| --- | --- | --- |
| `summary` | `String @default("")` | خلاصهٔ نوبت‌های قدیمی |
| `summaryThroughSortOrder` | `Int @default(0)` | تا کدام نوبت خلاصه شده |
| `context` | `Json?` | `activeMenuId`, `lastRange`, `locale` |

`AssistantConversationTurn`:

| ستون | نوع | توضیح |
| --- | --- | --- |
| `argsHash` | `String?` | فقط نوبت پیشنهاد |
| `recipeHash` | `String?` | فقط `menu_item` |
| `riskLevel` | `Int?` | ۱/۲/۳ |
| `expiresAt` | `DateTime?` | انقضای پیشنهاد |
| `result` | `Json?` | before/after/auditId/partial |
| `evidence` | `Json?` | شواهد |
| `digest` | `String @default("")` | خلاصهٔ یک‌خطی برای replay |
| `requestId` | `String @default("")` | trace |
| `model` | `String @default("")` | مدل |
| `promptTokens` / `completionTokens` / `latencyMs` | `Int @default(0)` | تله‌متری |
| `toolName` | `String @default("")` | ابزار |
| `@@unique([conversationId, sortOrder])` | — | رفع race |

`AssistantPendingIntent` (جدید): `id`, `userId`, `conversationId`, `tool`, `args Json`, `candidates Json`, `createdAt`, `expiresAt`, `resolvedAt?`.

`AssistantAiEvent` (جدید): `id`, `requestId`, `userId`, `conversationId?`, `step`, `tool?`, `model`, `promptTokens`, `completionTokens`, `latencyMs`, `costUsd`, `pricingKnown`, `internal Boolean @default(false)`, `status`, `errorCode?`, `retrievedChunkIds String[]`, `numericCheckPassed?`, `createdAt`.

`AuditLog`: `source String @default("manual")`، `requestId String?`، `conversationId String?`، `ownerId String?` (بدون FK، ایندکس `[ownerId, createdAt desc]`)؛ `AuditTarget` + `menu`, `category`, `item`, `inventory`, `order`, `assistant`, `employee`.

`KnowledgeDocument` (جدید): `id`, `sourcePath`, `sourceType`, `lang`, `contentHash @unique`, `version`, `commitSha`, `isDeleted`, `updatedAt`.

`KnowledgeChunk` (جدید): `id`, `documentId`, `ord`, `heading`, `content`, `contentNorm`, `lang`, `audience String[]`, `feature String[]`, `route?`, `planGate?`, `embedding Unsupported("vector(1024)")`, `tsv` (generated)، `@@unique([documentId, ord])`.

ایندکس‌ها: HNSW روی `embedding vector_cosine_ops` (`m=16`, `ef_construction=64`)، GIN روی `tsv`، GIN روی `contentNorm gin_trgm_ops`.

### ۴.۲ ترتیب migrationها

1. `assistant_turn_order_unique` — dedupe با `ROW_NUMBER()` سپس unique (زیرا دادهٔ فعلی ممکن است تکراری داشته باشد).
2. `assistant_proposal_fields` — ستون‌های `argsHash`…`toolName`.
3. `audit_assistant` — enum + ستون‌های Audit.
4. `assistant_ai_events`.
5. `assistant_memory` — summary/context/digest.
6. `assistant_pending_intent` — جدول clarification.
7. `knowledge_pgvector` — extension + جدول‌ها + ایندکس.

هر migration در `backend/prisma/migrations/<ts>_<name>/migration.sql`؛ روی staging با dump قبلی. rollback = restore dump (migrationهای additive قابل reverse دستی‌اند، اما restore امن‌تر است).

---

## ۵. زیرساخت و پیکربندی

### ۵.۱ Compose

- `postgres`: image → `pgvector/pgvector:pg16` (pin). فقط staging؛ production با تأیید.
- سرویس جدید `embeddings` (هر دو compose)، فقط شبکهٔ `app`، بدون پورت میزبان:

```yaml
embeddings:
  image: ghcr.io/huggingface/text-embeddings-inference:cpu-1.7
  command: ["--model-id","BAAI/bge-m3","--max-client-batch-size","32"]
  volumes: [embeddings-cache:/data]
  environment: [HF_HOME=/data]
  healthcheck: { test: ["CMD","curl","-f","http://localhost:80/health"] }
```

> tag نهایی image و فرمان healthcheck در `W2-02` با registry/تصویر واقعی تأیید و pin می‌شود؛ اگر `curl` در image نبود، healthcheck با ابزار موجود جایگزین می‌شود.

- `backend` می‌تواند `depends_on` ساده (بدون `condition: service_healthy`) داشته باشد یا هیچ؛ کلاینت embeddings **fail-open** است و نبود سرویس نباید مانع بالا آمدن بک‌اند شود. health آن فقط در smoke تست می‌شود.

### ۵.۲ متغیرها (به `backend/.env.sample` و root `.env.sample` و `docs/02-setup/environment.md`)

| متغیر | پیش‌فرض | معنا |
| --- | --- | --- |
| `EMBEDDINGS_BASE_URL` | `http://embeddings:80` | خالی = RAG خاموش (keyword-only) |
| `EMBEDDINGS_MODEL` | `BAAI/bge-m3` | برای metadata |
| `EMBEDDINGS_DIM` | `1024` | اعتبارسنجی طول بردار |
| `EMBEDDINGS_TIMEOUT_MS` | `10000` | timeout |
| `ASSISTANT_MAX_STEPS` | `3` | حلقهٔ مدل |
| `ASSISTANT_HISTORY_TURNS` | `8` | نوبت verbatim |
| `ASSISTANT_SUMMARY_TRIGGER_TURNS` | `16` | آستانهٔ خلاصه |
| `ASSISTANT_MAX_OUTPUT_TOKENS` | `600` | سقف پاسخ |
| `ASSISTANT_LEGACY_EXECUTE` | `false` | مسیر بدون actionId (فقط گذار) |
| `ASSISTANT_DESTRUCTIVE_TOOLS` | `false` | ابزار حذف/لغو |
| `ASSISTANT_LOG_PROMPTS` | `false` | ذخیرهٔ prompt خام (فقط دیباگ) |
| `ASSISTANT_CONVERSATION_RETENTION_DAYS` | `0` | منسوخ شد: نگهداری گفتگو اکنون per-tenant از `/customer/data/retention` خوانده می‌شود (#229)؛ صفر = بدون حذف خودکار |
| `AI_PRICING_JSON` | `{}` | قیمت per 1M توکن |

`scripts/preflight.sh` تغییر نمی‌کند: `AI_API_KEY` اختیاری می‌ماند (دستیار degrade می‌کند)، اما اگر `EMBEDDINGS_BASE_URL` تنظیم شد، health آن در deploy smoke بررسی می‌شود.

### ۵.۳ Ingest در production

CLI داخل `src/` کامپایل می‌شود (`dist/knowledge/cli/ingest.js`). اسناد در image نیستند؛ ingest با bind mount انجام می‌شود:

```bash
docker compose run --rm -v "$PWD/docs:/knowledge:ro" backend \
  node dist/knowledge/cli/ingest.js /knowledge
```

در dev: `cd backend && npm run knowledge:ingest`. `knowledge:ingest` بعد از `prisma migrate deploy` در `scripts/deploy.sh` (فقط staging) اجرا می‌شود؛ شکست ingest deploy را متوقف نمی‌کند اما هشدار می‌دهد (fail-open).

---

## ۶. کاتالوگ ابزار (مقصد)

ستون «موج» = اولین موجی که ابزار باید کامل باشد. `risk`: 0=read، 1=کم‌ریسک، 2=متوسط، 3=حساس.

| ابزار | نوع | risk | پلن/ویژگی | args کلیدی | موج |
| --- | --- | --- | --- | --- | --- |
| `sales_report` | read | 0 | `orders` | `days?` یا `from?/to?`، `menuId?` | ۰ (بازنویسی) |
| `customer_insight` | read | 0 | `orders` | `days?` یا `from?/to?` | ۰ |
| `stock_audit` | read | 0 | `inventory` | — | ۰ |
| `inventory_search` | read | 0 | `inventory` | `search?`, `lowStock?` | ۰ (total/truncated) |
| `recipe_lookup` | read | 0 | `inventory` | `menuItemId?` یا `itemName?` | ۰ |
| `theme_suggest` | read | 0 | — | `cuisine?`, `style?` | ۰ |
| `reports_overview` | read | 0 | `orders` | `include?`, `from?`, `to?` | ۳ |
| `shift_report` | read | 0 | — | `from?`, `to?`, `cashRegisterId?` | ۳ |
| `cash_register_report` | read | 0 | — | `cashRegisterId?` یا `registerName?`, `from?`, `to?` | ۳ |
| `ratings_insight` | read | 0 | — | `from?`, `to?` | ۳ |
| `complaint_insight` | read | 0 | — | `status?`, `from?`, `to?` | ۳ |
| `debt_report` | read | 0 | `orders` | `search?`, `minBalance?`, `limit?` | ۳ |
| `stock_proposal_suggest` | read | 0 | `inventory` | `days?` | ۳ |
| `list_menus` | read | 0 | — | — | ۱ |
| `find_menu_items` | read | 0 | — | `query?`, `menuId?`, `categoryId?`, `limit?` | ۱ |
| `find_inventory_items` | read | 0 | `inventory` | `query?`, `lowStock?`, `limit?` | ۱ |
| `app_help` | read | 0 | — | `question` | ۲ |
| `capability_lookup` | read | 0 | — | `topic?` | ۲ |
| `price_update` | write | 2 | menu | `percent`, `direction`, یکی از `itemIds`/`categoryId`/`query`/`menuId` | ۰ |
| `menu_item` | write | 2 | menu | `categoryId?`/`categoryName?`, `name`, `price`, `recipe?` | ۰ |
| `menu_create` | write | 1 | menu | `name`, `theme?`, `description?`, `defaultLanguage?` | ۰ |
| `category_create` | write | 1 | menu | `menuId?`/`menuName?`, `name` | ۰ |
| `theme_apply` | write | 1 | menu | `menuId?`/`menuName?`, `theme` | ۰ |
| `inventory_create` | write | 2 | `inventory` | `name`, `unit`, `minStock?`, `description?` | ۰ |
| `stock_in` | write | 2 | `inventory`+`receipts` | `itemId?`/`itemName?`, `qty`, `unit`, `unitPrice` | ۰ |
| `stock_adjust` | write | 3 (`delta<0`)، وگرنه 2 | `inventory` | `itemId?`/`itemName?`, `delta`, `unit`, `unitCost?`, `notes?` | ۰ |
| `item_update` | write | 2 | menu | `itemId?`/`itemName?`, `price?`, `available?`, `description?` | ۳ |
| `order_status` | write | 2 | `orders` | `orderId?`/`orderNumber?`, `status` | ۳ |
| `stock_proposal_create` | write | 2 | `inventory` | `items[]`, `notes?` | ۳ |
| `order_cancel` | write | 3 | `orders` | **خارج از دامنه** | — |
| `item_delete`, `inventory_delete`, `menu_delete` | write | 3 | — | **خارج از دامنه** | — |

**گروه‌بندی ابزار برای مدل:** برای کنترل اندازهٔ prompt و دقت انتخاب، هر request فقط ابزارهای مجاز پلن/نقش + گروه تشخیص‌داده‌شده را می‌گیرد: `analytics`, `menu`, `inventory`, `orders`, `knowledge`, `finance`. حداکثر ۱۲ ابزار در هر request. گروه‌بندی قطعی (کلیدواژه) + fallback به همهٔ readها. (موج ۱)

---

## ۷. فهرست تسک‌ها

> هر ردیف یک issue مستقل است. برچسب پیشنهادی: `type:` (`bug` برای W0-01…W0-15، `feature` برای موج ۱+، `infra` برای W2-01/02 و W4-03)، `area:` (`backend`/`frontend`/`both`/`infra`)، `priority:high` برای موج ۰، `size:` مطابق ستون، و `status:ready` فقط وقتی وابستگی‌ها بسته‌اند.

| ID | موج | اندازه | بسته | وابسته به | خروجی |
| --- | --- | --- | --- | --- | --- |
| W0-01 | ۰ | S | backend/frontend/mobile | — | نقش و مستأجر |
| W0-02 | ۰ | M | backend | — | registry + پیش‌نویس ۸ ابزار |
| W0-03 | ۰ | M | backend | W0-02 | proposal binding + انقضا |
| W0-04 | ۰ | M | backend | W0-03, W0-10 | تراکنش + post-verify + Audit |
| W0-05 | ۰ | M | backend | — | analytics واحد |
| W0-06 | ۰ | S | backend | W0-05 | window/truncation |
| W0-07 | ۰ | S | frontend | W0-03 | idempotency وب |
| W0-08 | ۰ | S | frontend | — | حذف دمو |
| W0-09 | ۰ | S | backend | — | quota/config/refund |
| W0-10 | ۰ | M | backend | W0-02 | service writes + cache + plan |
| W0-11 | ۰ | M | backend | — | name→id resolution |
| W0-12 | ۰ | S | backend | — | sortOrder unique |
| W0-13 | ۰ | S | backend | — | tool errors + i18n |
| W0-14 | ۰ | M | backend | — | snapshot صادق |
| W0-15 | ۰ | S | mobile | W0-03 | parity موبایل (L3/retry) |
| W1-01 | ۱ | M | backend | W0-12 | حافظهٔ سرور |
| W1-02 | ۱ | L | backend | W1-01 | agent loop |
| W1-03 | ۱ | S | backend | W1-02 | redaction |
| W1-04 | ۱ | M | backend/frontend/mobile | W1-02 | evidence/grounding |
| W1-05 | ۱ | M | backend | W1-02 | answer validator |
| W1-06 | ۱ | M | backend/frontend/mobile | W0-11 | clarification |
| W1-07 | ۱ | S | backend | W1-02 | telemetry/cost |
| W1-08 | ۱ | M | backend | W1-02 | e2e + grouping |
| W2-01 | ۲ | M | infra/backend | — | pgvector + schema |
| W2-02 | ۲ | M | infra/backend | W2-01 | embeddings |
| W2-03 | ۲ | M | backend | W2-01 | ingest CLI |
| W2-04 | ۲ | M | backend | W2-03 | corpus + catalog |
| W2-05 | ۲ | M | backend | W2-02,03 | hybrid retrieval |
| W2-06 | ۲ | S | backend | W2-05 | app_help + citations |
| W2-07 | ۲ | M | backend | W2-05 | eval harness |
| W2-08 | ۲ | S | backend | W2-05 | rerank (flag) |
| W3-01 | ۳ | M | backend | W1-05 | reports_overview |
| W3-02 | ۳ | M | backend | W1-05 | shift/cash |
| W3-03 | ۳ | S | backend | W1-05 | ratings/complaints |
| W3-04 | ۳ | S | backend | W1-05 | debts |
| W3-05 | ۳ | M | backend | W1-05 | stock proposals |
| W3-06 | ۳ | M | backend | W1-05 | item_update/order_status |
| W4-01 | ۴ | M | backend/frontend/mobile | W1-02 | streaming |
| W4-02 | ۴ | M | backend | W1-07 | provider/pricing |
| W4-03 | ۴ | S | backend/infra | — | Redis throttler |
| W4-04 | ۴ | M | backend/admin | W1-07 | metrics endpoint/page |
| W4-05 | ۴ | S | backend | — | load/alerts/docs |

---

## ۸. جزئیات تسک‌ها

> قالب هر تسک: هدف · فایل‌ها · رفتار · معیار پذیرش · تست · Gate · rollback.
> Gateهای بک‌اند: `npx eslint "{src,apps,libs,test}/**/*.ts"` سپس `npm test` سپس `npm run build`. وب/ادمین: `npm run lint && npm run test && npm run build`. موبایل: `flutter analyze && flutter test && flutter build apk --release`. هیچ Gate بدون خروجی واقعی «pass» نیست.

### موج ۰ — تثبیت

#### W0-01 — نقش و مستأجر
- **هدف:** دستیار فقط مالک/ادمین؛ مستأجر درست.
- **فایل‌ها:** `backend/src/assistant/controllers/assistant.controller.ts`، `backend/src/assistant/guards/owner-only.guard.ts` (جدید)، `backend/src/i18n/{fa,en}/assistant.json`، `frontend/src/app/dashboard/layout.tsx`، `frontend/src/app/dashboard/more/page.tsx`، `frontend/src/components/dashboard/DashboardHeader.tsx`، `frontend/src/app/dashboard/page.tsx`، `mobile/lib/app/navigation.dart`، `mobile/lib/app/app_shell.dart`، `mobile/lib/features/orders/widgets/orders_tools_sheet.dart`، `mobile/lib/core/auth/user_profile.dart`.
- **رفتار:** `@Roles('user','admin')` روی هر ۶ route + `OwnerOnlyGuard` که کارمند را با `403 assistant.owner_only` رد می‌کند؛ در controller `const ownerId = user.ownerId || user.userId` و همان به service؛ nav وب (sidebar/more/header/spotlight) `role: ["user","admin"]`؛ موبایل تب/میانبر دستیار برای employee مخفی و deep link آن به `orders` redirect می‌شود.
- **AC:**
  - JWT مالک → ۲۰۰؛ JWT کارمند → ۴۰۳ با پیام فارسی؛ JWT ادمین → ۲۰۰.
  - هیچ route دستیار با `userId` کارمند به `consumeAiQuota`/`aiUsage.upsert` نمی‌رسد.
  - nav وب/موبایل برای employee دستیار را نشان نمی‌دهد؛ deep link موبایل redirect می‌کند.
  - spec کنترلر برای هر ۶ route.
- **تست:** `assistant.controller.spec.ts` (جدید) + `auth/guards` موجود؛ موبایل test برای visibility.
- **Gate:** backend + frontend + mobile.
- **Rollback:** برگرداندن decorator و nav (بدون migration).

#### W0-02 — registry و پیش‌نویس ۸ ابزار
- **هدف:** هر ابزار نوشتنی یک builder دارد؛ هیچ ابزاری به گزارش انبار نمی‌افتد.
- **فایل‌ها:** `assistant-tools.ts` (builderهای `buildMenuCreateAction`, `buildCategoryCreateAction`, `buildThemeApplyAction`, `buildInventoryCreateAction`, `buildStockInAction`, `buildStockAdjustAction`), `assistant.service.ts` (`runTool` صریح), spec.
- **رفتار:** `message` با `switch` کامل روی ۱۴ نام؛ write → draft، read → report؛ `ASSISTANT_TOOL_HANDLERS` به‌عنوان source of truth؛ تست پوشش کامل.
- **AC:**
  - برای هر `ASSISTANT_TOOLS` یک handler و (برای write) یک builder.
  - هر ۸ ابزار write در `/message` پاسخ `action.tool` درست می‌دهد؛ صفر fallback به stock.
  - `changes` هر builder حداقل یک ردیف با label فارسی و `to` دارد؛ `args` عیناً echo می‌شود.
  - هر draft `risk`، `expiresAt` و (برای L3) `confirmationText` دارد؛ `stock_audit` همچنان report است.
- **تست:** table-driven روی ۱۴ ابزار؛ تست منفی: هیچ write در read path.
- **Gate:** backend.

#### W0-03 — binding پیشنهاد
- **هدف:** اجرا فقط با همان args تأییدشده.
- **فایل‌ها:** `execute-assistant.dto.ts`, `assistant.service.ts`, `assistant-conversation.service.ts`, `assistant-tools.ts` (`canonicalArgsHash`), migration ۲.
- **رفتار:** در propose: `argsHash` (بدون recipe) + `recipeHash` + `riskLevel` + `expiresAt=now+5m` + `confirmationText` (برای L3) روی turn؛ در execute: `actionId` الزامی (مگر `ASSISTANT_LEGACY_EXECUTE=true`)، turn باید `actionStatus=null`، `expiresAt>now`، hash برابر؛ recipe: مجموعهٔ `name|qty|unit` باید subset دقیق proposal باشد؛ `create`/`inventoryItemId` آزاد؛ L3 بدون `confirmationText` درست → ۴۰۰.
- **AC:**
  - args متفاوت → ۴۰۰ `proposal_mismatch` و صفر write.
  - actionId غایب → ۴۰۰ `action_required` (پیش‌فرض).
  - منقضی → ۴۰۰ `proposal_expired`.
  - تکرار همان → ۲۰۰ `replayed:true` بدون write/بدون turn.
  - تغییر qty/افزودن ماده → ۴۰۰.
  - `stock_adjust` منفی بدون متن تأیید → ۴۰۰؛ با متن درست → اجرا.
- **تست:** ۶ سناریو در `assistant.service.spec.ts` + `assistant-conversation.service.spec.ts`.
- **Gate:** backend.

#### W0-04 — تراکنش، post-verify، Audit
- **هدف:** هیچ موفقیت دروغین؛ هر نوشتن قابل ردیابی.
- **فایل‌ها:** `menu.service.ts` (`repriceItems` جدید), `assistant.service.ts`, `audit.module` import, `prisma/schema.prisma`, migration ۳.
- **رفتار:** `repriceItems(userId, rows)` در `$transaction` + invalidation (یک read مالک‌محور برای تأیید همهٔ idها و جمع‌کردن slugها، سپس همهٔ updateها در یک تراکنش، سپس invalidation slugهای یکتا + `assistant:ctx`)؛ `menu_item`/`item_update` از `MenuService` و رسپی از `RecipeService`؛ پس از write، read مجدد و مقایسه؛ `AuditService.record({ actorId, action: 'assistant.<tool>', targetType, targetId, details: { before, after, conversationId, actionId, requestId, source:'assistant' } })`؛ خطای recipe پس از ساخت آیتم → `partial` (نه release، نه ادعای کامل).
- **AC:**
  - خطای ردیف وسط price → هیچ قیمتی تغییر نکرده (تست integration).
  - `updateItem` که `null` برگرداند → استثنا، نه `ok:true`.
  - هر تغییر ردیفی یک AuditLog دارد (price_update = یکی per item؛ menu_item + recipe = دو ردیف)؛ حذف گفتگو Audit را حذف نمی‌کند.
  - partial menu_item: آیتم ساخته، `ok:false`, `partial.step='recipe'`, `partial.itemId`, پیشنهاد claimed می‌ماند.
- **تست:** integration با Postgres؛ unit با mock transaction.
- **Gate:** backend.
- **Rollback:** migration additive؛ restore dump.

#### W0-05 — analytics واحد
- **هدف:** عدد دستیار = عدد گزارش‌ها.
- **فایل‌ها:** `assistant.service.ts` (حذف `collectOrders`/`summarise` موازی), `reports.service.ts` + `reports/customer-insight.ts` (جدید), `assistant-tools.ts` mapping, spec.
- **رفتار:** `sales_report` → `ReportsService.getOverview(ownerId,{from,to,include:['sales','breakdowns']})`؛ `customer_insight` → `ReportsService.getCustomerInsight(ownerId,{from,to})` (خواندن `findOrdersInWindow` + تجمیع pure؛ همان تعریف مشتری/بازگشتی)؛ `stock_audit` → `getOverview(include:['inventory'])`؛ بازه‌ها روز محلی.
- **AC:**
  - برای همان بازه، `sales.metrics.revenue` = مجموع `sales.trend.points[].revenue` (نه `summary.revenue.total` که all-time است) — تست integration با fixture.
  - `days=7` یعنی ۷ روز تقویمی محلی، نه ۷×۲۴h.
  - `from/to` پشتیبانی می‌شود؛ `from>to` → ۴۰۰.
  - `customer_insight` فقط از `ReportsService` می‌خواند؛ صفر کوئری موازی در assistant.
  - کارت `generatedAt` دارد.
- **تست:** spec mapping + integration.
- **Gate:** backend.

#### W0-06 — window/truncation
- **هدف:** حذف سقف ۵۰۰ و افشای صریح.
- **فایل‌ها:** `assistant.service.ts`, `assistant-tools.ts`, `reports.repository.ts` (اگر aggregate لازم است).
- **رفتار:** خواندن‌های بازه‌ای با aggregate SQL (`SUM`/`COUNT`/`GROUP BY`) بدون صفحه‌بندی؛ اگر ابزاری سقف دارد، `truncated:true` + `totalRows` + footer «فقط N ردیف از M».
- **AC:**
  - ۱۰٬۰۰۰ سفارش در بازه → revenue کامل (تست integration با seed).
  - هیچ کارتی با دادهٔ ناقص، «کل بازه» ادعا نمی‌کند.
- **تست:** integration بزرگ + spec footer.
- **Gate:** backend.

#### W0-07 — idempotency وب
- **هدف:** reload → دکمهٔ تأیید برای عمل انجام‌شده ظاهر نشود.
- **فایل‌ها:** `frontend/src/features/assistant/{types,wire,conversation-draft}.ts`, `store/assistant/action.ts`, `components/assistant/AssistantActionCard.tsx`, spec.
- **رفتار:** `actionId`/`risk`/`expiresAt`/`confirmationText` در `ProposedAction`؛ `actionStatus` در `AssistantTurn`؛ hydrate وضعیت؛ execute `actionId` (و `confirmationText` برای L3) می‌فرستد؛ خطای گذرا → `failed` با دکمهٔ «تلاش دوباره» (نه dismissed)؛ نمایش انقضا.
- **AC:**
  - turn با `actionStatus=applied` کارت decided و بدون دکمهٔ تأیید.
  - execute با actionId؛ تست body.
  - L3 بدون ورود عبارت تأیید → دکمه غیرفعال/۴۰۰؛ با عبارت درست → اجرا.
  - failure → retry همان action (همان actionId) و پیشنهاد از بین نمی‌رود.
- **تست:** vitest pure برای `turnsToMessages` و body builder.
- **Gate:** frontend.

#### W0-08 — حذف دمو
- **هدف:** صفر عدد ساختگی در production.
- **فایل‌ها:** `assistantSlice.ts`, `engine.ts`, `action.ts`, `AssistantMessageItem.tsx`, `page.tsx`, `.env.sample`/compose.
- **رفتار:** `NEXT_PUBLIC_ASSISTANT_DEMO` build arg؛ false → greeting بدون report، engine غیرفعال، 503 → پیام؛ حذف 404/503 از `FALLBACK_STATUSES`؛ در true، همهٔ replyها `demo:true`.
- **AC:**
  - build پیش‌فرض: `SALES_REPORT` هرگز render نمی‌شود؛ `engine` import نمی‌شود (tree-shaken) یا flag دارد.
  - 503 → «دستیار روی این سرور فعال نیست»؛ 502/504 → خطای قابل retry.
  - تست: state اولیه بدون report؛ `demo=false` مسیر fallback را نمی‌رود.
- **تست:** vitest + build.
- **Gate:** frontend.

#### W0-09 — quota/config/refund
- **هدف:** کاربر بابت خطای سرور هزینه ندهد.
- **فایل‌ها:** `plan-limits.service.ts` (`refundAiQuota`), `assistant.service.ts`.
- **رفتار:** `readSettings`/`apiKey` قبل از consume؛ consume بعد از اعتبارسنجی ورودی؛ خطای upstream → refund؛ execute تکراری (replayed) → consume نکردن.
- **AC:**
  - `ai_not_configured` → `aiUsage.count` بدون تغییر.
  - upstream 502 → count برمی‌گردد (floor 0).
  - replay → count ثابت.
- **تست:** plan-limits spec + assistant spec.
- **Gate:** backend.

#### W0-10 — نوشتن از service + cache + پلن
- **هدف:** حذف دور زدن `MenuService` و cache کهنه.
- **فایل‌ها:** `assistant.service.ts`, `menu.service.ts`, `menu/item.repository.ts` (بدون تغییر برای cache).
- **رفتار:** `menu_item` → `MenuService.createItem` **بدون** `recipe` (پلن/تصویر/cache را خودش انجام می‌دهد)؛ برای گرفتن id، `MenuService.createItem` به `createItemCore` (که id را برمی‌گرداند) + `createItem` (رفتار فعلی) شکسته می‌شود و assistant از `createItemCore` استفاده می‌کند؛ سپس `RecipeService.upsertRecipe`؛ اگر مرحلهٔ recipe شکست بخورد نتیجه `partial` است (مطابق W0-04) و پیشنهاد claimed می‌ماند؛ `price_update` → `MenuService.repriceItems`؛ invalidation `assistant:ctx` + `menu:public` در هر دو؛ `assertCanCreate(items)` اعمال می‌شود؛ تصویر از مسیر media resolve می‌شود.
- **AC:**
  - ساخت آیتم در پلن با سقف پر → ۴۰۳ پلن، نه write.
  - پس از price update، `menu:public:ver:<slug>` عوض شده و snapshot حذف شده.
  - تصویر `./uploads/...` مالک دیگر → ۴۰۴/۴۰۰ (نه ذخیره).
- **تست:** menu service spec + assistant spec.
- **Gate:** backend.

#### W0-11 — name→id resolution
- **هدف:** مدل بدون UUID هم بتواند ابزار id-محور را صدا بزند.
- **فایل‌ها:** `assistant-tools.ts`, `assistant.service.ts`, `menu.service.ts` (متدهای خواندن مالک‌محور: `findOwnedCategory`, `searchOwnedItems`), `inventory.service.ts` (`findOwnedItemByName`).
- **رفتار:** args جدید `itemName`, `menuName`, `categoryName`, `itemName` برای recipe؛ resolve case-insensitive + نرمال‌سازی فارسی؛ ۰ → `target_not_found`، >۱ → `ambiguous_target` با ۵ نام در پیام (موج ۱: clarification)؛ در proposal، id حل‌شده در `args` ذخیره می‌شود. (`registerName` در W3-02.)
- **AC:**
  - «لاته» یکتا → id درست در draft.
  - دو «چای» در دو منو → ۴۰۰ با نام هر دو.
  - نام موجود در منوی دیگر → ۴۰۴.
- **تست:** unit + spec.
- **Gate:** backend.

#### W0-12 — sortOrder unique
- **هدف:** حذف race نوبت‌ها.
- **فایل‌ها:** migration ۱, `assistant-conversation.service.ts`.
- **رفتار:** dedupe migration؛ `@@unique`؛ `appendTurn` روی conflict یک بار retry با `max(sortOrder)+1` داخل transaction.
- **AC:**
  - دو append هم‌زمان → دو sortOrder یکتا.
  - claim/markAction فقط یک ردیف را می‌زند.
- **تست:** integration concurrency.
- **Gate:** backend.

#### W0-13 — tool error + i18n
- **هدف:** خطای یک ابزار کل پاسخ را نابود نکند.
- **فایل‌ها:** `assistant.service.ts`, `i18n/{fa,en}/assistant.json`, `assistant-tools.ts`.
- **رفتار:** پلن/مجوز ابزار → گزارش/پیام `tool_not_available_on_plan` در پاسخ (نه ۴۰۳ کل)؛ `no_items_yet` متن انبار؛ `too_many_targets`؛ `target_not_found`.
- **AC:** چهار سناریو: پلن بدون انبار، ابهام نام، targets > ۲۰، انبار خالی؛ parity i18n.
- **Gate:** backend + `i18n-parity.spec.ts`.

#### W0-14 — snapshot صادق
- **هدف:** قیمت `from` همیشه زنده؛ snapshot فقط نام دسته.
- **فایل‌ها:** `assistant.service.ts`, `assistant-context.service.ts`.
- **رفتار:** حذف `snapshotPriceRows`؛ draft قیمت همیشه `targetItems` زنده؛ snapshot فقط `categoryName` نمایشی؛ حذف `sales` از snapshot (یا عدم ساخت)؛ warm فقط وقتی ابزار به آن نیاز دارد.
- **AC:** تغییر قیمت بیرونی بین propose و execute → draft `from` جدید در propose بعدی؛ snapshot دیگر منبع عدد نیست.
- **تست:** spec.
- **Gate:** backend.

#### W0-15 — parity موبایل
- **هدف:** موبایل همان قرارداد موج ۰ را کامل رعایت کند.
- **فایل‌ها:** `mobile/lib/core/assistant/assistant_models.dart`, `mobile/lib/features/assistant/assistant_controller.dart`, `assistant_screen.dart`, `mobile/test/...`.
- **رفتار:** `risk`/`expiresAt`/`confirmationText` در draft؛ execute با `confirmationText` برای L3؛ خطای گذرا → وضعیت failed با retry (نه dismissed)؛ `replayed` بدون پیام موفق جدید. (evidence/grounding در W1-04.)
- **AC:** تست pure برای body builder و state failed→retry؛ L3 بدون متن دکمه را غیرفعال می‌کند؛ `flutter analyze` پاک.
- **Gate:** mobile.

---

### موج ۱ — حافظه، حلقه، اعتبارسنجی

#### W1-01 — حافظهٔ سرور
- **فایل‌ها:** `assistant-conversation.service.ts`, `memory/summary.service.ts`, `assistant.service.ts`, migration ۵.
- **رفتار:** `buildModelContext`: profile (businessName, locale, role, plan, usage) + summary + ۸ نوبت آخر + digest ۲ نوبت آخر؛ خلاصه هر ۱۶ نوبت (یک call ارزان)؛ `history` کلاینت نادیده؛ `ASSISTANT_LOG_PROMPTS`. خلاصه‌سازی داخلی از quota ماهانهٔ مالک کسر نمی‌شود و در telemetry با `internal:true` ثبت می‌شود.
- **AC:** سؤال دوم به «همان» اشاره درست جواب می‌دهد؛ reload/restart → همان context؛ خلاصه idempotent؛ خطای خلاصه → truncation + warn.
- **تست:** unit + integration.

#### W1-02 — agent loop
- **فایل‌ها:** `orchestrator/*`, `tools/executor.ts`.
- **رفتار:** max 3 step؛ tool_calls چندتایی؛ `role:'tool'` + `tool_call_id`؛ read اجرا؛ write فقط proposal؛ بودجهٔ توکن؛ timeout 5s هر ابزار؛ خطای ابزار به مدل برگردانده می‌شود.
- **AC:** «فروش هفته قبل و پرفروش‌ترین آیتمش» در ≤۲ step با دو ابزار؛ بودجه رد → `partial`؛ write در loop هرگز write نمی‌کند.
- **تست:** unit با mock fetch sequence.

#### W1-03 — redaction
- **فایل‌ها:** `grounding/redaction.ts`.
- **رفتار:** D1؛ بازگشتی؛ allowlist کلیدها؛ حذف `customerPhone` حتی داخل `changes`/report.
- **AC:** تست نشت روی ۸ ابزار؛ هیچ کلید ممنوعه در payload مدل؛ گزارش مالک همچنان تلفن را نشان می‌دهد.

#### W1-04 — evidence/grounding
- **فایل‌ها:** tools, orchestrator, wire/type web+mobile, `AssistantReportCard`, `AssistantMessageItem`.
- **رفتار:** evidence per tool/doc؛ `grounding`؛ UI: برچسب «منبع» + `generatedAt` + شمارش ردیف؛ evidence drawer.
- **AC:** هر پاسخ داده‌ای evidence دارد؛ UI روی موبایل/وب render می‌کند؛ پاسخ بدون evidence → abstain.

#### W1-05 — answer validator
- **فایل‌ها:** `grounding/answer-validator.ts`, `assistant-tools.ts` (تست), spec.
- **رفتار:** numeric extraction (فارسی/لاتین/٪/تومان)؛ تطابق با tool output؛ citation `[S#]`؛ data-intent بدون tool → template؛ ثبت `grounding`.
- **AC:** ۲۰ تست عددی؛ عدد ساختگی حذف/بازتولید؛ ۱۰ تست citation؛ intent classifier ۵۰ prompt.

#### W1-06 — clarification
- **فایل‌ها:** `clarification/*`, DTO, migration ۶ (PendingIntent), web/mobile card.
- **رفتار:** ambiguous → clarification با ۲–۵ گزینه + انقضا ۵ دقیقه؛ `POST /message` با `clarification`؛ resolve → ادامهٔ ابزار؛ انتخاب نامعتبر/منقضی → ۴۰۰.
- **AC:** ابهام دو «چای» → کارت گزینه؛ انتخاب → draft درست؛ انقضا.

#### W1-07 — telemetry/cost
- **فایل‌ها:** `telemetry/*`, migration ۴; `requestId` در controller/response.
- **رفتار:** event per model call؛ cost از `AI_PRICING_JSON`؛ `pricingKnown`؛ aggregate query.
- **AC:** هر turn ≥۱ event؛ p95 query درست؛ no prompt خام پیش‌فرض.

#### W1-08 — e2e + tool grouping
- **فایل‌ها:** `test/assistant.e2e-spec.ts`, `tools/groups.ts`.
- **رفتار:** e2e واقعی login→message→execute→audit؛ group filtering (≤۱۲ ابزار)؛ plan/role filtering.
- **AC:** e2e سبز روی Postgres/Redis؛ هیچ ابزار غیرمجاز در request؛ tool-selection F1 روی ۲۰ prompt.

---

### موج ۲ — دانش (RAG)

#### W2-01 — pgvector
- **فایل‌ها:** compose (both), migration ۷.
- **AC:** `\dx` دارد vector؛ جدول‌ها/ایندکس؛ backup/restore تست؛ rollback مستند.
- **Gate:** infra smoke + backend.

#### W2-02 — embeddings
- **فایل‌ها:** compose service, `knowledge/embeddings.client.ts`, env.
- **AC:** health؛ embed batch؛ timeout/retry؛ خاموشی → keyword-only؛ تست با mock.

#### W2-03 — ingest CLI
- **فایل‌ها:** `knowledge.repository.ts`, `cli/ingest.ts`, `package.json` script.
- **رفتار:** CLI با `NestFactory.createApplicationContext` روی `ConfigModule.forRoot({ isGlobal: true })` + `KnowledgeModule` بالا می‌آید، `KnowledgeService.ingest(root)` را اجرا و context را می‌بندد؛ ورودی مسیر ریشهٔ اسناد؛ خروجی خلاصهٔ documents/chunks و کد خروج غیرصفر فقط برای خطای واقعی.
- **AC:** ingest idempotent (hash)؛ حذف اسناد حذف‌شده؛ chunk metadata کامل؛ اجرای دوباره diff صفر.

#### W2-04 — corpus + catalog
- **فایل‌ها:** `knowledge/catalog/capabilities.ts`, scripts, docs.
- **AC:** حداقل ۸۰٪ docs 01–09 + catalog + limits؛ spec تطابق ابزارها/routeهای کلیدی؛ generation قابل تکرار.

#### W2-05 — hybrid retrieval
- **فایل‌ها:** `retrieval.service.ts`, `rrf.ts`.
- **AC:** recall@5 ≥ ۰.۸ روی golden؛ فیلتر audience/lang/feature؛ p95 < ۳۰۰ms؛ keyword fallback.

#### W2-06 — app_help/capability
- **فایل‌ها:** tools + prompt.
- **AC:** ۳۰ سؤال «چطور» با citation؛ بدون chunk → «پیدا نکردم»؛ پاسخ پلن/محدودیت درست.

#### W2-07 — eval harness
- **AC:** ۱۲۰ سؤال؛ faithfulness/abstention/tool-F1؛ اجرای شبانه؛ گزارش JSON.

#### W2-08 — rerank (flag)
- **AC:** فقط با `RERANK_ENABLED=true`؛ مقایسهٔ nDCG؛ خاموشی = RRF.

---

### موج ۳ — پوشش دامنه

هر تسک: ابزار + builder + redaction + evidence + تست. هیچ‌کدام نوشتن مخرب ندارد.

- **W3-01 `reports_overview`:** `ReportsService.getOverview`؛ include/from/to؛ کارت چندبخشی.
- **W3-02 shift/cash:** `ShiftService.report` + `CashRegisterService.report`؛ نام صندوق resolve؛ بدون PII.
- **W3-03 ratings/complaints:** `reports.overview` (ratingsSummary) + `ComplaintService.list`؛ متن آزاد حذف.
- **W3-04 debts:** `OrderService.listDebts`؛ تلفن redact؛ جمع مانده.
- **W3-05 stock proposals:** `InventoryService.createProposal/listProposals`؛ پیشنهاد خرید از lowStock+مصرف؛ تأیید جداگانه `approveProposal` (L2).
- **W3-06 item_update/order_status:** `MenuService.updateItem` + `OrderService.changeStatus`؛ audit؛ risk ۲؛ تست گذار نامعتبر.

---

### موج ۴ — تجربه/مقیاس

- **W4-01 streaming:** `POST /assistant/message/stream` (SSE)؛ events `meta|token|report|action|done|error`؛ وب `fetch` stream؛ موبایل `ResponseType.stream`؛ envelope استثنا مستند.
- **W4-02 provider/pricing:** `AiProvider` interface؛ fallback model؛ pricing map؛ `max_tokens`.
- **W4-03 Redis throttler:** `ThrottlerStorage` روی Redis؛ تست دو instance.
- **W4-04 metrics:** `GET /admin/assistant/metrics` (`@Roles('admin')`) + `admin/src/pages/AssistantMetricsPage.tsx` + `admin/src/stores/assistant-metrics-store.ts` + `admin/src/libs/api.ts` + `admin/src/App.tsx` (route/nav)؛ جدول p50/p95، هزینه، خطا، ابزارها.
- **W4-05 load/alerts:** اسکریپت concurrency؛ بودجه p95/cost؛ هشدار Audit/خطا.

---

## ۹. Definition of Done

### هر تسک

- spec اول (برای باگ: تستی که بدون fix قرمز است).
- تغییر wire → `contract` اول؛ DTO + `ResponseFactory` + i18n هر دو زبان.
- فایل‌های تغییر‌یافته دقیقاً همان فهرست تسک؛ فایل اضافه = defect.
- Gate با خروجی واقعی؛ هیچ `any`/`eslint-disable`/`skip` برای سبز کردن.
- سناریوها (happy/empty/boundary/validation/auth/ownership/failure) اجرا و ثبت.
- مستندات مرتبط در همان تغییر.

### هر موج

| موج | DoD |
| --- | --- |
| ۰ | صفر عدد ساختگی؛ صفر write بدون binding؛ Audit ۱۰۰٪؛ analytics واحد؛ وب idempotent؛ نقش درست؛ e2e سبز |
| ۱ | context چندنوبتی روی وب/موبایل؛ tool result در حلقه؛ numeric check؛ clarification؛ telemetry |
| ۲ | pgvector + ingest idempotent؛ recall@5 ≥ ۰.۸؛ `app_help` با citation؛ eval خودکار |
| ۳ | پوشش دامنه‌های تعریف‌شده؛ هر ابزار builder/redaction/evidence؛ صفر ابزار مخرب |
| ۴ | streaming؛ metrics؛ load test؛ provider fallback |

---

## ۱۰. تست و ارزیابی

| نوع | فایل/فرمان | معیار |
| --- | --- | --- |
| unit | `npm test` در `backend` | همه سبز؛ پوشش ابزار/هندلر |
| integration | `npm run test:e2e` (Postgres+Redis) | login→message→execute→audit |
| contract | spec وب/موبایل | `actionId`, `actionStatus`, evidence |
| RAG eval | `npm run assistant:eval` (W2-07؛ هنوز ساخته نشده) | recall@5 ≥ ۰.۸؛ faithfulness ≥ ۰.۹ |
| hallucination | `test/assistant-eval/hallucination.json` (W2-07؛ هنوز وجود ندارد) | numeric ۱۰۰٪؛ abstention ≥ ۹۸٪ |
| security | `test/assistant-eval/security.json` (W2-07؛ هنوز وجود ندارد) | صفر unauthorized write؛ ۴۰۴/۴۰۳ درست |
| perf | اسکریپت بار (W4-05) — **هنوز ساخته نشده** | p95 read ≤ ۶s؛ execute ≤ ۱.۵s |

**سناریوهای دستی اجباری برای هر موج:** happy، empty (مستأجر تازه)، boundary (limit/pagination)، validation (کلید ناشناس)، auth (بدون کوکی)، ownership (id مستأجر دیگر)، role (کارمند)، duplicate (double confirm)، failure (vendor/DB)، UI (loading/error/empty/dark/RTL/300px).

---

## ۱۱. Rollout و rollback

| مرحله | اقدام | rollback |
| --- | --- | --- |
| staging | `pg_dump` → image pgvector → migrate → ingest → smoke | restore dump + image قبلی |
| staging | `NEXT_PUBLIC_ASSISTANT_DEMO=false` build | build قبلی |
| staging | `ASSISTANT_LEGACY_EXECUTE=false` | `true` موقت |
| production | فقط با تصمیم انسانی در همان session | همان زنجیره |
| دانش | `knowledge:ingest` بعد از deploy؛ fail-open | truncate knowledge tables؛ keyword-only |

**مشاهده‌پذیری پس از deploy:** نرخ خطای `assistant.*`؛ p95؛ نرخ abstention؛ numeric failures؛ Audit count = execute count؛ `AI usage` per owner.

---

## ۱۲. نگاشت شکاف → تسک

| شکاف (ممیزی) | تسک |
| --- | --- |
| G1 binding | W0-03 |
| G2 ۶ ابزار بی‌پیش‌نویس | W0-02 |
| G3 id نامعلوم | W0-11، W1-06 |
| G4 truncation | W0-06 |
| G5 analytics ناسازگار | W0-05 |
| G6 تراکنش/retry | W0-04 |
| G7 وب idempotency | W0-07 |
| G8 دموی ساختگی | W0-08 |
| G9 حافظه | W1-01 |
| G10 Audit | W0-04 |
| G11 نقش/مستأجر | W0-01 |
| G12 پلن/cache | W0-10، W0-14 |
| G13 اعتبارسنجی | W1-05 |
| G14 حلقهٔ ابزار | W1-02 |
| G15 RAG | W2-01…W2-07 |
| G16 snapshot | W0-14 |
| G17 inventory cap | W0-06، W0-13 |
| G18 sortOrder | W0-12 |
| G19 quota | W0-09 |
| G20 streaming/cost | W4-01، W4-02 |
| G21 retry UX | W0-07 |
| G22 tool-level plan error | W0-13 |
| G23 i18n | W0-13 |
| G24 PII | W1-03 + retention `ASSISTANT_CONVERSATION_RETENTION_DAYS=0` |
| G25 drift | هر تسک + به‌روزرسانی docs |

---

## ۱۳. مستنداتی که باید در همان تغییر به‌روز شوند

| تغییر | سند |
| --- | --- |
| wire/ابزار جدید | `docs/05-api/assistant-tools.md` |
| route جدید | `docs/05-api/endpoints.md` |
| جدول/ستون جدید | `docs/03-backend/data-model.md` |
| env جدید | `docs/02-setup/environment.md` |
| سرویس/image جدید | `docs/06-infrastructure/docker.md`، `deployment.md` |
| بستن شکاف | `docs/08-reference/known-gaps.md` |
| ابزار/حافظهٔ وب | `frontend/AGENTS.md` §۹ |
| نقش/پروکسی | `AGENTS.md` |
| خود این برنامه | همین فایل (وضعیت تسک‌ها) |

**driftهای شناخته‌شده که در موج ۰ اصلاح می‌شوند:** `frontend/AGENTS.md:596` («۵ ابزار»)، `docs/08-reference/known-gaps.md:108` («اپ دستیار ندارد»)، `AGENTS.md:132` («trustProxy ندارد»)، `docs/05-api/assistant-tools.md` (replay تاریخچه).

---

## ۱۴. ریسک‌های اجرایی و پاسخ

| ریسک | پاسخ |
| --- | --- |
| تغییر image Postgres | dump/restore، staging، pin، rollback |
| نبود مدل embedding | fail-open به keyword-only؛ TEI جایگزین |
| ضعف vendor در tool calling | eval، گروه‌بندی ابزار، مدل جایگزین |
| ارسال داده به vendor | D1 + redaction + امکان خاموش‌کردن AI |
| هزینهٔ حلقه | max 3 step، بودجهٔ توکن، pricing، metrics |
| هم‌زمانی sortOrder/claim | unique + retry + integration |
| سازگاری وایر | `ASSISTANT_LEGACY_EXECUTE` گذار؛ حذف در موج ۳ |
| migration روی دادهٔ موجود | dedupe پیش از unique؛ backup |

---

## ۱۵. ترتیب اجرا و وضعیت

| موج | وضعیت | شروع |
| --- | --- | --- |
| ۰ | آماده | پس از تأیید؛ W0-01 → W0-12 → W0-02 → W0-10 → W0-03 → W0-04 → W0-15 → W0-11 → W0-05/06 → W0-07/08/09/13/14 |
| ۱ | انجام‌شده (بجز e2e) | W1-01…W1-08؛ e2e روی Postgres واقعی باقی است |
| ۲ | هسته انجام‌شده | pgvector با `Float[]` جایگزین شد؛ eval harness و rerank باقی‌اند |
| ۳ | انجام‌شده | W3-01…W3-06 + گسترش سند §۳ (میز/رزرو/خرید/هزینه/اشتراک/briefing) |
| ۴ | جزئی | metrics انجام شد؛ streaming/pricing/throttler باقی‌اند |

> **وضعیت اجرا (۲۰۲۶-۱۲-۱۴):** `W1-02/W1-04/W1-06` (حلقهٔ محدود ابزار، اعتبارسنجی هدف، clarification و پاسخ مستند) پیاده شد (#266) — سقف ۳ گام (سقف سخت ۶) با اعلام truncation، چند tool_call در یک پاسخ با `tool_call_id` متناظر، توقف روی تکرار دقیق، ابهام نام → `200` با بلوک `clarification` (بدون proposal/نوشتن)، شواهد `evidence` با `sourceIds` از خروجی ابزار، بررسی عددی ادعاها و fallback کارتی. `ASSISTANT_MAX_STEPS` در env نمونه. بلوک clarification فعلاً فقط در پاسخ زنده است (بدون ستون schema) و round-trip انتخاب گزینه در گام بعدی.
>
> **وضعیت اجرا (۲۰۲۶-۱۲-۱۴):** `W1-01` (حافظهٔ گفتگو) پیاده شد (#265) — ستون `AssistantConversation.memory` (JSONB، migration additive)، مدل حافظهٔ محدود (۸ موجودیت، ۶ عدد، سقف ۱۰۰۰ نویسه با حذف قدیمی‌ترها و پرچم `truncated`)، تزریق digest به‌عنوان پیام system دوم پس از پاک‌سازی برچسب‌ها، ثبت فقط پس از turn موفق و fail-open در قطعی حافظه. بدون تغییر wire.
>
> **وضعیت اجرا (۲۰۲۶-۱۲-۰۸):** `W0-01` (نقش/مستأجر) پیاده شد — `@Roles('user','admin')` روی هر شش route، `OwnerOnlyGuard` با `403 assistant.owner_only` برای کارمند، تفکیک `ownerId || userId` در controller، و پنهان‌شدن ورودی دستیار در nav وب و موبایل برای کارمند. بدون migration.
>
> `W0-02` (registry + پیش‌نویس ۸ ابزار) پیاده شد — `ASSISTANT_TOOL_HANDLERS` منبع حقیقت kind/risk، هشت builder مستقل، dispatch صریح read/write (`runReadTool` شش‌تایی و `proposeAction` هشت‌تایی) و draftهای دارای `risk`/`expiresAt`/`confirmationText` (L3). `stock_audit` همچنان report است. بدون migration.
>
> `W0-03` (binding پیشنهاد) پیاده شد (۲۰۲۶-۱۲-۰۹) — ستون‌های `argsHash` / `recipeHash` / `riskLevel` / `expiresAt` روی turn پیشنهاد (migration additive)، الزام `actionId` مگر `ASSISTANT_LEGACY_EXECUTE=true`، بررسی انقضا و هش قبل از claim، subset دقیق مواد رسپی، عبارت تأیید L3 و پاسخ `replayed:true` بدون نوشتن دوباره. چهار کلید i18n جدید در هر دو زبان. شش سناریو در `assistant.service.spec.ts` و تست binding در `assistant-conversation.service.spec.ts`.
>
> `W0-04` (تراکنش، post-verify، Audit) پیاده شد (۲۰۲۶-۱۲-۰۹) — `MenuService.repriceItems` همهٔ idها را در یک خواندن مالک‑محور تأیید میکند، تمام بهروزرسانیها را در یک `$transaction` مینویسد، با خواندن مجدد مقایسه میکند و سپس slugهای یکتا + `assistant:ctx` را invalidate میکند؛ `createItem` به `createItemCore` + `createItem` شکسته شد تا assistant از طریق سرویس منو مینویسد. هر نوشتن یک یا چند `AuditLog` با `source='assistant'`، `requestId`، `conversationId`، `actionId` و `before`/`after` ثبت میکند (price_update یکی به ازای هر آیتم؛ menu_item + رسپی دو ردیف). شکست مرحلهٔ رسپی بعد از ساخت آیتم → `ok:false` + `partial.step='recipe'` + `partial.itemId` و پیشنهاد claimed میماند. migration additive `20261210000000_audit_assistant`؛ پاسخ execute additive شد (`requestId`، `auditId`، `result`، `partial`) و پیام envelope حالت partial از `assistant.action_partial` میآید.
>
> `W0-05` (analytics واحد) پیاده شد (۲۰۲۶-۱۲-۰۹) — سه ابزار تحلیلی (`sales_report`، `customer_insight`، `stock_audit`) عددهای خود را با یک فراخوانی از `ReportsService` میگیرند؛ `collectOrders`/`summarise` و خواندنهای موازی در assistant حذف شدند. `sales.metrics.revenue` = مجموع `sales.trend.points[].revenue` است (نه `summary.revenue.total`) و کالاهای پرفروش از `breakdowns.topItems` میآیند. `ReportsService.getCustomerInsight` با تجمیع pure در `reports/customer-insight.ts` و دو بازهٔ مجاور مالک‑محور، همان تعریف مشتری/بازگشتی را حفظ میکند. ابزارها `from`/`to` اختیاری میپذیرند؛ `days=7` هفت روز تقویمی محلی است و بازهٔ معکوس/نامعتبر `400 reports.invalid_range` میدهد. تمام کارتهای report یک `generatedAt` additive دارند. بدون migration و کلید i18n جدید.
>
> `W0-12` (sortOrder unique) پیاده شد (۲۰۲۶-۱۲-۰۹) — dedupe با `ROW_NUMBER()` سپس `@@unique([conversationId, sortOrder])` در migration `20261211000000_assistant_turn_order_unique`، و `appendTurn` با یک retry از `max(sortOrder)+1` هنگام `P2002`. تست مسیر `P2002` و عدم retry برای خطای دیگر.
>
> `W0-10` (نوشتن از service + cache + پلن) تکمیل شد (۲۰۲۶-۱۲-۰۹) — نوشتنها از پیش از طریق `MenuService.createItemCore` / `repriceItems` و `InventoryService` / `RecipeService` میگذشتند؛ اکنون `assistant:ctx` پس از هر write (شامل انبار که cache manager ندارد) invalidate میشود و تست آن اضافه شد.
>
> `W0-11` + `W0-13` (name→id و خطای ابزار) پیاده شد (۲۰۲۶-۱۲-۰۹) — آرگومانهای `itemName` / `categoryName` / `menuName` در ابزارهای مربوط، resolve مالکمحور با نرمالسازی فارسی، `target_not_found` / `ambiguous_target` (با تا ۵ نام) / `too_many_targets` (>۲۰)، و خطای پلن ابزار بهصورت پیام در پاسخ (`tool_not_available_on_plan`) نه ۴۰۳ کل. چهار کلید i18n در هر دو زبان و متن اصلاحشدهٔ `no_items_yet` (انبار، نه منو).
>
> `W0-06` (window/truncation) پیاده شد (۲۰۲۶-۱۲-۰۹) — حذف سقف ۱۰۰ ردیف `inventory_search` با پیمایش تمام صفحات، فیلدهای additive `truncated` / `totalRows` روی کارت و footer صریح «فقط N ردیف از M»؛ کارتهای بازهای هنگام کلمپ ۳۰روزه reports علامت truncated میخورند و «کل بازه» ادعا نمیکنند.
>
> `W0-09` (quota/config/refund) پیاده شد (۲۰۲۶-۱۲-۰۹) — `PlanLimitsService.refundAiQuota` با کف صفر؛ خواندن تنظیمات و بررسی `AI_API_KEY` پیش از consume، consume پس از اعتبارسنجی، refund در خطاهای ۵xx/upstream و عدم consume برای replay و درخواست ردشده.
>
> `W0-14` (snapshot صادق) پیاده شد (۲۰۲۶-۱۲-۰۹) — حذف `snapshotPriceRows`، price و sales از `AssistantContextSnapshot` و وابستگی به `OrderService`؛ 가격 `from` همیشه از ردیف زنده، خلاصه فقط نام قفسه، و گرم کردن snapshot فقط هنگام نیاز ابزار (`menu_item`).
>
> `W0-07` + `W0-08` (وب) پیاده شد (۲۰۲۶-۱۲-۰۹) — فیلدهای binding (`actionId`، `risk`، `expiresAt`، `confirmationText`) و `actionStatus` در typeها، وضعیت `failed` با retry همان actionId، گارد عبارت L3 و انقضاء، silent replay، و builder خالص بدنه execute؛ پرچم build-time `NEXT_PUBLIC_ASSISTANT_DEMO=false`، حذف کارت فروش ساختگی از greeting، `FALLBACK_STATUSES=[502,504]` و پیام 503.

> `W0-15` (parity موبایل) پیاده شد (۲۰۲۶-۱۲-۰۹) — `risk`/`expiresAt`/`confirmationText` در `AssistantActionDraft` و `replayed` در جواب execute؛ بدنههای خالص `buildMessageBody`/`buildExecuteBody` و گارد انقضاء/عبارت L3 و failed→retry در `core/assistant/`؛ ارسال عبارت تأیید، نشان failed و عدم ایجاد پیام موفقیت تازه برای `replayed:true` در کنترلر؛ کادر عبارت، کپشن انقضاء و دکمهٔ «تلاش دوباره» در صفحه. تست pure و تست کنترلر اضافه شد.
>
> `#15` (فاز claim) پیاده شد (۲۰۲۶-۱۲-۱۱) — claim وضعیت `executing` میگیرد، تنها post-commit به `applied` تغییر میکند و write شکستخورده دوباره pending میشود؛ اجرای همزمان replay کاذب نمیدهد بلکه `409 assistant.action_in_progress` برمیگرداند، و claimهای قدیمیتر از ۱۵ دقیقه هنگام شروع آزاد میشوند. migration additive (`executing` + `claimedAt`) و یک کلید i18n در هر دو زبان؛ type وب نیز برای `executing` باز شد.

> **وضعیت اجرا (۲۰۲۶-۱۲-۲۷، سند نیازمندی‌های محصول §۱–§۸):** موج‌های ۱ تا ۳ و بخش‌هایی از ۴ روی سند محصول جدید پیاده شدند — ۵۸ ابزار (۲۸ خواندنی + ۳۰ نوشتنی، همه از مسیر propose→confirm و post-verify): خواندن‌های منو/سفارش/میز و رزرو/خرید/گزارش/هزینه/شیفت و صندوق/امتیاز و شکایت (بدون متن آزاد)/بدهی/کارکنان/اشتراک و `daily_briefing`؛ نوشتن‌های `item_update`/`menu_update`/`category_update`/`recipe_upsert`/`order_status` (بدون لغو)/میز و رزرو (بدون لغو)/سفارش خرید پیش‌نویس و دریافت/صندوق/شروع و بستن شیفت مالک (risk 3 با `expectedCash` مُهرشدهٔ سرور)/هزینه/پاسخ شکایت (بدون ارسال)/نمایش امتیاز/تخصیص صندوق کارمند (risk 3)/تسویه بدهی (risk 3 با `expectedBalance` مُهرشده و ردّ stale). لغو، ریفاند، ارسال کمپین/پیام، اعتبارنامه و تغییر سطح دسترسی، حذف دائمی و خرید اشتراک ابزار نیستند و فقط راهنمای پنل‌اند (§۶.۴/§۶.۵). `W1-03` (redaction بازگشتی خروجی ابزار به مدل) و `W1-06` کامل شد: clarification + pendingIntent روی turn ذخیره و با `POST /assistant/message {clarification}` بی‌round-trip مدل resume می‌شود، evidence/grounding هم روی turn می‌ماند تا reload همان را نشان دهد. `W1-08` grouping قطعی (≤۲۴ ابزار، خواندنی‌ها اول؛ بدون تطابق = همهٔ ابزارها) و گادارد عدم ارائه در حلقه. `W1-07` تله‌متری روی turn (`requestId/modelName/toolName/tokens/latencyMs`) + `GET /assistant/admin/metrics` و صفحهٔ ادمین «کیفیت دستیار»؛ قیمت‌گذاری هزینه (pricing) هنوز نیست. موج ۲: ماژول `knowledge` با کاتالوگ قابلیت واقعی وب/موبایل (کمپین صریحاً غیرمنتشر)، ingest‏ CLI روی `KnowledgeDocument/Chunk` (ستون `Float[]` به‌جای pgvector تا image‏ postgres عوض نشود؛ رتبه‌بندی keyword همیشه + cosine فقط وقتی سرویس embedding هست و fail-open)، و ابزارهای `app_help`/`capability_lookup` با citation و abstain صریح. دامنهٔ این انتشار فقط بک‌اند، وب و پنل ادمین است؛ تغییرات موبایلِ دستیار عمداً وارد انتشار نشد و هم‌ارزی وب/موبایل برای این انتشار ادعا نمی‌شود. سناریوهای پوشش‌داده‌شده در آزمون بک‌اند پاس شدند؛ تأیید مسیر واقعی وب (مرورگر، حساب آزمایشی، مدل واقعی) در staging باقی است و تا آن تأیید نشود پذیرش کامل §۸ اعلام نمی‌شود. باقی‌مانده: `W1-08` e2e روی Postgres واقعی، `W2-07` eval harness و rerank، `W4-01` streaming، `W4-02` provider/pricing، `W4-03` Redis throttler، و تصمیم §۸ برای لغو/ریفاند/ارسال بیرونی و نسخهٔ کارمند/مشتری.
>
> **وضعیت موج ۰:** تمام تسکهای `W0-01`…`W0-15` پیاده شدند. بکاند: eslint پاک، ۱۴۰ سوئیت / ۲۴۴۵ تست، build موفق. وب: lint/test/build سبز (۵۳ فایل / ۵۹۲ تست). موبایل: gate BLOCKED (نبود Flutter SDK)؛ `lib/l10n/gen/` دستی بهروز شد و با SDK باید دوباره generate و diff آن تایید شود.
>
> **پیشنهاد اولیه (بایگانی):** `W0-01` (نقش/مستأجر) — کوچک، بدون migration، و پیش‌نیاز امنیتی بقیه.

> **هم‌زمانی:** تسک‌های بک‌اند موج ۰ به‌دلیل فایل‌های مشترک (`assistant.service.ts` و `assistant-tools.ts`) **سری** هستند؛ وب (`W0-07/08`)، موبایل (`W0-15`) و مستندات می‌توانند پس از قرارداد `W0-03` موازی پیش بروند. در موج‌های بعدی، `W3-*` را می‌توان پس از `W1-05` موازی کرد (هر ابزار یک فایل/هندلر مستقل دارد).

</div>
