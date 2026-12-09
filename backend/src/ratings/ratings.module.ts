import { Module } from '@nestjs/common';
import { menuModule } from '../menu/menu.module';
import { CommonModule } from '../common/Common.module';
import { RatingsService } from './services/ratings.service';
import { RatingsRepository } from './services/ratings.repository';
import { RatingsController } from './controllers/ratings.controller';

/**
 * Customer ratings and owner moderation.
 *
 * `PrismaModule` is global, so the repository injects `PrismaService`
 * directly; `menuModule` is imported for the item and ownership reads the
 * aggregate is built on.
 */
@Module({
  imports: [menuModule, CommonModule],
  providers: [RatingsService, RatingsRepository],
  controllers: [RatingsController],
  exports: [RatingsService],
})
export class RatingsModule {}
