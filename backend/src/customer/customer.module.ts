import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { AuditModule } from '../audit/audit.module';
import { CustomerController } from './controllers/customer.controller';
import { CustomerDataController } from './controllers/customer-data.controller';
import { CustomerRepository } from './services/customer.repository';
import { CustomerService } from './services/customer.service';
import { CustomerDataRepository } from './services/customer-data.repository';
import { CustomerDataService } from './services/customer-data.service';
import { RetentionPurgeService } from './services/retention-purge.service';

@Module({
  // `PrismaModule` is global, so the repositories inject `PrismaService`
  // directly. `CommonModule` supplies the `ResponseFactory`; `AuditModule`
  // exports `AuditService` for the erasure/retention/purge audit rows.
  imports: [CommonModule, AuditModule],
  providers: [
    CustomerService,
    CustomerRepository,
    CustomerDataService,
    CustomerDataRepository,
    RetentionPurgeService,
  ],
  controllers: [CustomerController, CustomerDataController],
  // The order flow resolves a phone to a customer inside its own
  // transaction, so the service (not just the repository) is shared.
  exports: [CustomerService],
})
export class CustomerModule {}
