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
import { StationService } from '../services/station.service';
import { CreateStationDto } from '../dto/create-station.dto';
import { UpdateStationDto } from '../dto/update-station.dto';
import { ListStationsDto } from '../dto/list-stations.dto';
import { StationIdParamDto } from '../dto/station-id.param.dto';
import { AssignItemStationDto } from '../dto/assign-item-station.dto';

/**
 * Kitchen stations (#203): the prep areas a menu item can be routed to.
 *
 * Reads are capability-gated (`kitchen:read`) so a kitchen token can render
 * its board; writes are owner/admin configuration, like menu items. Ownership
 * is enforced in the service (404, never 403), never here.
 */
@Controller('/station')
export class StationController {
  constructor(
    private readonly stationService: StationService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('kitchen:read')
  async listStations(
    @Query() query: ListStationsDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.stationService.list(tenantId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('kitchen:read')
  async getStationById(
    @Param() params: StationIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    return this.results.data(
      await this.stationService.getById(tenantId, params.id),
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createStation(
    @Body() dto: CreateStationDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.stationService.create(userId, dto);
    return this.results.message(data, 'kitchen.station_created');
  }

  @Post('/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateStation(
    @Body() dto: UpdateStationDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.stationService.update(userId, dto);
    return this.results.message(data, 'kitchen.station_updated');
  }

  // One item, one station: assigning a second station replaces the first
  // (a single column), and omitting `stationId` unroutes the item.
  @Post('/assign')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async assignItemStation(
    @Body() dto: AssignItemStationDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.stationService.assignItem(userId, dto);
    return this.results.message(data, 'kitchen.item_station_assigned');
  }

  @Delete('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteStation(
    @Param() params: StationIdParamDto,
    @User() { userId }: payloadType,
  ) {
    await this.stationService.remove(userId, params.id);
    return this.results.messageOnly('kitchen.station_deleted');
  }
}
