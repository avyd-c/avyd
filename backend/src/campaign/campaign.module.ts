import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { AuditModule } from '../audit/audit.module';
import { CampaignController } from './controllers/campaign.controller';
import { CampaignRepository } from './services/campaign.repository';
import { CampaignSegmentService } from './services/campaign-segment.service';
import { CampaignService } from './services/campaign.service';
import { CampaignSchedulerService } from './services/campaign-scheduler.service';

/**
 * Marketing campaigns (#209). `MessagingModule` is global, so
 * `MessagingService` is injected without an import; `AuditModule` exports
 * `AuditService` for the send audit row; `CommonModule` supplies the
 * `ResponseFactory`.
 */
@Module({
  imports: [CommonModule, AuditModule],
  providers: [
    CampaignRepository,
    CampaignSegmentService,
    CampaignService,
    CampaignSchedulerService,
  ],
  controllers: [CampaignController],
  // The scheduler is the only consumer of the service outside the module, so
  // nothing else needs it yet; keep it exported for the next slice's reuse.
  exports: [CampaignService],
})
export class CampaignModule {}
