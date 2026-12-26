import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { User } from 'src/common/decorators/User';
import { ResponseFactory } from 'src/common/response/response.factory';
import { SubscriptionService } from './services/subscription.service';
import { PurchaseSubscriptionDto } from './dto/purchase-subscription.dto';
import { VerifyPaymentDto } from './dto/verify-payment.dto';
import { ValidateDiscountDto } from './dto/validate-discount.dto';
import { ListSubscriptionsQueryDto } from './dto/list-subscriptions.dto';

@Controller('subscription')
export class SubscriptionController {
  constructor(
    private readonly subscriptionService: SubscriptionService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/plans')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async listPlans() {
    return this.results.message(
      await this.subscriptionService.listActivePlans(),
      'subscription.plans_fetched',
    );
  }

  @Get('/me')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles('user', 'admin')
  async getMyPlan(@User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    return this.results.message(
      await this.subscriptionService.getSnapshot(ownerId),
      'subscription.current_plan_fetched',
    );
  }

  // Throttled + guarded: both halves required (see CONVENTIONS-backend).
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('/purchase')
  async purchase(
    @User() user: payloadType,
    @Body() dto: PurchaseSubscriptionDto,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.subscriptionService.purchase(ownerId, dto, req.id);
    return this.results.message(data, 'subscription.purchase_created');
  }

  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('/verify')
  async verify(
    @User() user: payloadType,
    @Body() dto: VerifyPaymentDto,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.subscriptionService.verify(ownerId, dto, req.id);
    return this.results.message(data, 'subscription.payment_verified');
  }

  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/discount/validate')
  async validateDiscount(
    @User() user: payloadType,
    @Body() dto: ValidateDiscountDto,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.subscriptionService.validateDiscount(ownerId, dto);
    return this.results.message(data, 'subscription.discount_validated');
  }

  // Throttled + guarded: both halves required (see CONVENTIONS-backend).
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('/history')
  async history(
    @User() user: payloadType,
    @Query() query: ListSubscriptionsQueryDto,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.subscriptionService.history(ownerId, query);
    return this.results.message(data, 'subscription.history_fetched');
  }
}
