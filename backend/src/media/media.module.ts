import { Module } from '@nestjs/common';
import { UploadModule } from '../upload/upload.module';
import { StorageModule } from '../storage/storage.module';
import { CommonModule } from '../common/Common.module';
import { SubscriptionModule } from '../subscription/subscription.module';
import { MediaController } from './controller/media.controller';
import { MediaRepository } from './services/media.repository';
import { MediaService } from './services/media.service';

@Module({
  imports: [
    // Provides FileService, used to remove the file on delete.
    UploadModule,
    StorageModule,
    CommonModule,
    // Provides PlanLimitsService for the storage-quota gate on create.
    SubscriptionModule,
  ],
  controllers: [MediaController],
  providers: [MediaRepository, MediaService],
  exports: [MediaService],
})
export class MediaModule {}
