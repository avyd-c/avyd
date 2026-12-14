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
import { TableService } from '../services/table.service';
import { CreateFloorSectionDto } from '../dto/create-floor-section.dto';
import { UpdateFloorSectionDto } from '../dto/update-floor-section.dto';
import { ListFloorSectionsDto } from '../dto/list-floor-sections.dto';
import { FloorSectionIdParamDto } from '../dto/floor-section-id.param.dto';

/**
 * Floor sections of the dining-room map (#277), mounted under `/table` as the
 * sub-resource they belong to (the same shape as `/customer/data`).
 *
 * Registered before `TableController` so the static `/table/floor-section`
 * prefix is matched ahead of `/table/:id` (Fastify also prefers a static
 * segment, but the order keeps it obvious).
 */
@Controller('/table/floor-section')
export class FloorSectionController {
  constructor(
    private readonly tableService: TableService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('tables:read')
  async listFloorSections(
    @Query() query: ListFloorSectionsDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.tableService.listFloorSections(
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
  async getFloorSectionById(
    @Param() params: FloorSectionIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    return this.results.data(
      await this.tableService.getFloorSectionById(tenantId, params.id),
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createFloorSection(
    @Body() dto: CreateFloorSectionDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.tableService.createFloorSection(
      tenantId,
      dto,
      employeeId,
    );
    return this.results.message(data, 'table.floor_section_created');
  }

  @Post('/update')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateFloorSection(
    @Body() dto: UpdateFloorSectionDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.tableService.updateFloorSection(
      tenantId,
      dto,
      employeeId,
    );
    return this.results.message(data, 'table.floor_section_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteFloorSection(
    @Param() params: FloorSectionIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    await this.tableService.removeFloorSection(tenantId, params.id, employeeId);
    return this.results.messageOnly('table.floor_section_deleted');
  }
}
