import { Module, forwardRef } from '@nestjs/common';
import { UserService } from './services/user.service';
import { UserController } from './user.controller';
import { UploadModule } from 'src/upload/upload.module';
import { UserRepository } from './services/user.repository';
import { AuthModule } from 'src/auth/auth.module';
import { CommonModule } from 'src/common/Common.module';
import { MediaModule } from 'src/media/media.module';
import { AuditModule } from 'src/audit/audit.module';

@Module({
  imports: [
    UploadModule,
    CommonModule,
    // Supplies the exported `MediaService`, so a logo upload writes its Media
    // row beside the profile write. PrismaModule is global; every query goes
    // through the injected PrismaService.
    MediaModule,
    forwardRef(() => AuthModule),
    // #206: a profile edit appends its audit row in the same transaction.
    AuditModule,
  ],
  providers: [UserService, UserRepository],
  controllers: [UserController],
  exports: [UserService],
})
export class UserModule {}
