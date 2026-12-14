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
import { WaitlistService } from '../services/waitlist.service';
import { CreateWaitlistEntryDto } from '../dto/create-waitlist-entry.dto';
import { UpdateWaitlistEntryDto } from '../dto/update-waitlist-entry.dto';
import { ListWaitlistEntriesDto } from '../dto/list-waitlist-entries.dto';
import { WaitlistEntryIdParamDto } from '../dto/waitlist-entry-id.param.dto';

/**
 * Walk-in waitlist (#278), mounted at `/waitlist`.
 *
 * CRUD-lite by design: the queue is listed, appended, moved along its status
 * machine and removed. There is no `GET /:id` because nothing needs one row
 * outside its page.
 *
 * Guarded by the dining-room capability pair, like reservations.
 */
@Controller('/waitlist')
export class WaitlistController {
  constructor(
    private readonly waitlistService: WaitlistService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('tables:read')
  async listWaitlistEntries(
    @Query() query: ListWaitlistEntriesDto,
    @User() user: payloadType,
  ) {
    // The tenant is the owner, never the employee id: an employee token's
    // `userId` is its own row and would read an empty tenant.
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.waitlistService.list(tenantId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createWaitlistEntry(
    @Body() dto: CreateWaitlistEntryDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.waitlistService.create(tenantId, dto, employeeId);
    return this.results.message(data, 'table.waitlist_created');
  }

  @Post('/update')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateWaitlistEntry(
    @Body() dto: UpdateWaitlistEntryDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.waitlistService.update(tenantId, dto, employeeId);
    return this.results.message(data, 'table.waitlist_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteWaitlistEntry(
    @Param() params: WaitlistEntryIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    await this.waitlistService.remove(tenantId, params.id, employeeId);
    return this.results.messageOnly('table.waitlist_deleted');
  }
}
