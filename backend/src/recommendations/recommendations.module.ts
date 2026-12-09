import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { RecommendationsController } from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';

/**
 * Rule-based storefront recommendations.
 *
 * The rule table reads the available catalog directly. `PrismaModule` is
 * global, so the service injects `PrismaService`; `MenuModule` is never
 * imported, so no new cross-module dependency is created.
 */
@Module({
  imports: [CommonModule],
  controllers: [RecommendationsController],
  providers: [RecommendationsService],
})
export class RecommendationsModule {}
