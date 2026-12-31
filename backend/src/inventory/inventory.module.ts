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
import { SupplierRepository } from './services/supplier.repository';
import { SupplierService } from './services/supplier.service';
import { PurchaseOrderRepository } from './services/purchase-order.repository';
import { PurchaseOrderService } from './services/purchase-order.service';
import { SupplierController } from './controller/supplier.controller';
import { PurchaseOrderController } from './controller/purchase-order.controller';
import { InventoryCountRepository } from './services/inventory-count.repository';
import { InventoryCountService } from './services/inventory-count.service';
import { InventoryCountController } from './controller/inventory-count.controller';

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
    // #204: supplier directory and purchasing.
    SupplierRepository,
    SupplierService,
    PurchaseOrderRepository,
    PurchaseOrderService,
    // #204: physical stock counts and their approval.
    InventoryCountRepository,
    InventoryCountService,
  ],
  controllers: [
    InventoryController,
    RecipeController,
    SupplierController,
    PurchaseOrderController,
    InventoryCountController,
  ],
  // PurchaseOrderService/SupplierService exported for the owner assistant.
  exports: [
    InventoryService,
    RecipeService,
    PurchaseOrderService,
    SupplierService,
  ],
})
export class InventoryModule {}
