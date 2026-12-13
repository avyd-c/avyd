import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { RequireCapabilities } from 'src/auth/decorators/capabilities.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { OrderService } from '../services/order.service';
import { FeedOrdersDto } from '../dto/feed-orders.dto';
import { ListOrdersDto } from '../dto/list-orders.dto';
import { TrendOrdersDto } from '../dto/trend-orders.dto';

@Controller('/orders')
export class OrdersController {
  constructor(
    private readonly orderService: OrderService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('orders:read')
  async listOrders(@Query() query: ListOrdersDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    // An employee token reads its own registers only; the service pins the
    // scope from the token identity, never from the query.
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const { items, total } = await this.orderService.listOrders(
      ownerId,
      query,
      employeeId,
    );
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/summary')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('orders:read')
  async getSummary(@User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(await this.orderService.getSummary(ownerId));
  }

  @Get('/trend')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('orders:read')
  async getTrend(@Query() query: TrendOrdersDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(await this.orderService.getTrend(ownerId, query));
  }

  @Get('/feed')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('orders:read')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async getFeed(@Query() query: FeedOrdersDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    return this.results.message(
      await this.orderService.getFeed(ownerId, query, employeeId),
      'order.feed_checked',
    );
  }
}
