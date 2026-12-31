import { Module } from '@nestjs/common';
import { AuditModule } from 'src/audit/audit.module';
import { CommonModule } from 'src/common/Common.module';
import { ComplaintModule } from 'src/complaint/complaint.module';
import { EmployeeModule } from 'src/employee/employee.module';
import { ExpenseModule } from 'src/expense/expense.module';
import { InventoryModule } from 'src/inventory/inventory.module';
import { KnowledgeModule } from 'src/knowledge/knowledge.module';
import { menuModule } from 'src/menu/menu.module';
import { OrderModule } from 'src/order/order.module';
import { RatingsModule } from 'src/ratings/ratings.module';
import { ReportsModule } from 'src/reports/reports.module';
import { SubscriptionModule } from 'src/subscription/subscription.module';
import { TableModule } from 'src/table/table.module';
import { AssistantController } from './controllers/assistant.controller';
import { AssistantConversationService } from './services/assistant-conversation.service';
import { AssistantContextService } from './services/assistant-context.service';
import { AssistantService } from './services/assistant.service';

/**
 * The assistant.
 *
 * It owns exactly one table — the stored conversation thread — and borrows
 * everything else: every row it reports on and every row it changes belongs to
 * a module that already owns it, and this one only calls their public API. The
 * domain imports are exactly the six it reads through —
 *
 * - `OrderModule` → `OrderService`, for the context snapshot's order reads;
 * - `ReportsModule` → `ReportsService`, for the three analytics cards — the
 *   assistant's numbers are the dashboard's numbers, never a second walk;
 * - `InventoryModule` → `InventoryService` / `RecipeService`, for the pantry,
 *   the stock writes and the recipe;
 * - `menuModule` → `MenuService` for the menu/category/theme writes, and
 *   `ItemRepository` / `MenuRepository` for reading a stored price before a
 *   reprice and for proving a `categoryId` is the owner's;
 * - `SubscriptionModule` → `PlanLimitsService` meters every AI request against
 *   the owner's monthly quota;
 * - `AuditModule` → `AuditService` appends one trace row per confirmed write.
 *
 * `PrismaModule` is global, so the conversation service injects `PrismaService`
 * directly; `ConfigService` and `I18nService` need no import either, because
 * `ConfigModule` and `I18nModule` are both registered globally in
 * `app.module.ts`.
 */
@Module({
  imports: [
    CommonModule,
    menuModule,
    InventoryModule,
    OrderModule,
    // W0-05: the analytics cards read through the reports module's own
    // aggregates. ReportsModule imports no assistant module, so no cycle.
    ReportsModule,
    SubscriptionModule,
    // W0-04: confirmed writes append their own audit rows. AuditModule only
    // imports CommonModule, so this adds no cycle back into the assistant.
    AuditModule,
    // سند §۳ expansion domains. None of these import AssistantModule, so no
    // cycle: table/reservation, employee+register+shift, expense ledger,
    // complaint, ratings, and the product knowledge base (سند §۲).
    TableModule,
    EmployeeModule,
    ExpenseModule,
    ComplaintModule,
    RatingsModule,
    KnowledgeModule,
  ],
  controllers: [AssistantController],
  providers: [
    AssistantService,
    AssistantConversationService,
    // Read-through context snapshot (#178): warmed on every question, so the
    // read tools can serve it without refetching menu/order rows (#180).
    AssistantContextService,
  ],
  exports: [AssistantService, AssistantConversationService],
})
export class AssistantModule {}
