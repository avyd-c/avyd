import { Module, forwardRef } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { AdminService } from './admin.service';
import { AdminController } from './admin.controller';
import { UserModule } from 'src/user/user.module';
import { UploadModule } from 'src/upload/upload.module';
import { CommonModule } from 'src/common/Common.module';
import { OrderModule } from 'src/order/order.module';
import { AuditModule } from 'src/audit/audit.module';
import { SubscriptionModule } from 'src/subscription/subscription.module';

/**
 * Prisma is global, so the admin routes read the plan/discount/subscription
 * tables through `PrismaService` and register no model of their own.
 */
@Module({
  imports: [
    forwardRef(() => AuthModule),
    UserModule,
    OrderModule,
    UploadModule,
    CommonModule,
    AuditModule,
    SubscriptionModule,
  ],
  providers: [AdminService],
  controllers: [AdminController],
  exports: [],
})
export class AdminModule {}
