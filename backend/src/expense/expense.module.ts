import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { AuditModule } from '../audit/audit.module';
import { ExpenseController } from './controllers/expense.controller';
import { ExpenseRepository } from './services/expense.repository';
import { ExpenseService } from './services/expense.service';

/**
 * Expense ledger (#271): `/expense` CRUD for the tenant.
 *
 * `PrismaModule` is global, so the repository and the service inject
 * `PrismaService` directly. `CommonModule` supplies `ResponseFactory`, and
 * `AuditModule` exports `AuditService` for the write/audit transaction.
 */
@Module({
  imports: [CommonModule, AuditModule],
  providers: [ExpenseService, ExpenseRepository],
  controllers: [ExpenseController],
  // Exported for the owner assistant's expense tools (سند §۳).
  exports: [ExpenseService],
})
export class ExpenseModule {}
