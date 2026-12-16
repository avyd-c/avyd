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
import { RequireCapabilities } from '../../auth/decorators/capabilities.decorator';
import { User } from '../../common/decorators/User';
import { payloadType } from '../../auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from '../../common/response/response.factory';
import { InventoryCountService } from '../services/inventory-count.service';
import { CreateInventoryCountDto } from '../dto/create-inventory-count.dto';
import { UpdateInventoryCountDto } from '../dto/update-inventory-count.dto';
import { ListInventoryCountsDto } from '../dto/list-inventory-counts.dto';
import { InventoryCountIdDto } from '../dto/inventory-count-action.dto';
import { InventoryCountIdParamDto } from '../dto/inventory-count-id.param.dto';

/** Physical stock counts of the tenant (#204). */
@Controller('/inventory-count')
export class InventoryCountController {
  constructor(
    private readonly countService: InventoryCountService,
    private readonly results: ResponseFactory,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async listCounts(
    @Query() query: ListInventoryCountsDto,
    @User() user: payloadType,
  ) {
    // The tenant is the owner, never the employee id: an employee token's
    // `userId` is its own row and would read an empty tenant.
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.countService.list(ownerId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async getCount(
    @Param() params: InventoryCountIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(
      await this.countService.getById(ownerId, params.id),
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async createCount(
    @Body() dto: CreateInventoryCountDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.countService.create(ownerId, dto);
    return this.results.message(data, 'inventory.count_created');
  }

  @Post('/update')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async updateCount(
    @Body() dto: UpdateInventoryCountDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.countService.update(ownerId, dto);
    return this.results.message(data, 'inventory.count_updated');
  }

  @Post('/submit')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async submitCount(
    @Body() dto: InventoryCountIdDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.countService.submit(ownerId, user.userId, dto);
    return this.results.message(data, 'inventory.count_submitted');
  }

  // The only route that writes stock: one ADJUSTMENT per non-zero line,
  // inside one transaction, and never twice.
  @Post('/approve')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async approveCount(
    @Body() dto: InventoryCountIdDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.countService.approve(ownerId, user.userId, dto);
    return this.results.message(data, 'inventory.count_approved');
  }

  @Post('/cancel')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async cancelCount(
    @Body() dto: InventoryCountIdDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.countService.cancel(ownerId, dto);
    return this.results.message(data, 'inventory.count_cancelled');
  }

  @Delete('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async deleteCount(
    @Param() params: InventoryCountIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    await this.countService.remove(ownerId, params.id);
    return this.results.messageOnly('inventory.count_deleted');
  }
}
