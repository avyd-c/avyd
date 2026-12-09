import { Controller, Get, Post, Body, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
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
  @UseGuards(JwtAuthGuard)
  async getMyPlan(@User() { userId }: payloadType) {
    return this.results.message(
      await this.subscriptionService.getSnapshot(userId),
      'subscription.current_plan_fetched',
    );
  }

  // Throttled + guarded: both halves required (see CONVENTIONS-backend).
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('/purchase')
  async purchase(
    @User() { userId }: payloadType,
    @Body() dto: PurchaseSubscriptionDto,
  ) {
    const data = await this.subscriptionService.purchase(userId, dto);
    return this.results.message(data, 'subscription.purchase_created');
  }

  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('/verify')
  async verify(@User() { userId }: payloadType, @Body() dto: VerifyPaymentDto) {
    const data = await this.subscriptionService.verify(userId, dto);
    return this.results.message(data, 'subscription.payment_verified');
  }

  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/discount/validate')
  async validateDiscount(
    @User() { userId }: payloadType,
    @Body() dto: ValidateDiscountDto,
  ) {
    const data = await this.subscriptionService.validateDiscount(userId, dto);
    return this.results.message(data, 'subscription.discount_validated');
  }

  // Throttled + guarded: both halves required (see CONVENTIONS-backend).
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('/history')
  async history(
    @User() { userId }: payloadType,
    @Query() query: ListSubscriptionsQueryDto,
  ) {
    const data = await this.subscriptionService.history(userId, query);
    return this.results.message(data, 'subscription.history_fetched');
  }

  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('/cancel')
  async cancel(@User() { userId }: payloadType) {
    const data = await this.subscriptionService.cancel(userId);
    return this.results.message(data, 'subscription.subscription_cancelled');
  }

  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('/renew')
  async renew(@User() { userId }: payloadType) {
    const data = await this.subscriptionService.renew(userId);
    return this.results.message(data, 'subscription.subscription_renewed');
  }
}
