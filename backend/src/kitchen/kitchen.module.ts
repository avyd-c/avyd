import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { OrderModule } from '../order/order.module';
import { StationController } from './controllers/station.controller';
import { KitchenController } from './controllers/kitchen.controller';
import { StationRepository } from './services/station.repository';
import { StationService } from './services/station.service';
import { KitchenRepository } from './services/kitchen.repository';
import { KitchenService } from './services/kitchen.service';

@Module({
  // `PrismaModule` is global, so both repositories inject `PrismaService`
  // directly. `CommonModule` supplies the `ResponseFactory`; `OrderModule`
  // exports `OrderService`, whose compare-and-set/audit/ready-push the kitchen
  // status move reuses instead of duplicating.
  imports: [CommonModule, OrderModule],
  providers: [
    StationService,
    StationRepository,
    KitchenService,
    KitchenRepository,
  ],
  controllers: [StationController, KitchenController],
})
export class KitchenModule {}
