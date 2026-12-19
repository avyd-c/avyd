# مدل دادهٔ بک‌اند

<div dir="rtl">

مدل رابطه‌ای PostgreSQL با Prisma 7. منبع حقیقت: `backend/prisma/schema.prisma`؛
تاریخچهٔ اسکیما: `backend/prisma/migrations/`.

**مدل کسب‌وکار: هر `User` یک کسب‌وکار/شعبه است.** هیچ موجودیت `Branch` جداگانه‌ای
وجود ندارد؛ `userId`/`ownerId` کلید tenant است و در همهٔ جدول‌های عملیاتی یک
`FOREIGN KEY` واقعی به `users.id` است.

---

## فهرست مدل‌ها

| دامنه | مدل | جدول | توضیح |
| --- | --- | --- | --- |
| کاربر | `User` | `users` | حساب کسب‌وکار/ادمین، پروفایل، پلن جاری؛ `pendingOrderTtlMinutes` (پیش‌فرض ۶۰، صفر = غیرفعال) برای انقضای خودکار سفارش‌های معلق |
| کاربر | `Media` | `media` | فایل آپلودشده، مالک واقعی |
| منو | `Menu` | `menus` | منو (slug, theme, accent, cardStyle, languages) |
| منو | `MenuTranslation` | `menu_translations` | ترجمهٔ منو، یک ردیف per lang |
| منو | `Category` | `categories` | دستهٔ آیتم |
| منو | `CategoryTranslation` | `category_translations` | ترجمهٔ دسته |
| منو | `Item` | `items` | آیتم منو |
| منو | `ItemTranslation` | `item_translations` | ترجمهٔ آیتم |
| منو | `ItemOptionGroup` / `ItemOption` | `item_option_groups` / `item_options` | گروه گزینه و گزینه‌ها با `sortOrder` |
| سفارش | `Order` | `orders` | سفارش با اسنپ‌شات قیمت/نام |
| سفارش | `OrderItem` | `order_items` | خط سفارش، FK اختیاری به `items` (SetNull) |
| سفارش | `OrderItemOption` | `order_item_options` | گزینه‌های انتخاب‌شده در همان لحظه |
| سفارش | `OrderStatusEntry` | `order_status_entries` | تاریخچهٔ تغییر وضعیت |
| سفارش | `OrderStockDebit` | `order_stock_debits` | مصرف انبار در تأیید سفارش |
| سفارش | `CustomerDebt` | `customer_debts` | بدهی نقدی، یک ردیف per order؛ FK اختیاری به `Customer` |
| مشتری | `Customer` | `customers` | مشتری per-tenant؛ یکتا با `[userId, phone]`، حذف نرم با `deletedAt` |
| مشتری | `PointsLedger` | `points_ledger` | دفتر امتیازهای باشگاه مشتریان: فقط-افزودنی، `reference` یکتا (idempotency)، FK اختیاری به سفارش (SetNull)؛ تنظیمات loyalty روی `users` |
| حریم داده | `RetentionPolicy` | `retention_policies` | سیاست نگهداری per-tenant per-category (`assistant_conversations`، `order_pii`؛ صفر = غیرفعال) با ایندکس یکتا `[userId, category]` (#229) |
| سفارش | `OrderCounter` | `order_counters` | شمارندهٔ شمارهٔ سفارش per owner |
| کارمند | `Employee` | `employees` | کارمند (رمز hashشده) |
| کارمند | `CashRegister` | `cash_registers` | صندوق |
| کارمند | `EmployeeCashRegister` | `employee_cash_registers` | رابطهٔ چندبه‌چند کارمند↔صندوق |
| کارمند | `Shift` | `shifts` | شیفت باز/بسته با گردش نقدی |
| انبار | `InventoryItem` | `inventory_items` | کالا؛ soft delete با `isDeleted` |
| انبار | `StockBatch` | `stock_batches` | لات FIFO |
| انبار | `InventoryTransaction` | `inventory_transactions` | دفتر immutable |
| انبار | `StockProposal` | `stock_proposals` | پیشنهاد کارمند، تصمیم مالک |
| انبار | `Recipe` / `RecipeIngredient` | `recipes` / `recipe_ingredients` | رسپهٔ جاری |
| انبار | `RecipeVersion` / `RecipeVersionIngredient` | `recipe_versions` / `recipe_version_ingredients` | نسخهٔ immutable |
| اشتراک | `SubscriptionPlan` | `subscription_plans` | پلن و limits |
| اشتراک | `SubscriptionDuration` | `subscription_durations` | مدت/قیمت |
| اشتراک | `DiscountCode` | `discount_codes` | کد تخفیف |
| اشتراک | `UserSubscription` | `user_subscriptions` | خرید/وضعیت |
| اشتراک | `AiUsage` | `ai_usages` | شمارندهٔ ماهانه |
| دستیار | `AssistantConversation` / `AssistantConversationTurn` | `assistant_conversations` / `assistant_conversation_turns` | گفتگو و turnها؛ ستون پیشنهاد: `argsHash`، `recipeHash`، `riskLevel`، `expiresAt` (Migration `20261209000000_assistant_proposal_fields`)؛ `(conversationId, sortOrder)` یکتا (Migration `20261211000000_assistant_turn_order_unique`)؛ `AssistantConversation.memory Json?` (حافظهٔ محدود گفتگو، Migration `20261214120000_assistant_memory`، #265) |
| اعلان | `Message` | `messages` | صندوق in-app |
| اعلان | `PushSubscription` | `push_subscriptions` | Web Push |
| نظرسنجی | `Rating` | `ratings` | یک رأی per (item, device) |
| شکایت | `Complaint` | `complaints` | شکایت عمومی + پاسخ مالک |
| ممیزی | `AuditLog` | `audit_logs` | ثبت تغییرات ادمین، نوشته‌های تأییدشدهٔ دستیار و اقدام‌های پرخطر کسب‌وکار (append-only)؛ ستون‌های `source` (پیشفرض `manual`)، `requestId`، `conversationId` (بدون FK — حذف گفتگو Audit را پاک نمیکند) و مقادیر جدید `AuditTarget`: `menu`، `category`، `item`، `inventory`، `order`، `assistant`، `employee` (Migrationها `20261210000000_audit_assistant` و `20261213000001_audit_tenant`؛ `ownerId` بدون FK با ایندکس `[ownerId, createdAt desc]` برای اقدام‌های پرخطر کسب‌وکار) |

> جدول‌های `schema_migrations` قدیمی MongoDB حذف شده‌اند؛ تاریخچه اکنون
> `_prisma_migrations` است و با `prisma migrate deploy` اعمال می‌شود.

---

## قواعد کلیدی

- **اسنپ‌شات قیمت/نام در سفارش:** ویرایش منو بعداً سفارش قدیمی را تغییر نمی‌دهد.
- **دفتر انبار immutable:** اصلاح = ردیف جدید، هرگز UPDATE/DELETE.
- **مالکیت per-user:** هر ریشهٔ عملیاتی `userId`/`ownerId` دارد و در `where`
  فیلتر می‌شود؛ رکورد tenant دیگر ۴۰۴ است، نه ۴۰۳.
- **حذف:** دادهٔ وابسته به کسب‌وکار (منو، سفارش، انبار، رسپه) با حذف کاربر `Cascade` می‌شود؛
  مراجع تاریخی اختیاری مثل `createdBy`/`proposedBy`/`decidedBy` و `SetNull` می‌شوند.
  کالاهای انبار soft-delete می‌شوند و مسیر حذف سخت ندارند؛ حذف سخت فقط در cascade کاربر رخ می‌دهد.
- **enumها** در PostgreSQL به‌صورت enum نوع‌دار تعریف شده‌اند؛ TypeScript همچنان
  const array + union است.
- **زمان‌ها** `timestamptz` هستند؛ پول `Int` ریال و کمیت/بهای واحد `Float` است.
- **چک‌های دیتابیس:** `prisma/migrations/*_integrity_checks` قواعدی مثل
  `qty >= 1`، `stars 1..5` و مبالغ غیرمنفی را در خود دیتابیس اعمال می‌کند.

---

## ایندکس‌ها

در `schema.prisma` با `@@index` / `@@unique` تعریف می‌شوند. مهم‌ترین‌ها:

- `orders (userId, orderNumber)` یکتا، `(userId, status, createdAt desc)`،
  `(userId, updatedAt desc)` برای فید دلتا.
- `menus.slug` یکتا؛ `item_translations (itemId, lang)` یکتا.
- `inventory_transactions (userId, itemId, createdAt desc)` و
  `(userId, type, createdAt desc)`.
- `ratings (itemId, deviceId)` یکتا؛ `push_subscriptions (userId, endpoint)` یکتا؛
  `ai_usages (userId, month)` یکتا.

---

## به‌روزرسانی

- مدل جدید → `prisma/schema.prisma` + یک migration + این جدول.
- تغییر رابطه → همین‌جا و در TSDoc مدل.
- هرگز migration را دستی روی دیتابیس production اجرا نکنید؛ فقط
  `prisma migrate deploy` در CMD بک‌اند.

</div>
