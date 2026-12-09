import { Module } from '@nestjs/common';
import { OrderModule } from '../order/order.module';
import { InventoryModule } from '../inventory/inventory.module';
import { EmployeeModule } from '../employee/employee.module';
import { menuModule } from '../menu/menu.module';
import { RatingsModule } from '../ratings/ratings.module';
import { SubscriptionModule } from '../subscription/subscription.module';
import { CommonModule } from '../common/Common.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportsRepository } from './reports.repository';

/**
 * Read-only aggregator for the overview report. Owns no table: the
 * consumed-value read aggregates the existing `InventoryTransaction` rows,
 * `ReportsRepository` reads the breakdown window, and every other figure comes
 * from the imported feature services.
 */
@Module({
  imports: [
    OrderModule,
    InventoryModule,
    EmployeeModule,
    menuModule,
    RatingsModule,
    // `PlanLimitsService`: `breakdowns` reads orders directly and must enforce
    // the same feature gate as `sales`.
    SubscriptionModule,
    // `ResponseFactory` for the controller's `{ data, message }` result.
    CommonModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService, ReportsRepository],
  exports: [ReportsService],
})
export class ReportsModule {}
