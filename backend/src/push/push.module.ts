import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from '../common/Common.module';
import { PushController } from './controller/push.controller';
import { PushService } from './services/push.service';
import { PushSubscriptionRepository } from './services/push-subscription.repository';

@Module({
  imports: [ConfigModule, CommonModule],
  controllers: [PushController],
  providers: [PushSubscriptionRepository, PushService],
  exports: [PushService],
})
export class PushModule {}
