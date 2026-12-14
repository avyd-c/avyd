import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CapabilitiesGuard } from '../../auth/guards/capabilities.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { RequireCapabilities } from '../../auth/decorators/capabilities.decorator';
import { User } from '../../common/decorators/User';
import { payloadType } from '../../auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from '../../common/response/response.factory';
import { ReservationService } from '../services/reservation.service';
import { CreateReservationDto } from '../dto/create-reservation.dto';
import { UpdateReservationDto } from '../dto/update-reservation.dto';
import { ListReservationsDto } from '../dto/list-reservations.dto';
import { ReservationIdParamDto } from '../dto/reservation-id.param.dto';

/**
 * Table reservations (#278), mounted at `/reservation`.
 *
 * Deliberately not `/table/reservation`: `TableController` owns `/table/:id`,
 * so a nested prefix would rely on registration order for `GET /table/
 * reservation`. A sibling prefix has no such ambiguity.
 *
 * The dining-room capability pair (`tables:read` / `tables:write`) guards it:
 * a reservation is part of the same floor plan, so no new capability was added.
 */
@Controller('/reservation')
export class ReservationController {
  constructor(
    private readonly reservationService: ReservationService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('tables:read')
  async listReservations(
    @Query() query: ListReservationsDto,
    @User() user: payloadType,
  ) {
    // The tenant is the owner, never the employee id: an employee token's
    // `userId` is its own row and would read an empty tenant.
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.reservationService.list(
      tenantId,
      query,
    );
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('tables:read')
  async getReservationById(
    @Param() params: ReservationIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    return this.results.data(
      await this.reservationService.getById(tenantId, params.id),
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createReservation(
    @Body() dto: CreateReservationDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.reservationService.create(
      tenantId,
      dto,
      employeeId,
    );
    return this.results.message(data, 'table.reservation_created');
  }

  @Post('/update')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateReservation(
    @Body() dto: UpdateReservationDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.reservationService.update(
      tenantId,
      dto,
      employeeId,
    );
    return this.results.message(data, 'table.reservation_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteReservation(
    @Param() params: ReservationIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    await this.reservationService.remove(tenantId, params.id, employeeId);
    return this.results.messageOnly('table.reservation_deleted');
  }
}
