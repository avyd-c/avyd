import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { AuditModule } from '../audit/audit.module';
import { TableController } from './controllers/table.controller';
import { FloorSectionController } from './controllers/floor-section.controller';
import { ReservationController } from './controllers/reservation.controller';
import { WaitlistController } from './controllers/waitlist.controller';
import { TableRepository } from './services/table.repository';
import { TableService } from './services/table.service';
import { ReservationRepository } from './services/reservation.repository';
import { ReservationService } from './services/reservation.service';
import { WaitlistRepository } from './services/waitlist.repository';
import { WaitlistService } from './services/waitlist.service';

@Module({
  // `PrismaModule` is global, so the repository injects `PrismaService`
  // directly. `CommonModule` supplies the `ResponseFactory`; `AuditModule`
  // exports `AuditService` for the write trail.
  imports: [CommonModule, AuditModule],
  providers: [
    TableService,
    TableRepository,
    ReservationService,
    ReservationRepository,
    WaitlistService,
    WaitlistRepository,
  ],
  // The floor-section controller is registered first so its static
  // `/table/floor-section` routes sit ahead of `/table/:id`. Reservations and
  // the waitlist live at sibling prefixes (`/reservation`, `/waitlist`) and so
  // never compete with `/table/:id`.
  controllers: [
    FloorSectionController,
    TableController,
    ReservationController,
    WaitlistController,
  ],
  // The order flow validates a submitted table against the tenant's map.
  // ReservationService exported for the owner assistant (سند §۳).
  exports: [TableService, ReservationService],
})
export class TableModule {}
