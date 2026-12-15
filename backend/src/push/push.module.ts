import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from '../common/Common.module';
import { DeviceController } from './controller/device.controller';
import { PushController } from './controller/push.controller';
import { DeviceRepository } from './services/device.repository';
import { DeviceService } from './services/device.service';
import { PushService } from './services/push.service';
import { PushSubscriptionRepository } from './services/push-subscription.repository';

@Module({
  imports: [ConfigModule, CommonModule],
  controllers: [PushController, DeviceController],
  providers: [
    PushSubscriptionRepository,
    PushService,
    DeviceRepository,
    DeviceService,
  ],
  exports: [PushService, DeviceService],
})
export class PushModule {}
