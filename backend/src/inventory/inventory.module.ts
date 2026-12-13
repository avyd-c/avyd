import { forwardRef, Module } from '@nestjs/common';
import { menuModule } from '../menu/menu.module';
import { InventoryService } from './services/inventory.service';
import { RecipeService } from './services/recipe.service';
import { FifoService } from './services/fifo.service';
import { UnitConversionService } from './services/unit-conversion.service';
import { InventoryController } from './controller/inventory.controller';
import { RecipeController } from './controller/recipe.controller';
import { CommonModule } from '../common/Common.module';
import { SubscriptionModule } from '../subscription/subscription.module';
import { AuditModule } from '../audit/audit.module';
import { PushModule } from '../push/push.module';
import { ExpiryAlertService } from './services/expiry-alert.service';

@Module({
  imports: [
    // Forwarded because MenuModule imports this module back for the inline
    // recipe on item create/update.
    forwardRef(() => menuModule),
    CommonModule,
    // `PlanLimitsService`, so a free-plan tenant cannot reach the warehouse or
    // post a goods-receiving receipt.
    SubscriptionModule,
    // #206: stock adjustments append an audit row in the same transaction.
    AuditModule,
    // #223: the expiring-batch sweep and the low-stock crossing push.
    PushModule,
  ],
  providers: [
    InventoryService,
    RecipeService,
    FifoService,
    UnitConversionService,
    ExpiryAlertService,
  ],
  controllers: [InventoryController, RecipeController],
  exports: [InventoryService, RecipeService],
})
export class InventoryModule {}
