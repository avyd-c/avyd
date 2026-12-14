import { Module } from '@nestjs/common';
import { menuModule } from '../menu/menu.module';
import { InventoryModule } from '../inventory/inventory.module';
import { CommonModule } from '../common/Common.module';
import { UserModule } from '../user/user.module';
import { PushModule } from '../push/push.module';
import { SubscriptionModule } from '../subscription/subscription.module';
import { EmployeeModule } from '../employee/employee.module';
import { OrderService } from './services/order.service';
import { OrderRepository } from './services/order.repository';
import { PendingOrderExpiryService } from './services/pending-order-expiry.service';
import { OrderController } from './controllers/order.controller';
import { OrdersController } from './controllers/orders.controller';
import { CustomerModule } from '../customer/customer.module';
import { AuditModule } from '../audit/audit.module';
// #277: validates a submitted table against the tenant's dining-room map.
import { TableModule } from '../table/table.module';

@Module({
  // `PrismaModule` is global, so `OrderRepository` injects `PrismaService`
  // directly; there is no model-registration block in this module.
  imports: [
    menuModule,
    InventoryModule,
    CommonModule,
    // Owner phone lookup for the order-created SMS, and the sender itself.
    UserModule,
    PushModule,
    // `PlanLimitsService`, so a free-plan tenant can define a menu but cannot
    // take an order.
    SubscriptionModule,
    EmployeeModule,
    // #194: supplies the exported `CustomerService` the order transaction
    // resolves/creates a customer through.
    CustomerModule,
    // #201: supplies `AuditService` for the settlement audit trail.
    AuditModule,
    // #277: supplies `TableService` so a dine-in table can be validated
    // against the tenant's active tables.
    TableModule,
  ],
  providers: [OrderService, OrderRepository, PendingOrderExpiryService],
  controllers: [OrderController, OrdersController],
  exports: [OrderService],
})
export class OrderModule {}
