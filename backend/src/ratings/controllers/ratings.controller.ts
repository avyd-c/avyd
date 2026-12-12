import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from 'src/auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { RatingsService } from '../services/ratings.service';
import { CreateRatingDto } from '../dto/create-rating.dto';
import { ListRatingsDto } from '../dto/list-ratings.dto';
import { UpdateRatingDto } from '../dto/update-rating.dto';

@Controller('/ratings')
export class RatingsController {
  constructor(
    private readonly ratingsService: RatingsService,
    private readonly results: ResponseFactory,
  ) {}

  // Public storefront route — no auth guard so QR customers can rate without
  // signing in. Generous throttle (60/min) like POST /order/public/:slug.
  // `ThrottlerGuard` is what applies the limit — `@Throttle` alone enforces
  // nothing under the global ThrottlerSkipGuard.
  @Post('/create')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async createRating(@Body() dto: CreateRatingDto, @Req() req: FastifyRequest) {
    // `req.ip` is the trustProxy-resolved client IP; it keys the daily write
    // counter and is never persisted.
    const data = await this.ratingsService.createRating(dto, req.ip);
    return this.results.message(data, 'rating.rating_saved');
  }

  // Public aggregate read — visible ratings only. The aggregate average and
  // count always describe the full visible set; only `items` is a bounded page
  // (`page`/`limit`, default 1/20, max 100). When the caller is a signed-in
  // owner of the item, each row also carries its `id` and `visible` flag on
  // this same endpoint (no new wire, #177) so the owner dashboard can hide and
  // re-show reviews; everyone else keeps the public shape and `deviceId` never
  // reaches the wire either way.
  @Get('/')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @UseGuards(ThrottlerGuard, OptionalJwtAuthGuard)
  async listRatings(
    @Query() query: ListRatingsDto,
    @Req() req: FastifyRequest,
  ) {
    const user = (req as { user?: payloadType }).user;
    if (user?.userId && (user.role === 'user' || user.role === 'admin')) {
      const ownerId = user.ownerId || user.userId;
      const owned = await this.ratingsService.listOwnerRatings(
        ownerId,
        query.itemId,
        query,
      );
      if (owned) return this.results.data(owned);
    }
    return this.results.data(
      await this.ratingsService.listRatings(query.itemId, query),
    );
  }

  // Owner moderation (not a PATCH, per the module route convention
  // `POST /create`, `POST /update`): toggles visibility only.
  @Post('/update')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateRating(@Body() dto: UpdateRatingDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.ratingsService.updateRating(ownerId, dto);
    return this.results.message(data, 'rating.rating_updated');
  }
}
