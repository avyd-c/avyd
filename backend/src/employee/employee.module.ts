import { Module, forwardRef } from '@nestjs/common';
import { CommonModule } from 'src/common/Common.module';
import { SubscriptionModule } from 'src/subscription/subscription.module';
import { AuthModule } from 'src/auth/auth.module';
import { AuditModule } from 'src/audit/audit.module';
import { EmployeeService } from './services/employee.service';
import { CashRegisterService } from './services/cash-register.service';
import { ShiftService } from './services/shift.service';
import { EmployeeController } from './employee.controller';
import { CashRegisterController } from './cash-register.controller';
import { ShiftController } from './shift.controller';

/**
 * Employee, cash-register and shift routes.
 *
 * `PrismaModule` is global, so the services inject `PrismaService` directly;
 * there are no Mongoose models registered here anymore.
 */
@Module({
  imports: [
    CommonModule,
    SubscriptionModule,
    forwardRef(() => AuthModule),
    // #206: employee edits append their audit row in the same transaction.
    AuditModule,
  ],
  providers: [EmployeeService, CashRegisterService, ShiftService],
  controllers: [EmployeeController, CashRegisterController, ShiftController],
  exports: [EmployeeService, CashRegisterService, ShiftService],
})
export class EmployeeModule {}
