import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { AuditModule } from '../audit/audit.module';
import { SubscriptionModule } from '../subscription/subscription.module';
import { CustomerController } from './controllers/customer.controller';
import { CustomerDataController } from './controllers/customer-data.controller';
import { CustomerRepository } from './services/customer.repository';
import { CustomerService } from './services/customer.service';
import { CustomerDataRepository } from './services/customer-data.repository';
import { CustomerDataService } from './services/customer-data.service';
import { RetentionPurgeService } from './services/retention-purge.service';
import { PointsRepository } from './services/points.repository';
import { LoyaltyService } from './services/loyalty.service';

@Module({
  // `PrismaModule` is global, so the repositories inject `PrismaService`
  // directly. `CommonModule` supplies the `ResponseFactory`; `AuditModule`
  // exports `AuditService` for the erasure/retention/purge and loyalty audit
  // rows; `SubscriptionModule` supplies `PlanLimitsService` for the loyalty
  // plan gate (it does not import this module, so there is no cycle).
  imports: [CommonModule, AuditModule, SubscriptionModule],
  providers: [
    CustomerService,
    CustomerRepository,
    CustomerDataService,
    CustomerDataRepository,
    RetentionPurgeService,
    PointsRepository,
    LoyaltyService,
  ],
  controllers: [CustomerController, CustomerDataController],
  // The order flow resolves a phone to a customer inside its own
  // transaction, so the service (not just the repository) is shared. Loyalty
  // is exported too: the three completion paths in OrderService credit points
  // inside their own transaction.
  exports: [CustomerService, LoyaltyService],
})
export class CustomerModule {}
