import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ResponseFactory } from 'src/common/response/response.factory';
import { GetRecommendationsDto } from './dto/get-recommendations.dto';
import { RecommendationsService } from './recommendations.service';

@Controller('/recommendations')
export class RecommendationsController {
  constructor(
    private readonly recommendationsService: RecommendationsService,
    private readonly results: ResponseFactory,
  ) {}

  // Public storefront route — no auth guard so anonymous devices get
  // rule-based picks without signing in. Generous throttle (60/min) since it
  // serves end users. Both decorators are required: `@Throttle` metadata alone
  // enforces nothing without `ThrottlerGuard` on the route.
  @Get('/')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  async getRecommendations(@Query() query: GetRecommendationsDto) {
    const data = await this.recommendationsService.getRecommendations(query);
    return this.results.message(
      data,
      'recommendations.recommendations_fetched',
    );
  }
}
