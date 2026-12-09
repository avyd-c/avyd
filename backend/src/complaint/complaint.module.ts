import { Module } from '@nestjs/common';
import { menuModule } from '../menu/menu.module';
import { CommonModule } from '../common/Common.module';
import { ComplaintService } from './services/complaint.service';
import { ComplaintRepository } from './services/complaint.repository';
import { ComplaintController } from './controllers/complaint.controller';

/**
 * Customer complaints.
 *
 * `PrismaModule` is global, so the repository injects `PrismaService`
 * directly; `menuModule` is imported for the public slug lookup only.
 */
@Module({
  imports: [menuModule, CommonModule],
  providers: [ComplaintService, ComplaintRepository],
  controllers: [ComplaintController],
  exports: [ComplaintService],
})
export class ComplaintModule {}
