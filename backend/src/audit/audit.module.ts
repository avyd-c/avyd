import { Module } from '@nestjs/common';
import { CommonModule } from 'src/common/Common.module';
import { AuditController } from './controllers/audit.controller';
import { AuditService } from './services/audit.service';
import { AuditRepository } from './services/audit.repository';

@Module({
  imports: [CommonModule],
  providers: [AuditService, AuditRepository],
  controllers: [AuditController],
  exports: [AuditService],
})
export class AuditModule {}
