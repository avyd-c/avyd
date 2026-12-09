import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { User } from '../../common/decorators/User';
import { ResponseFactory } from '../../common/response/response.factory';
import { SubscribePushDto } from '../dto/subscribe-push.dto';
import { PushSubscriptionIdParamDto } from '../dto/push-subscription-id.param.dto';
import { PushService } from '../services/push.service';

@Controller('push')
export class PushController {
  constructor(
    private readonly push: PushService,
    private readonly results: ResponseFactory,
  ) {}

  /**
   * Public route — a VAPID public key is public by design (RFC 8292)
   * and the browser needs it before it has any session. No auth guard.
   */
  @Get('vapid-key')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  getVapidKey() {
    const publicKey = this.push.getVapidPublicKey();
    return this.results.data({ publicKey });
  }

  @Post('subscribe')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @HttpCode(HttpStatus.CREATED)
  async subscribe(
    @User() { userId }: { userId: string },
    @Body() body: SubscribePushDto,
  ) {
    const data = await this.push.subscribe(
      userId,
      body.endpoint,
      body.p256dh,
      body.auth,
      body.userAgent,
    );
    return this.results.message(data, 'push.subscribed');
  }

  @Delete('subscription/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async unsubscribe(
    @User() { userId }: { userId: string },
    @Param() param: PushSubscriptionIdParamDto,
  ) {
    await this.push.unsubscribe(param.id, userId);
    return this.results.messageOnly('push.unsubscribed');
  }
}
