# بررسی چندشعبه‌ای‌سازی مدل داده و آمادگی Enterprise (#211)

<div dir="rtl">

> **نوع سند:** تحقیق و طراحی، بدون پیاده‌سازی
> **تاریخ بررسی:** 2026-12-13
> **دامنه:** `backend/`، `frontend/`، `admin/`، `mobile/`، `docs/`
> **خارج از دامنه:** تغییر API، مهاجرت داده، تغییر کد برنامه
> **مسیر این سند:** `docs/03-backend/multi-branch-investigation.md`

---

## ۰. خلاصهٔ اجرایی

1. مدل فعلی صریحاً «یک کسب‌وکار = یک شعبه» است؛ `User` خودِ tenant است و `userId`/`ownerId` کلید tenant در همهٔ جدول‌های عملیاتی است (`backend/prisma/schema.prisma:3-5`، `docs/03-backend/data-model.md:8-10`).
2. هیچ موجودیت `Branch` وجود ندارد. ۲۳ مدل از ۴۳ مدل اسکیما کلید tenant مستقیم دارند و ۷۵ فایل غیر‌اسپک در ۱۷ ماژول بک‌اند (حدود ۱۵۴۵ خط ارجاع) به `userId`/`ownerId` اشاره می‌کنند.
3. هویت tenant فقط از توکن می‌آید: `ownerId` در JWT (`backend/src/auth/interfaces/jwt-payload.interface.ts:1-7`) و الگوی همهٔ کنترلرها `user.ownerId || user.userId` است. این نقطهٔ قوت اصلی است: یک بُعد شعبه می‌تواند بدون جایگزینی کلید tenant اضافه شود.
4. طرح پیشنهادی: `Branch` فرزند `User` بماند، `userId`/`ownerId` روی همهٔ ردیف‌ها حفظ شود و `branchId` فقط بُعد مکان اضافه کند؛ برای tenantهای موجود یک شعبهٔ ضمنی با شناسهٔ قطعی ساخته می‌شود.
5. **تصمیم:** NO-GO برای مهاجرت کامل مالکیت چندشعبه‌ای در این چرخه؛ **GO مشروط** فقط برای برش اول «بُعد شعبه در گزارش‌گیری/انتساب» پس از تصمیم‌های محصولی فهرست‌شده در §۱۱.

---

## ۱. دامنه، روش و محدودیت‌ها

### ۱.۱ صورت مسئله

Issue #211 (خوانده‌شده با `gh issue view 211`) می‌خواهد پیش از هر پیاده‌سازی، هزینه و ریسک تغییر کلید tenant مشخص شود. معیار پذیرش آن:

- سندی خارج از سورس برنامه که هر ماژول متأثر را با شاهد `file:line` فهرست کند.
- اسکیمای پیشنهادی که UUIDهای موجود را پایدار نگه دارد و هرگز دادهٔ بین‌tenant لو ندهد.
- توصیه با پیش‌نیازها و نقطهٔ تصمیم صریح.

### ۱.۲ روش

- اسکیمای کامل `backend/prisma/schema.prisma` (۴۳ مدل) خوانده شد.
- ۲۷ فایل کنترلر و ۱۵۴ دکوراتور روت شمارش شد؛ هویت tenant در همهٔ روت‌های خصوصی از `@User()` می‌آید.
- با `rg -c --glob '!*.spec.ts' -e 'userId|ownerId' backend/src/<module>` تعداد فایل و خط هر ماژول شمارش شد؛ خروجی خام در §۱۳ آمده است.
- repositoryها، سرویس‌ها، محدودیت پلن، ابزارهای دستیار، ناوبری سه پنل و ۲۲ مهاجرت Prisma بازبینی شد.

### ۱.۳ محدودیت‌ها

- **هیچ کوئری دیتابیسی اجرا نشد** (این بررسی فقط خواندن سورس بود). حجم دادهٔ production، زمان مهاجرت و پلن اجرایی واقعی قابل تعیین نبود.
- **هیچ تست یا برنامه‌ای اجرا نشد**؛ این سند فقط مستندات است و دروازهٔ کد را تغییر نمی‌دهد.
- ادعاهای رقبا در Issue #211 بررسی نشد (صفحه‌های بیرونی در این بررسی خوانده نشدند).
- تصمیم‌های محصولی (قیمت‌گذاری per شعبه، اشتراک منو/انبار بین شعبه‌ها، شماره‌گذاری سفارش) در کد وجود ندارند و نمی‌توان از کد استنتاجشان کرد؛ در §۱۲ فهرست شده‌اند.
- در این بررسی، رانش مستندات هم دیده شد: `docs/03-backend/README.md:11` از «۱۵ اسکیما» حرف می‌زند در حالی که اسکیما ۴۳ مدل دارد، و شمارش فعلی اسپک‌های فرانت‌اند ۱۰۱ فایل است در حالی که `AGENTS.md` عدد ۱۰۰ را نقل می‌کند. این سند آن‌ها را اصلاح نمی‌کند.

### ۱.۴ قرارداد شاهد

هر ادعا با `مسیر:خط` ارجاع دارد. عددها یا از خروجی فرمان‌های §۱۳ هستند یا از شمارش دکوراتورهای روت.

---

## ۲. موجودی: هر جای کلید tenant، به تفکیک ماژول

### ۲.۰ هویت tenant و نشست

| موضوع | شاهد |
| --- | --- |
| شکل claim توکن؛ `ownerId` یعنی tenant | `backend/src/auth/interfaces/jwt-payload.interface.ts:1-7` |
| ورود مالک: `ownerId: user.id` | `backend/src/auth/services/auth.service.ts:30` |
| ورود/تمدید کارمند: `ownerId` از ردیف `Employee` | `backend/src/auth/services/auth.service.ts:94-100`، `:167-171` |
| استراتژی JWT: `ownerId: payload.ownerId || payload.userId` | `backend/src/auth/strategies/jwt.strategy.ts:86`، `:93` |
| کلید کش تعلیق tenant | `backend/src/auth/services/token.service.ts:69`، `:485-496` |
| ساخت claimها | `backend/src/auth/services/token.service.ts:120-124` |
| کاربر: خودِ کاربر با `id` | `backend/src/user/services/user.repository.ts:37-40`، `:58-71`، `:114-116` |
| حذف tenant: مسیرهای `Media` با `ownerId` | `backend/src/user/services/user.service.ts:161-189` |

**ارزیابی:** نشست امروز هیچ بُعد مکانی ندارد. `ownerId` در توکن، tenant است، نه شعبه. برای چندشعبه‌ای شدن یا باید claim شعبه اضافه شود یا انتخاب شعبه در هر درخواست (هدر/query) بیاید و سمت سرور با `Branch.ownerId` اعتبارسنجی شود. این تغییر «قرارداد API» است و در این سند خارج از دامنه است (§۱۱).

### ۲.۱ منو و محتوا

| شاهد | خط |
| --- | --- |
| روت عمومی منو با slug | `backend/src/menu/controller/menu.controller.ts:42-61` |
| روت خصوصی: `const ownerId = user.ownerId || user.userId` | `backend/src/menu/controller/menu.controller.ts:72` |
| فیلتر منوهای مالک | `backend/src/menu/services/menu.repository.ts:321-338` |
| فیلتر منو در update | `backend/src/menu/services/menu.repository.ts:448-456` |
| حذف منو با `{ id, userId }` | `backend/src/menu/services/menu.repository.ts:609-634` |
| مالکیت دسته از طریق `menu.userId` | `backend/src/menu/services/category.repository.ts:113-120`، `:139-142`، `:224-227` |
| مالکیت آیتم از طریق `category.menu.userId` | `backend/src/menu/services/item.repository.ts:198-207`، `:230-236`، `:319-322` |
| اسکیما | `backend/prisma/schema.prisma:310-333` (`Menu.userId:313-314`، `slug @unique:318`، `@@index([userId]):331`) |

### ۲.۲ سفارش، بدهی و مشتری

| شاهد | خط |
| --- | --- |
| سفارش عمومی با slug | `backend/src/order/controllers/order.controller.ts:40-49` |
| سفارش دستی: `ownerId` از توکن | `backend/src/order/controllers/order.controller.ts:59` |
| بدهی‌ها و جزئیات با `ownerId`/`employeeId` | `backend/src/order/controllers/order.controller.ts:102-145` |
| توکن لغو و تغییر وضعیت | `backend/src/order/controllers/order.controller.ts:154-166` |
| لیست/خلاصه/روند/فید | `backend/src/order/controllers/orders.controller.ts:22-28`، `:42-44`، `:49-51`، `:58-61` |
| شمارندهٔ سفارش per user | `backend/src/order/services/order.repository.ts:232-236` |
| خواندن سفارش با `{ id, userId }` | `backend/src/order/services/order.repository.ts:324-333` |
| `listWhere` + فیلتر `userId` | `backend/src/order/services/order.repository.ts:653-667` |
| SQL خام بدهی با `"userId"` | `backend/src/order/services/order.repository.ts:509-530` |
| گذار وضعیت با `{ id, userId, status }` | `backend/src/order/services/order.repository.ts:547-569` |
| sweep سفارش‌های معلق | `backend/src/order/services/order.repository.ts:636-646` |
| شمارش وضعیت/خلاصه | `backend/src/order/services/order.repository.ts:787-834` |
| مصرف انبار سفارش | `backend/src/order/services/order.repository.ts:857-905` |
| انتخاب صندوق در زمان سفارش | `backend/src/order/services/order.service.ts:442-457` |
| مشتری: همهٔ کوئری‌ها با `userId` | `backend/src/customer/services/customer.repository.ts:99-269` |
| داده‌های مشتری (retention/export/erase) | `backend/src/customer/services/customer-data.repository.ts:66-339` |
| پاک‌سازی نگهداری | `backend/src/customer/services/retention-purge.service.ts:107-199` |
| اسکیما سفارش | `backend/prisma/schema.prisma:569-632` (یونیک `[userId, orderNumber]:624`، ایندکس‌ها `625-630`) |
| اسکیما شمارنده | `backend/prisma/schema.prisma:732-744` (`userId @unique:735`) |
| اسکیما بدهی | `backend/prisma/schema.prisma:707-730` |
| اسکیما مشتری | `backend/prisma/schema.prisma:757-780` (`@@unique([userId, phone]):776`) |

### ۲.۳ انبار و رسپی

| شاهد | خط |
| --- | --- |
| کنترلر انبار: `userId` از توکن | `backend/src/inventory/controller/inventory.controller.ts:50-282` |
| کنترلر رسپی | `backend/src/inventory/controller/recipe.controller.ts:33-92` |
| ارزش‌گذاری انبار | `backend/src/inventory/services/inventory.service.ts:1534-1551` |
| کم‌موجودی با SQL خام روی `"userId"` | `backend/src/inventory/services/inventory.service.ts:1581-1595` |
| خروجی CSV | `backend/src/inventory/services/inventory.service.ts:1604-1612` |
| رسپی‌ها با `userId` | `backend/src/inventory/services/recipe.service.ts:166`، `:247`، `:264`، `:309`، `:350`، `:380` |
| اسکیما | `backend/prisma/schema.prisma:806-835`، `:837-868`، `:870-907`، `:909-946`، `:948-1020` |

### ۲.۴ کارمند، صندوق و شیفت

| شاهد | خط |
| --- | --- |
| `ownerId` در کنترلر صندوق | `backend/src/employee/cash-register.controller.ts:38-39`، `:47-52`، `:64-65`، `:77-78`، `:90-91` |
| `@User()` در کنترلر کارمند | `backend/src/employee/employee.controller.ts:37`، `:46`، `:55`، `:67`، `:86` |
| `@User()` در کنترلر شیفت | `backend/src/employee/shift.controller.ts:37`، `:58`، `:73`، `:86`، `:98`، `:113`، `:123` |
| فیلتر صندوق/کارمند | `backend/src/employee/services/cash-register.service.ts:50-52`، `:63-67`، `:74-78` |
| فیلتر کارمند | `backend/src/employee/services/employee.service.ts:94-108`، `:121-137` |
| شیفت باز مالک | `backend/src/employee/services/shift.service.ts:116-128` |
| قفل ردیف `users` برای باز کردن شیفت | `backend/src/employee/services/shift.service.ts:121-123` |
| شیفت باز/لیست | `backend/src/employee/services/shift.service.ts:363`، `:425` |
| ایندکس یکتای جزئی شیفت | `backend/prisma/migrations/20261205000000_shift_open_unique/migration.sql:33-39` |
| اسکیما | `backend/prisma/schema.prisma:477-496`، `:498-520`، `:522-531`، `:533-565` |

### ۲.۵ پلن، اشتراک و محدودیت‌ها

| شاهد | خط |
| --- | --- |
| کنترلر اشتراک: `userId` از توکن | `backend/src/subscription/subscription.controller.ts:41`، `:53`، `:65`، `:77`، `:89` |
| سقف فضای رسانه per owner | `backend/src/subscription/services/plan-limits.service.ts:283-286` |
| سهمیهٔ AI با `[userId, month]` | `backend/src/subscription/services/plan-limits.service.ts:315-340` |
| مصرف پلن: منو/دسته/آیتم/کارمند/صندوق/رسانه | `backend/src/subscription/services/plan-limits.service.ts:371-399` |
| اشتراک کاربر | `backend/src/subscription/services/subscription.service.ts:366`، `:711` |
| گیت‌های قابلیت در منو/انبار/سفارش | `backend/src/menu/services/menu.service.ts:372`، `:593`، `:768`؛ `backend/src/inventory/services/inventory.service.ts:253`؛ `backend/src/order/services/order.service.ts:575`، `:615` |
| اسکیما | `backend/prisma/schema.prisma:1044-1074` (سقف‌ها `1054-1064`)، `:1117-1144`، `:1146-1160` (`@@unique([userId, month]):1158`)، `User.currentPlanId:269-272` |

### ۲.۶ دستیار

| شاهد | خط |
| --- | --- |
| کنترلر | `backend/src/assistant/controllers/assistant.controller.ts:59`، `:68`، `:87`، `:107`، `:119`، `:130` |
| مالکیت گفتگو | `backend/src/assistant/services/assistant-conversation.service.ts:413-418`، `:432-436`، `:453-459` |
| کلید کش context: `assistant:ctx:{userId}` | `backend/src/assistant/services/assistant-context.service.ts:13-14`، `:73-84` |
| ساخت snapshot از منوهای مالک | `backend/src/assistant/services/assistant-context.service.ts:123-133` |
| اجرای ابزارهای نوشتن با `userId` | `backend/src/assistant/services/assistant.service.ts:825-847` |
| ثبت audit دستیار | `backend/src/assistant/services/assistant.service.ts:690-691` |
| اسکیما | `backend/prisma/schema.prisma:1164-1208` |

### ۲.۷ گزارش‌ها

| شاهد | خط |
| --- | --- |
| کنترلر: `ownerId` و `employeeId` | `backend/src/reports/reports.controller.ts:26-31` |
| همهٔ خواندن‌ها با `userId` | `backend/src/reports/reports.repository.ts:32`، `:49-55`، `:81-88`، `:119-121`، `:136-150` |
| سرویس: فروش/انبار/شیفت | `backend/src/reports/reports.service.ts:164-215`، `:293-331`، `:367-382` |

### ۲.۸ ممیزی

| شاهد | خط |
| --- | --- |
| نمای tenant: `ownerId` از توکن | `backend/src/audit/controllers/audit.controller.ts:21-42` |
| نمای ادمین: فیلتر بین‌tenantی | `backend/src/audit/controllers/audit.controller.ts:44-58` |
| فیلتر repository | `backend/src/audit/services/audit.repository.ts:16`، `:57`، `:104`، `:123` |
| سرویس tenant | `backend/src/audit/services/audit.service.ts:50-71` |
| اسکیما | `backend/prisma/schema.prisma:1212-1246` (`ownerId` بدون FK: `1218-1222`، ایندکس `1244`) |

### ۲.۹ رسانه، پیام و اعلان

| شاهد | خط |
| --- | --- |
| رسانه: `ownerId` | `backend/src/media/controller/media.controller.ts:41-102`؛ `backend/src/media/services/media.repository.ts:68-111`، `:280-307` |
| پیام: `userId` | `backend/src/messaging/services/message.repository.ts:41-152`؛ `backend/src/messaging/services/message.service.ts:39` |
| Push: `userId` | `backend/src/push/controller/push.controller.ts:45`، `:62`؛ `backend/src/push/services/push-subscription.repository.ts:26-74`؛ `backend/src/push/services/push.service.ts:102-257` |
| اسکیما | `backend/prisma/schema.prisma:453-473`، `:1272-1288`، `:1290-1309` (`@@unique([userId, endpoint]):1306`) |

### ۲.۱۰ شکایت و امتیاز

| شاهد | خط |
| --- | --- |
| شکایت | `backend/src/complaint/controllers/complaint.controller.ts:48`، `:69`، `:85`؛ `backend/src/complaint/services/complaint.repository.ts:18-159` |
| امتیاز: خواندن عمومی/مالک | `backend/src/ratings/controllers/ratings.controller.ts:55-75` |
| به‌روزرسانی مالک | `backend/src/ratings/controllers/ratings.controller.ts:79-88` |
| فیلتر مالک از طریق آیتم→دسته→منو | `backend/src/ratings/services/ratings.repository.ts:173-184` |
| اسکیما | `backend/prisma/schema.prisma:1248-1270`، `:1311-1328` (بدون کلید tenant) |

### ۲.۱۱ ادمین (پلتفرم، بین‌tenantی)

| شاهد | خط |
| --- | --- |
| `@User()` و `userId` ادمین | `backend/src/admin/admin.controller.ts:81`، `:95-96`، `:125-127`، `:190-257` |
| به‌روزرسانی/تعلیق tenant | `backend/src/admin/admin.service.ts:111-149` |
| تحلیل: گروه‌بندی سفارش‌ها بر `userId` | `backend/src/admin/admin.service.ts:620-694` |

ادمین کلید tenant ندارد؛ نقش `admin` است و روی ریشه‌های tenant کار می‌کند. بُعد شعبه اینجا یعنی فیلتر/ستون اضافه در گزارش‌ها، نه مالکیت.

### ۲.۱۲ عمومی و بدون کلید tenant

- `recommendations` عمومی است و هیچ ارجاعی به `userId`/`ownerId` ندارد: `backend/src/recommendations/recommendations.controller.ts:14-27`.
- `upload` کلید tenant ندارد؛ مسیر فایل بر اساس نوع منبع است: `backend/src/upload/decorators/upload-form.decorator.ts:4` و مسیرها در `backend/src/menu/controller/menu.controller.ts:103`، `:116`؛ `backend/src/menu/controller/item.controller.ts:33`، `:46`؛ `backend/src/menu/controller/category.controller.ts:33`، `:46`؛ `backend/src/user/user.controller.ts:49`؛ `backend/src/media/controller/media.controller.ts:40`؛ `backend/src/admin/admin.controller.ts:76`.
- `common` هیچ ارجاعی به کلید tenant ندارد (شمارش §۱۳).

---

## ۳. مدل‌های اسکیما با کلید tenant

اسکیما ۴۳ مدل دارد. ۱ مدل ریشهٔ tenant است، ۲۳ مدل کلید tenant مستقیم دارند و ۱۹ مدل بدون کلید مستقیم‌اند.

### ۳.۱ ریشه

| مدل | فیلد | خط | توضیح |
| --- | --- | --- | --- |
| `User` | خودش tenant است | `backend/prisma/schema.prisma:236-306` | پروفایل کسب‌وکار، نقش، پلن جاری |

### ۳.۲ مدل‌های دارای کلید tenant

| مدل | فیلد | خط |
| --- | --- | --- |
| `Menu` | `userId` | `backend/prisma/schema.prisma:313-314` |
| `Media` | `ownerId` | `:456-457` |
| `CashRegister` | `ownerId` | `:480-481` |
| `Employee` | `ownerId` | `:501-502` |
| `Shift` | `ownerId` | `:536-537` |
| `Order` | `userId` | `:572-573` |
| `CustomerDebt` | `userId` | `:710-711` |
| `OrderCounter` | `userId` | `:735` |
| `Customer` | `userId` | `:760-761` |
| `RetentionPolicy` | `userId` | `:790-791` |
| `InventoryItem` | `userId` | `:809-810` |
| `StockBatch` | `userId` | `:840-841` |
| `InventoryTransaction` | `userId` + `createdBy` | `:873-874`، `:897-898` |
| `StockProposal` | `userId` + `proposedByUserId`/`decidedBy` | `:912-913`، `:927-934` |
| `Recipe` | `userId` | `:951-952` |
| `RecipeVersion` | `userId` + `createdBy` | `:997-998`، `:1008-1009` |
| `UserSubscription` | `userId` | `:1120-1121` |
| `AiUsage` | `userId` | `:1149-1150` |
| `AssistantConversation` | `userId` | `:1167-1168` |
| `AuditLog` | `ownerId` (nullable، بدون FK) | `:1218-1222` |
| `Complaint` | `userId` | `:1251-1252` |
| `Message` | `userId` | `:1275-1276` |
| `PushSubscription` | `userId` | `:1293-1294` |

### ۳.۳ مدل‌های بدون کلید مستقیم

- فرزندان tenant: `MenuTranslation` (`:335-347`)، `Category` (`:349-366`)، `CategoryTranslation` (`:368-379`)، `Item` (`:381-405`)، `ItemTranslation` (`:407-419`)، `ItemOptionGroup` (`:421-435`)، `ItemOption` (`:437-449`)، `EmployeeCashRegister` (`:522-531`)، `OrderItem` (`:634-654`)، `OrderItemOption` (`:656-668`)، `OrderStatusEntry` (`:670-684`)، `OrderStockDebit` (`:686-705`)، `AssistantConversationTurn` (`:1181-1208`)، `RecipeIngredient` (`:971-989`)، `RecipeVersionIngredient` (`:1022-1040`).
- پلتفرمی: `SubscriptionPlan` (`:1044-1074`)، `SubscriptionDuration` (`:1076-1091`)، `DiscountCode` (`:1093-1115`).
- مشتق: `Rating` (`:1311-1328`) که tenant از `Item → Category → Menu` می‌آید (`backend/src/ratings/services/ratings.repository.ts:173-184`).

**نکته:** `AuditLog.ownerId` عمداً بدون FK است تا حذف tenant تاریخ ممیزی را نبرد (`backend/prisma/schema.prisma:1218-1222`). هر طرح شعبه باید همین اصل را برای `branchId` حفظ کند.

---

## ۴. طبقه‌بندی: کدام مدل `branchId` می‌گیرد؟

| مدل | کلاس | دلیل | شاهد |
| --- | --- | --- | --- |
| `User` | ریشهٔ tenant، بدون تغییر | صورتحساب، پلن، نشست و هویت tenant | `backend/prisma/schema.prisma:236-306` |
| `Branch` | **جدید** | موجودیت مکان | — |
| `Menu` | شعبه‌محور | منوی عمومی با slug شناسایی می‌شود و QR هر شعبه به منوی خودش می‌رسد؛ `slug` سراسری یکتاست | `backend/prisma/schema.prisma:318`؛ `backend/src/menu/controller/menu.controller.ts:42-61` |
| `Category`/`Item` | مشتق از `Menu` | مالکیت از زنجیرهٔ منو می‌آید؛ در برش اول `branchId` مستقیم لازم نیست | `backend/src/menu/services/category.repository.ts:113-120`؛ `backend/src/menu/services/item.repository.ts:198-207` |
| `Order` | شعبه‌محور | سفارش در یک مکان تحویل می‌شود و به صندوق/شیفت/منو وصل است | `backend/prisma/schema.prisma:569-632` (`575-582`) |
| `OrderCounter` | بسته به تصمیم شماره‌گذاری | اگر شمارهٔ سفارش per شعبه باشد باید کلیدش عوض شود، وگرنه tenant-wide می‌ماند | `backend/prisma/schema.prisma:735`؛ `backend/src/order/services/order.repository.ts:232-236` |
| `Customer` | tenant-wide | هویت مشتری با `[userId, phone]` یکی است و مشتری می‌تواند در چند شعبه سفارش دهد | `backend/prisma/schema.prisma:748-780` (`776`) |
| `CustomerDebt` | tenant-wide + انتساب مبدأ | دفتر بدهی مشتری است، نه دارایی فیزیکی یک شعبه؛ `branchId` اختیاری برای مبدأ | `backend/prisma/schema.prisma:707-730` |
| `InventoryItem`/`StockBatch`/`InventoryTransaction`/`StockProposal` | شعبه‌محور | موجودی فیزیکی و دفتر انبار متعلق به مکان است | `backend/prisma/schema.prisma:806-946`؛ `backend/src/inventory/services/inventory.service.ts:1534-1551` |
| `Recipe`/`RecipeVersion` | tenant-wide در برش اول | تعریف محصول مشترک است؛ مصرف از انبار شعبه رخ می‌دهد | `backend/prisma/schema.prisma:948-1020`؛ `backend/src/inventory/services/recipe.service.ts:166` |
| `CashRegister`/`Shift`/`Employee` | شعبه‌محور | صندوق و شیفت فیزیکی‌اند؛ کارمند در یک شعبه کار می‌کند | `backend/prisma/schema.prisma:477-565` |
| `EmployeeCashRegister` | تابع هر دو | باید invariant «کارمند و صندوق یک شعبه» داشته باشد | `backend/prisma/schema.prisma:522-531` |
| `Media` | tenant-wide | کتابخانهٔ مشترک دارایی‌ها؛ `branchId` اختیاری تگ | `backend/prisma/schema.prisma:453-473` |
| `SubscriptionPlan`/`SubscriptionDuration`/`DiscountCode`/`UserSubscription`/`AiUsage` | tenant-wide | صورتحساب و سهمیه در سطح کسب‌وکار است | `backend/prisma/schema.prisma:1044-1160`؛ `backend/src/subscription/services/plan-limits.service.ts:371-399` |
| `AssistantConversation`/`Turn` | tenant-wide | تاریخچهٔ گفتگو مالک است؛ context شعبه per request | `backend/src/assistant/services/assistant-conversation.service.ts:453-459`؛ `backend/src/assistant/services/assistant-context.service.ts:13-14` |
| `AuditLog` | tenant-wide + `branchId` اختیاری | کلید `ownerId` هرگز جایگزین نمی‌شود؛ شعبه فقط انتساب است | `backend/prisma/schema.prisma:1218-1222` |
| `Complaint` | tenant-wide + `branchId` اختیاری | شکایت به tenant می‌رسد و ممکن است به سفارش/شعبه اشاره کند | `backend/prisma/schema.prisma:1248-1270` |
| `Message`/`PushSubscription` | tenant-wide | پیام و اشتراک اعلان در سطح کاربر/دستگاه است | `backend/prisma/schema.prisma:1272-1309` |
| `RetentionPolicy` | tenant-wide | چرخهٔ عمر داده در سطح tenant است | `backend/prisma/schema.prisma:787-802` |
| `Rating` | مشتق | tenant و شعبه از آیتم می‌آید | `backend/prisma/schema.prisma:1311-1328` |

**اصل طراحی:** `branchId` هرگز جای `userId`/`ownerId` را نمی‌گیرد. یک ردیف می‌تواند هر دو را داشته باشد؛ فیلتر امن همیشه یا `ownerId` را مستقیم دارد یا از طریق رابطه به `Branch.ownerId` می‌رسد.

---

## ۵. اسکیمای پیشنهادی

### ۵.۱ مدل `Branch`

```prisma
model Branch {
  id String @id @default(uuid()) @db.Uuid

  ownerId String @db.Uuid
  owner   User   @relation(fields: [ownerId], references: [id], onDelete: Cascade)

  name      String
  slug      String
  address   String?
  location  Float[] @default([])
  phone     String?
  timezone  String  @default("Asia/Tehran")
  isDefault Boolean @default(false)
  isActive  Boolean @default(true)

  createdAt DateTime @default(now()) @db.Timestamptz(3)
  updatedAt DateTime @updatedAt @db.Timestamptz(3)

  menus           Menu[]
  orders          Order[]
  employees       Employee[]
  cashRegisters   CashRegister[]
  shifts          Shift[]
  inventoryItems  InventoryItem[]

  // یکتایی شناسه همراه مالک: پایهٔ FK مرکب برای جلوگیری از نشت بین‌tenant.
  @@unique([id, ownerId])
  // slug فقط داخل یک کسب‌وکار یکتاست، نه سراسری.
  @@unique([ownerId, slug])
  @@index([ownerId, isActive])
  @@map("branches")
}
```

`User` هم `branches Branch[]` می‌گیرد.

### ۵.۲ افزودن `branchId` به مدل‌های شعبه‌محور

```prisma
model Order {
  // ... فیلدهای فعلی ...
  userId   String @db.Uuid
  branchId String @db.Uuid

  branch Branch @relation(fields: [branchId, userId], references: [id, ownerId])

  @@index([branchId, status, createdAt(sort: Desc)])
  @@index([branchId, createdAt(sort: Desc)])
}
```

- **FK مرکب** `(branchId, userId) → Branch(id, ownerId)` در سطح دیتابیس تضمین می‌کند `branchId` همیشه به شعبهٔ همان tenant اشاره کند. این قوی‌ترین محافظ در برابر نشت است.
- این الگو نیاز دارد `userId` روی ردیف بماند؛ دقیقاً همان چیزی که §۴ خواست.
- **نیازمند spike:** آیا Prisma 7 اجازه می‌دهد یک ستون (`userId`) هم‌زمان در دو رابطه (`User` و `Branch`) استفاده شود؟ این بررسی نشده است. اگر نه، invariant در سرویس + تست ایزولاسیون می‌ماند و FK مرکب حذف می‌شود.
- `onDelete` برای تاریخچه/مالی `Restrict` و برای کاتالوگ قابل آرشیو `Cascade` پیشنهاد می‌شود؛ حذف شعبه نباید سفارش یا دفتر انبار را بی‌صدا پاک کند. آرشیو با `isActive=false` مسیر اصلی است.

### ۵.۳ پرکردن tenantهای موجود (شعبهٔ ضمنی)

**اصل: یک شعبه به ازای هر tenant، با شناسهٔ قطعی و قابل تکرار.**

گزینهٔ پیشنهادی: `Branch.id = User.id`. چون `User.id` از قبل UUID یکتاست:

```sql
INSERT INTO "branches" ("id", "ownerId", "name", "slug", "isDefault", "isActive", "createdAt", "updatedAt")
SELECT u.id,
       u.id,
       COALESCE(u."businessName", 'شعبه اصلی'),
       'main-' || substr(u.id::text, 1, 8),
       true,
       true,
       now(),
       now()
FROM "users" u
WHERE u."role" = 'user'
  AND NOT EXISTS (SELECT 1 FROM "branches" b WHERE b."ownerId" = u.id);
```

- **مزیت:** بدون افزونهٔ PostgreSQL (بدون `pgcrypto`/`uuid-ossp`)، idempotent، و backfill فرزندان یک `UPDATE ... FROM` ساده است.
- **هزینه:** یک UUID در دو جدول معنا پیدا می‌کند؛ در لاگ و join ممکن است گمراه‌کننده باشد.
- **شرط نقش:** کوئری بالا فقط `role = 'user'` را می‌گیرد. اگر ادمینی هم دادهٔ عملیاتی داشته باشد، شرط باید بر `EXISTS` روی جدول‌های فرزند تکیه کند، نه نقش؛ این هنوز تصمیم‌گیری نشده است.
- **جایگزین:** `UUIDv5(namespace ثابت, userId)`. قطعی و مستقل از محیط است، اما یا به افزونه/تابع SQL نیاز دارد یا تولید در کد برنامه. اگر تیم این را ترجیح دهد، namespace باید به‌صورت ثابت در سند و migration ثبت شود.

**backfill ستون‌ها (مرحله‌ای):**

```sql
-- ۱) ستون nullable
ALTER TABLE "orders" ADD COLUMN "branchId" UUID;

-- ۲) پرکردن از روی owner؛ در این لحظه هر tenant دقیقاً یک شعبه دارد
UPDATE "orders" o
SET "branchId" = b.id
FROM "branches" b
WHERE b."ownerId" = o."userId"
  AND o."branchId" IS NULL;

-- ۳) تضمین کامل بودن پیش از NOT NULL
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_branchId_not_null" CHECK ("branchId" IS NOT NULL) NOT VALID;
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_branchId_not_null";
ALTER TABLE "orders" ALTER COLUMN "branchId" SET NOT NULL;
```

الگوی «CHECK NOT VALID → VALIDATE → SET NOT NULL» قفل طولانی `ACCESS EXCLUSIVE` را به دو گام کوتاه می‌شکند. `SET NOT NULL` پس از validate از CHECK استفاده می‌کند و اسکن کامل دوباره لازم نیست (PostgreSQL 12+).

**کوئری‌های بازرسی پس از backfill:**

```sql
-- هیچ ردیفی بی‌شعبه نماند
SELECT count(*) FROM "orders" WHERE "branchId" IS NULL;

-- هیچ شعبه‌ای به tenant دیگر اشاره نکند
SELECT count(*) FROM "orders" o
JOIN "branches" b ON b.id = o."branchId"
WHERE b."ownerId" <> o."userId";

-- هر tenant دقیقاً یک شعبهٔ پیش‌فرض داشته باشد
SELECT "ownerId", count(*) FROM "branches"
WHERE "isDefault" GROUP BY "ownerId" HAVING count(*) <> 1;
```

هر سه باید صفر برگردند (سومی هیچ ردیفی).

### ۵.۴ بازتنظیم یکتایی‌ها

| محدودیت فعلی | شاهد | اثر شعبه |
| --- | --- | --- |
| `orders @@unique([userId, orderNumber])` | `backend/prisma/schema.prisma:624` | اگر شماره‌گذاری per شعبه شود، باید `[branchId, orderNumber]` شود؛ وگرنه tenant-wide می‌ماند و فقط شماره‌ها بین شعبه‌ها فاصله می‌گیرند |
| `order_counters.userId @unique` | `:735` | با شماره‌گذاری per شعبه، کلید به `branchId` تبدیل می‌شود |
| `menus.slug @unique` | `:318` | هر شعبه slug خودش را دارد؛ slug فعلی روی شعبهٔ پیش‌فرض می‌ماند |
| `employees.username @unique` | `:504` | سراسری است و با شعبه عوض نمی‌شود |
| `customers @@unique([userId, phone])` | `:776` | tenant-wide می‌ماند |
| ایندکس جزئی «یک شیفت باز» روی `ownerId` | `backend/prisma/migrations/20261205000000_shift_open_unique/migration.sql:37-39` | باید به `branchId` منتقل شود تا هر شعبه یک شیفت باز داشته باشد |
| `shift` قفل `users` | `backend/src/employee/services/shift.service.ts:121-123` | قفل tenant-wide بیش از حد سریال‌سازی می‌کند؛ قفل باید روی ردیف شعبه باشد |

---

## ۶. تأثیر کوئری، محدودیت پلن و ایندکس

### ۶.۱ الگوی کوئری

امروز (نمونه):

```ts
where: { userId: uid }
```

پس از شعبه:

```ts
// یا هر دو ستون روی ردیف (ترجیحی برای ایندکس)
where: { userId: uid, branchId }

// یا از طریق رابطه
where: { branchId, branch: { ownerId: uid } }
```

**قاعده:** `branchId` هرگز تنها فیلتر نیست. یا `userId`/`ownerId` همراهش است یا FK مرکب §۵.۲ تضمینش می‌کند. انتخاب شعبه همیشه سمت سرور اعتبارسنجی می‌شود:

```ts
const branch = await prisma.branch.findFirst({ where: { id: branchId, ownerId } });
if (!branch) throw new NotFoundException('branch.not_found');
```

### ۶.۲ چه چیزی می‌شکند

1. **شمارندهٔ سفارش:** `OrderCounter.userId` یکتاست (`backend/prisma/schema.prisma:735`) و `nextOrderNumber` روی آن upsert می‌کند (`backend/src/order/services/order.repository.ts:232-236`). با شماره‌گذاری per شعبه، upsert باید per branch شود و `[userId, orderNumber]` دیگر معنا ندارد.
2. **شیفت باز:** ایندکس‌های جزئی روی `ownerId` (`backend/prisma/migrations/20261205000000_shift_open_unique/migration.sql:37-39`) و قفل `users` (`backend/src/employee/services/shift.service.ts:121-123`). با شعبه، «یک شیفت باز به ازای هر شعبه» قاعدهٔ درست است.
3. **محدودیت پلن:** `usageFor` منو/دسته/آیتم/کارمند/صندوق/رسانه را با `userId` می‌شمارد (`backend/src/subscription/services/plan-limits.service.ts:371-399`). اگر `userId` بماند، این شمارش درست می‌ماند. اگر سقف‌ها per شعبه شوند، همهٔ اعداد و قیمت‌گذاری عوض می‌شوند.
4. **slug منو:** `menus.slug` سراسری یکتاست (`backend/prisma/schema.prisma:318`) و منوی عمومی با slug پیدا می‌شود (`backend/src/menu/controller/menu.controller.ts:42-61`). هر شعبه باید slug یکتا بگیرد؛ منوی فعلی روی شعبهٔ پیش‌فرض می‌ماند.
5. **سفارش عمومی:** `createPublicOrder` tenant را از slug منو می‌گیرد (`backend/src/order/services/order.service.ts:563-567`). شعبه باید از منو استنتاج شود، نه از بدنهٔ درخواست.
6. **گزارش‌ها:** همهٔ خواندن‌ها با `userId` فیلتر می‌شوند (`backend/src/reports/reports.repository.ts:49-150`). فیلتر اختیاری شعبه باید به DTO اضافه شود و پیش‌فرض «همهٔ شعبه‌ها» بماند تا رفتار فعلی نشکند.
7. **context دستیار:** کلید کش `assistant:ctx:{userId}` است (`backend/src/assistant/services/assistant-context.service.ts:13-14`). اگر assistant باید شعبه بداند، کلید یا محتوا باید شعبه را شامل شود و بقیهٔ کش‌ها هم باطل شوند.
8. **سهمیهٔ رسانه:** per owner است (`backend/src/subscription/services/plan-limits.service.ts:283-286`) و نباید per branch شود.
9. **ممیزی:** فیلتر `ownerId` (`backend/src/audit/services/audit.repository.ts:104`) باید `branchId` اختیاری بگیرد، بدون این‌که مسیر tenant-wide حذف شود.
10. **تعلیق tenant:** کلید `bl_owner:{ownerId}` (`backend/src/auth/services/token.service.ts:69`) درست است و باید tenant-wide بماند؛ تعلیق یک شعبه وجود ندارد.
11. **کارمند:** scope صندوق‌ها `listForEmployee` (`backend/src/employee/services/cash-register.service.ts:63-67`) و `employeeRegisterIds` (`backend/src/order/services/order.service.ts:468`) با شعبه باید ترکیب شوند؛ کارمند باید فقط صندوق‌های شعبهٔ خودش را ببیند.
12. **حذف/نگهداری داده:** export و erase در `backend/src/customer/services/customer-data.repository.ts:110-339` tenant-wide است؛ اگر شعبه حذف/آرشیو شود، داده‌های آن باید در export و retention دیده شوند.

### ۶.۳ ایندکس‌ها

| ایندکس پیشنهادی | دلیل |
| --- | --- |
| `branches (ownerId, isActive)` و `@@unique([ownerId, slug])` | لیست شعبه و یکتایی slug داخل tenant |
| `branches @@unique([id, ownerId])` | پایهٔ FK مرکب |
| `orders (branchId, status, createdAt desc)` | فید و خلاصهٔ شعبه |
| `orders (branchId, createdAt desc)` | گزارش بازه‌ای |
| `cash_registers (branchId, createdAt desc)` | لیست صندوق شعبه |
| `shifts (branchId, status)` | شیفت باز شعبه |
| `inventory_transactions (branchId, itemId, createdAt desc)` | دفتر انبار شعبه |
| `inventory_items (branchId, isDeleted)` | موجودی شعبه |
| `audit_logs (branchId, createdAt desc)` (nullable) | ممیزی شعبه، بدون جایگزینی `[ownerId, createdAt]` |

**هشدار:** هر ایندکس جدید هزینهٔ نوشتن دارد. ایندکس‌های فعلی `(userId, ...)` تا زمانی که کوئری‌ها واقعاً شعبه‌محور شوند باید بمانند؛ حذفشان فقط پس از بررسی `EXPLAIN` در فاز بعد.

---

## ۷. تأثیر UI (سطح بالا)

### ۷.۱ فرانت‌اند مالک

- **۳۳ صفحهٔ داشبورد** وجود دارد: `frontend/src/app/dashboard/**/page.tsx` (فهرست کامل در §۱۳). ناوبری در `frontend/src/app/dashboard/layout.tsx:33-180` تعریف شده و سایدبار آن را با فیلتر پلن نشان می‌دهد (`frontend/src/components/dashboard/Sidebar.tsx:49-55`، `:130-211`).
- **نوار پایین موبایل-وب** پنج ورودی دارد: `frontend/src/components/dashboard/MobileTabBar.tsx:41-44`.
- **۲۰ اسلایس Redux** در `frontend/src/store/` (فهرست در §۱۳). persist فقط `ui`, `auth`, `menu`, `push` را نگه می‌دارد (`frontend/src/store/index.ts:51-64`)؛ انتخاب شعبه به‌طور طبیعی در `ui` جا می‌گیرد.
- **۵ صفحهٔ عمومی** تحت تأثیر: `frontend/src/app/menu/[slug]/page.tsx`، `.../checkout/page.tsx`، `.../complaint/page.tsx`، `frontend/src/app/orders/page.tsx`، `frontend/src/app/order/track/[id]/page.tsx`.
- **لازم است:** انتخابگر شعبه در هدر، تزریق `branchId` به thunkها، کلید کش per branch، فیلتر شعبه در گزارش‌ها و سفارش‌ها. منوی عمومی از slug می‌آید و نیاز به انتخاب دستی ندارد.
- **ناسازگاری محصولی موجود:** صفحهٔ اصلی ادعا می‌کند «مدیریت شعبه و پرسنل» و «مناسب تک‌شعبه و زنجیره‌ای» است (`frontend/src/app/page.tsx:248-249`، `:375-376`)، اما FAQ قیمت‌گذاری می‌گوید پلن‌های فعلی برای یک کسب‌وکار طراحی شده‌اند (`frontend/src/app/pricing/page.tsx:59-60`). این تصمیم محصولی است، نه فنی.

### ۷.۲ پنل ادمین

- ۹ فایل صفحه در `admin/src/pages/` و مسیرهای آن‌ها در `admin/src/App.tsx:27-75`؛ ناوبری در `admin/src/libs/admin-nav.ts:26-90`.
- ادمین انتخابگر شعبه ندارد؛ نیازش **ستون و فیلتر شعبه** در کاربران، تحلیل‌ها و ممیزی است. ممیزی ادمین از قبل فیلتر `ownerId` بین‌tenantی دارد (`backend/src/audit/dto/list-audit-logs.dto.ts:90-105`).

### ۷.۳ موبایل

- فقط دو شاخهٔ ناوبری دارد: سفارش‌ها و دستیار (`mobile/lib/app/router.dart:60-89`؛ مسیرها در `mobile/lib/app/navigation.dart:9-26`).
- نشست از کوکی می‌آید و `ownerId` در توکن است (`backend/src/auth/interfaces/jwt-payload.interface.ts:1-7`). انتخاب شعبه در موبایل یا باید در هدر درخواست‌ها بیاید یا در نشست ذخیره شود؛ طبق `mobile/AGENTS.md` هیچ state سروری روی دیسک نمی‌ماند، پس انتخاب شعبه هم باید ترجیح کاربر باشد نه واقعیت سرور.

---

## ۸. استراتژی تست و برش اول

### ۸.۱ ماتریس تست

| لایه | تست | الگوی موجود |
| --- | --- | --- |
| مهاجرت/backfill | هر user یک شعبهٔ پیش‌فرض؛ هیچ `branchId` NULL؛ `branch.ownerId = row.userId` | بازرسی SQL در §۵.۳ |
| repository | `branchId` شعبهٔ دیگر باید خالی/404 برگرداند | `backend/src/customer/services/customer.repository.spec.ts:117`، `:241`؛ `backend/src/employee/services/cash-register.service.spec.ts:304-326` |
| سرویس | `branchId` فقط سمت سرور resolve شود؛ DTO آن را نپذیرد | الگوی `whitelist + forbidNonWhitelisted` در `AGENTS.md` |
| پلن | شمارش tenant-wide بدون تغییر؛ اگر per branch شد، سقف‌ها | `backend/src/subscription/services/plan-limits.service.ts:371-399` |
| دستیار | آرگومان‌های ابزار نتوانند شعبهٔ دیگر را انتخاب کنند؛ context key | `backend/src/assistant/services/assistant-tools.ts:660-727`؛ `backend/src/assistant/services/assistant-context.service.ts:13-14` |
| فرانت/ادمین/موبایل | helperهای خالص: انتخاب شعبه، ساخت query، فیلتر گزارش | سیاست pure-test فعلی (بدون DOM) |

شمارش فعلی: ۱۷۴ اسپک بک‌اند، ۱۰۱ فرانت، ۲۹ ادمین، ۳۲ فایل تست موبایل (§۱۳).

### ۸.۲ برش اول حداقلی: بُعد شعبه فقط برای گزارش‌گیری/انتساب

**هدف:** بدون جابه‌جایی مالکیت، دادهٔ شعبه دیده و فیلتر شود.

1. `Branch` + `Order.branchId` (nullable → backfill → NOT NULL) و `Branch.ownerId` FK.
2. `Order` تمام سفارش‌ها را در یک شعبهٔ پیش‌فرض می‌گذارد؛ `OrderCounter` دست نمی‌خورد.
3. `GET /reports/overview` و `GET /orders` یک فیلتر اختیاری `branchId` می‌گیرند (default: همه).
4. یک انتخابگر شعبهٔ فقط‌خواندنی در گزارش‌ها/سفارش‌ها.
5. تست‌های ایزولاسیون و backfill.

**چرا این برش:** سفارش‌ها از قبل به صندوق/شیفت/منو وصل‌اند (`backend/prisma/schema.prisma:575-582`) و بیشترین ارزش تحلیلی را دارند؛ هیچ unique constraint جابه‌جا نمی‌شود و هیچ روت عمومی تغییر نمی‌کند.

**برآورد:** ۱ مهاجرت، حدود ۶ فایل بک‌اند، حدود ۴ فایل فرانت، ۱۰ تا ۱۵ تست. این عدد برآورد است، نه اندازه‌گیری.

### ۸.۳ فازهای بعدی

| فاز | محتوا | پیش‌نیاز |
| --- | --- | --- |
| ۱ | انتساب گزارش‌گیری (بالا) | تصمیم دربارهٔ نمایش «همهٔ شعبه‌ها» |
| ۲ | مالکیت عملیاتی: `CashRegister`/`Shift`/`Employee` | تصمیم کارمند چندشعبه‌ای و شماره‌گذاری |
| ۳ | کاتالوگ و انبار per branch | تصمیم اشتراک منو/انبار |
| ۴ | قیمت‌گذاری Enterprise per location | تصمیم محصولی و قرارداد API |

---

## ۹. برآورد اندازهٔ مهاجرت

### ۹.۱ شمارش پایه (اندازه‌گیری‌شده)

| محور | عدد | روش/شاهد |
| --- | --- | --- |
| مدل‌های اسکیما | ۴۳ | `backend/prisma/schema.prisma` |
| مدل با کلید tenant مستقیم | ۲۳ | §۳.۲ |
| فایل غیر‌اسپک بک‌اند با `userId`/`ownerId` | ۷۵ | `rg` §۱۳ |
| خط ارجاع در همان فایل‌ها | حدود ۱۵۴۵ | `rg` §۱۳ |
| ماژول درگیر | ۱۷ از ۲۰ | §۱۳ |
| کنترلر / روت | ۲۷ / ۱۵۴ | شمارش دکوراتورها |
| اسپک بک‌اند | ۱۷۴ | `find backend/src -name '*.spec.ts'` |
| صفحهٔ داشبورد فرانت | ۳۳ | `find frontend/src/app/dashboard -name page.tsx` |
| اسلایس Redux | ۲۰ | `find frontend/src/store -mindepth 1 -maxdepth 1 -type d` |
| اسپک فرانت | ۱۰۱ | `find frontend/src -name '*.spec.ts'` |
| صفحهٔ ادمین | ۹ | `admin/src/pages/`؛ مسیرها در `admin/src/App.tsx:27-75` |
| اسپک ادمین | ۲۹ | `find admin/src -name '*.spec.ts'` |
| فایل تست موبایل | ۳۲ | `find mobile/test -name '*_test.dart'` |
| مهاجرت‌های موجود | ۲۲ | `find backend/prisma/migrations -mindepth 1 -maxdepth 1 -type d` |

### ۹.۲ برآورد کار (تقریبی)

| بخش | برش اول | مهاجرت کامل |
| --- | --- | --- |
| اسکیما + مهاجرت | ۱ فایل SQL | ۲ تا ۳ فایل SQL + backfill و بازرسی |
| بک‌اند | ۵ تا ۸ فایل | ۴۰ تا ۶۰ فایل از ۷۵ فایل متأثر |
| فرانت | ۳ تا ۵ فایل | ۱۵ تا ۲۵ فایل (شامل هدر و thunkها) |
| ادمین | ۰ تا ۱ فایل | ۳ تا ۵ فایل |
| موبایل | ۰ | ۲ تا ۴ فایل |
| تست | ۱۰ تا ۱۵ | ۶۰ تا ۱۰۰ |
| تخمین زمان | ۱ تا ۲ هفته | ۸ تا ۱۶ نفر-هفته |

این زمان‌ها **برآورد** بر پایهٔ شمارش فایل‌ها و الگوی مهاجرت‌های موجود (مثلاً `backend/prisma/migrations/20261213000001_audit_tenant/migration.sql` با ۱۸ خط) است، نه اندازه‌گیری. زمان واقعی مهاجرت دیتابیس به حجم داده بستگی دارد و قابل تعیین نبود (§۱۲).

---

## ۱۰. ریسک‌نامه

| # | ریسک | اثر | احتمال | شاهد | کاهش | آشکارسازی |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | backfill ناقص یا اشتباه (ردیف بی‌شعبه یا شعبهٔ tenant دیگر) | دادهٔ ناسازگار، خطای ۵۰۰ | متوسط | `backend/prisma/schema.prisma:569-632` | مراحل nullable → backfill → CHECK → NOT NULL؛ بازرسی §۵.۳ | سه کوئری بازرسی + تست مهاجرت |
| R2 | نشت بین tenantها چون `branchId` تنها فیلتر است | لو رفتن داده | بالا اگر قاعده نباشد | الگوی فعلی `where: { userId }` در `backend/src/reports/reports.repository.ts:49-55` | قاعدهٔ «همیشه owner + branch»؛ FK مرکب §۵.۲ | تست ایزولاسیون per repository |
| R3 | `branchId` جعلی از کلاینت | دسترسی به شعبهٔ دیگر | متوسط | DTOهای سخت‌گیر (`AGENTS.md` §۳) | `branchId` فقط از مسیر/هدر معتبر و اعتبارسنجی `Branch.ownerId` | تست DTO + تست سرویس |
| R4 | قفل/زمان migration روی جدول‌های بزرگ | قطعی سرویس | متوسط | `backend/Dockerfile:63` (اجرای `prisma migrate deploy` در CMD) | الگوی CHECK NOT VALID؛ بک‌فیل دسته‌ای؛ پنجرهٔ نگهداری | اجرای dry-run روی کپی production |
| R5 | شکستن یکتایی‌ها (شمارندهٔ سفارش، شیفت باز، slug منو) | خطای ۴۰۰/۵۰۰ یا شمارهٔ تکراری | بالا اگر تغییر کند | `backend/prisma/schema.prisma:624`، `:735`، `:318`؛ `backend/prisma/migrations/20261205000000_shift_open_unique/migration.sql:37-39` | تصمیم صریح شماره‌گذاری؛ بازتنظیم هم‌زمان ایندکس‌ها | تست یکتایی + دادهٔ تکراری در staging |
| R6 | محدودیت پلن و صورتحساب | مشتری بیشتر/کمتر از پلن استفاده کند | متوسط | `backend/src/subscription/services/plan-limits.service.ts:371-399` | سقف‌ها در برش اول tenant-wide بمانند | تست شمارش |
| R7 | دامنهٔ ابزار دستیار | ابزار روی شعبهٔ دیگر بنویسد | متوسط | `backend/src/assistant/services/assistant.service.ts:825-847`؛ `assistant-tools.ts:660-727` | شعبه فقط سمت سرور به context تزریق شود؛ آرگومان مدل هرگز شعبه نگیرد | تست context و ابزار |
| R8 | `AuditLog` و کلید tenant | از دست رفتن انتساب تاریخ | متوسط | `backend/prisma/schema.prisma:1218-1222` | `ownerId` حفظ شود؛ `branchId` اختیاری و بدون FK مخرب؛ هرگز حذف تاریخ با شعبه | تست audit + بازرسی |
| R9 | چرخهٔ عمر داده (retention/export/erase) | دادهٔ شعبهٔ حذف‌شده در export نیاید یا پاک نشود | متوسط | `backend/src/customer/services/customer-data.repository.ts:110-339` | شعبه در export و purge لحاظ شود | تست retention |
| R10 | شیفت/صندوق کارمند | کارمند صندوق شعبهٔ دیگر را ببیند | متوسط | `backend/src/employee/services/cash-register.service.ts:63-67`؛ `backend/src/order/services/order.service.ts:468` | ترکیب `branchId` با assignment؛ invariant «کارمند/صندوق یک شعبه» | تست scope کارمند |
| R11 | گزارش‌ها و ناسازگاری اعداد | تصمیم با عدد غلط | متوسط | `backend/src/reports/reports.repository.ts:49-150` | default «همهٔ شعبه‌ها»؛ تست جمع بُعدها = کل | تست گزارش |
| R12 | UI: گم‌شدن انتخاب شعبه یا cache اشتباه | کاربر دادهٔ شعبهٔ دیگر ببیند | متوسط | `frontend/src/store/index.ts:51-64`؛ `frontend/src/components/dashboard/Sidebar.tsx:49-55` | انتخاب شعبه در `ui` slice؛ کلید cache شامل شعبه؛ پاک‌سازی هنگام تغییر | تست helperهای خالص |
| R13 | rollback | بازگشت سخت | بالا | `backend/prisma/migrations/20261213000001_audit_tenant/migration.sql` (فقط restore dump) | پشتیبان قبل از deploy؛ مهاجرت forward-only؛ دستور rollback مشخص | تمرین restore |
| R14 | قرارداد API انتخاب شعبه | تغییر ناسازگار کلاینت‌ها | بالا | `backend/src/auth/interfaces/jwt-payload.interface.ts:1-7` | تصمیم contract پیش از پیاده‌سازی؛ default شعبهٔ پیش‌فرض | تست قرارداد + مستندات |

---

## ۱۱. توصیه: GO / NO-GO

### تصمیم

- **NO-GO** برای مهاجرت کامل چندشعبه‌ای (انتقال مالکیت `Menu`/`Inventory`/`Employee`/`Order` به `Branch`) در این چرخه.
- **GO مشروط** برای برش اول «بُعد شعبه در گزارش‌گیری/انتساب» (§۸.۲) پس از تحقق پیش‌نیازهای زیر.

### چرا

- کلید tenant در ۷۵ فایل و ۲۳ مدل نفوذ کرده است؛ یک تغییر کامل مالکیت هم‌زمان با ۱۵۴ روت و ۲۲ مهاجرت موجود ریسک R1-R5 را بالا می‌برد (§۹، §۱۰).
- در مقابل، چون `ownerId` در توکن است و همهٔ کوئری‌ها از آن مشتق می‌شوند (`backend/src/auth/interfaces/jwt-payload.interface.ts:1-7`؛ `backend/src/auth/strategies/jwt.strategy.ts:93`)، افزودن یک `branchId` **افزایشی** بدون جایگزینی کلید tenant ممکن است. برش اول این را با کمترین سطح تماس اثبات می‌کند.
- هیچ داده یا تصمیم محصولی برای قیمت‌گذاری per location وجود ندارد و FAQ فعلی صریحاً تک‌کسب‌وکار است (`frontend/src/app/pricing/page.tsx:59-60`). مهاجرت کامل پیش از تصمیم قیمت‌گذاری، هزینهٔ فنی بدون مدل درآمدی است.

### پیش‌نیازها

1. **تصمیم قیمت‌گذاری:** پلن per branch یا per tenant؟ (شاهد ناسازگاری: `frontend/src/app/pricing/page.tsx:59-60` در برابر `frontend/src/app/page.tsx:248-249`).
2. **تصمیم اشتراک منابع:** منو، انبار و کارمند بین شعبه‌ها مشترک‌اند یا per branch؟
3. **تصمیم شماره‌گذاری سفارش:** tenant-wide یا per branch (`backend/prisma/schema.prisma:624`، `:735`).
4. **قرارداد انتخاب شعبه:** claim توکن، هدر، یا query؟ (خارج از این تحقیق؛ نیاز به `contract`).
5. **سیاست حذف/آرشیو شعبه:** `Restrict` برای تاریخچه/مالی، آرشیو با `isActive`.
6. **پشتیبان و rollback:** تمرین restore روی staging (R13).
7. **دسترسی کارمند چندشعبه‌ای:** تخصیص کارمند به بیش از یک شعبه یا یکی؟
8. **به‌روزرسانی مستندات و مدل داده:** `docs/03-backend/data-model.md` و این سند پس از هر تصمیم.

### نقاط تصمیم آینده

- پس از برش اول: آیا داده نشان می‌دهد مشتریان واقعاً چند شعبه می‌خواهند؟ اگر نه، همان بُعد گزارش‌گیری کافی است.
- اگر بله: فاز ۲ (صندوق/شیفت/کارمند) با تصمیم شماره‌گذاری و کارمند چندشعبه‌ای.
- فاز ۳ (منو/انبار) فقط پس از تصمیم اشتراک منابع.
- هر فاز باید دروازهٔ کامل `lint → test → build` و تست ایزولاسیون را رد کند.

---

## ۱۲. آنچه قابل تعیین نبود

- **حجم دادهٔ production** و در نتیجه زمان/قفل واقعی مهاجرت (هیچ کوئری دیتابیسی اجرا نشد؛ §۱.۳).
- **تصمیم‌های محصولی:** قیمت‌گذاری per شعبه، اشتراک منو/انبار، شماره‌گذاری سفارش، کارمند چندشعبه‌ای. در کد وجود ندارند.
- **تأیید ادعاهای رقبا** در Issue #211 (صفحه‌های بیرونی بررسی نشدند).
- **طراحی UI** انتخابگر شعبه (هیچ mockup یا تصمیم طراحی وجود ندارد).
- **پذیرش FK مرکب توسط Prisma 7** (`(branchId, userId) → Branch(id, ownerId)`) نیاز به spike دارد.
- **خط دقیق قرارداد API** برای انتخاب شعبه (هدر/query/claim) نیاز به تصمیم `contract` دارد.
- **نیاز واقعی مشتریان** به چندشعبه‌ای؛ این سند فقط هزینه و امکان را می‌سنجد.

---

## ۱۳. پیوست: شمارش شواهد

خروجی خلاصهٔ `rg -c --glob '!*.spec.ts' -e 'userId|ownerId' backend/src/<module>`:

| ماژول | فایل | خط |
| --- | --- | --- |
| auth | 8 | 131 |
| user | 3 | 49 |
| subscription | 4 | 65 |
| admin | 2 | 21 |
| messaging | 3 | 35 |
| menu | 7 | 135 |
| inventory | 5 | 216 |
| order | 6 | 242 |
| media | 3 | 54 |
| assistant | 4 | 192 |
| employee | 7 | 117 |
| push | 3 | 33 |
| audit | 4 | 19 |
| complaint | 3 | 32 |
| customer | 7 | 151 |
| ratings | 3 | 12 |
| reports | 3 | 41 |
| upload / recommendations / common | 0 | 0 |

- جمع: ۷۵ فایل، حدود ۱۵۴۵ خط.
- ۲۰ اسلایس: `rating shift stockProposal reports messaging user subscription menu order auth media assistant complaint ui customerDebt recommendations inventory push cashRegister employee`.
- ۳۳ صفحهٔ داشبورد: `analytics assistant cash-registers cash-registers/[id]/report complaints debts employees inventory inventory/[id] inventory/import media menu/create menus menus/[id] menus/[id]/qr messages more my-shift orders page pos ratings recipes reports settings settings/appearance settings/billing settings/language settings/notifications settings/profile settings/security shifts stock-proposals`.
- ۲۷ کنترلر / ۱۵۴ روت: جمع شمارش دکوراتورهای `@Get/@Post/@Delete` (هیچ روت `@Put/@Patch` وجود ندارد) در فایل‌های `*.controller.ts`.

</div>
