import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { AuditModule } from '../audit/audit.module';
import { TableController } from './controllers/table.controller';
import { FloorSectionController } from './controllers/floor-section.controller';
import { TableRepository } from './services/table.repository';
import { TableService } from './services/table.service';

@Module({
  // `PrismaModule` is global, so the repository injects `PrismaService`
  // directly. `CommonModule` supplies the `ResponseFactory`; `AuditModule`
  // exports `AuditService` for the write trail.
  imports: [CommonModule, AuditModule],
  providers: [TableService, TableRepository],
  // The floor-section controller is registered first so its static
  // `/table/floor-section` routes sit ahead of `/table/:id`.
  controllers: [FloorSectionController, TableController],
  // The order flow validates a submitted table against the tenant's map.
  exports: [TableService],
})
export class TableModule {}
