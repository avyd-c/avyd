import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { CustomerController } from './controllers/customer.controller';
import { CustomerRepository } from './services/customer.repository';
import { CustomerService } from './services/customer.service';

@Module({
  // `PrismaModule` is global, so the repository injects `PrismaService`
  // directly. `CommonModule` supplies the `ResponseFactory`.
  imports: [CommonModule],
  providers: [CustomerService, CustomerRepository],
  controllers: [CustomerController],
  // The order flow resolves a phone to a customer inside its own
  // transaction, so the service (not just the repository) is shared.
  exports: [CustomerService],
})
export class CustomerModule {}
