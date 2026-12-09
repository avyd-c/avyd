import { Module } from '@nestjs/common';
import { UploadService } from './upload.service';
import { FileService } from './file.service';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [StorageModule],
  providers: [UploadService, FileService],
  exports: [UploadService, FileService],
})
export class UploadModule {}
