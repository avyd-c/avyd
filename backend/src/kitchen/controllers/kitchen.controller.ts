import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CapabilitiesGuard } from '../../auth/guards/capabilities.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { RequireCapabilities } from '../../auth/decorators/capabilities.decorator';
import { User } from '../../common/decorators/User';
import { payloadType } from '../../auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from '../../common/response/response.factory';
import { KitchenService } from '../services/kitchen.service';
import { ListKitchenOrdersDto } from '../dto/list-kitchen-orders.dto';
import { KitchenStatusDto } from '../dto/kitchen-status.dto';

/**
 * Kitchen display (#203).
 *
 * A kitchen token holds `kitchen:read`/`kitchen:write` and nothing else, so
 * the order status/cancel/tender/payment routes (which require `orders:write`)
 * stay closed to it. The one write here is `preparing → ready`.
 */
@Controller('/kitchen')
export class KitchenController {
  constructor(
    private readonly kitchenService: KitchenService,
    private readonly results: ResponseFactory,
  ) {}

  // The board polls, so the read is throttled like the order feed; the
  // ThrottlerGuard is what applies the limit (the global skip guard is inert).
  @Get('/orders')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('kitchen:read')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async listKitchenOrders(
    @Query() query: ListKitchenOrdersDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.kitchenService.listQueue(
      ownerId,
      query,
    );
    // Same envelope as every other list: the tickets in `data`, the page
    // arithmetic in `meta`.
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Post('/status')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('kitchen:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async changeKitchenStatus(
    @Body() dto: KitchenStatusDto,
    @User() user: payloadType,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    // The kitchen is not a register: no shift lookup, and the employee id is
    // only the audit/history attribution.
    const actorId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.kitchenService.markReady(
      ownerId,
      dto,
      actorId,
      req.id,
    );
    return this.results.message(data, 'order.status_changed');
  }
}
