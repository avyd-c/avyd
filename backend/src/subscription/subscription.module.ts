import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { CommonModule } from 'src/common/Common.module';
import { AuditModule } from 'src/audit/audit.module';
import { SubscriptionController } from './subscription.controller';
import { SubscriptionService } from './services/subscription.service';
import { PlanLimitsService } from './services/plan-limits.service';
import { PlanSeederService } from './services/plan-seeder.service';
import { SubscriptionReminderService } from './services/subscription-reminder.service';
import { ZarinpalService } from './services/zarinpal.service';

/**
 * Prisma is global (`PrismaModule`), so this module registers no model: it only
 * wires its providers. The plan-limit gates count the menu/employee tables
 * directly through `PrismaService`, which is why no feature module is imported
 * just to run a `count`.
 */
@Module({
  imports: [
    CommonModule,
    forwardRef(() => AuthModule),
    // #206: activation appends its audit row in the same transaction.
    AuditModule,
  ],
  providers: [
    SubscriptionService,
    PlanLimitsService,
    PlanSeederService,
    SubscriptionReminderService,
    ZarinpalService,
  ],
  controllers: [SubscriptionController],
  // #311: the order payment flow reuses the one Zarinpal client instead of
  // registering a second provider.
  exports: [PlanLimitsService, SubscriptionService, ZarinpalService],
})
export class SubscriptionModule {}
